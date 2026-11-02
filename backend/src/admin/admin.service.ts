import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, ilike, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { toPublicUser } from '../auth/auth.service';
import { LoadedSession, SessionService } from '../auth/session.service';
import { Errors } from '../common/errors';
import { likeContains } from '../common/like';
import { RequestMeta } from '../common/request-meta';
import { Db, DB } from '../db/db';
import { auditLogs, grids, Role, users } from '../db/schema';
import { AuditQuery, UsersQuery } from './admin.dto';

const ADMIN_LOCK = 74210313;

@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async listUsers(q: z.infer<typeof UsersQuery>) {
    const where = and(
      q.search ? ilike(users.email, likeContains(q.search.toLowerCase())) : undefined,
      q.role ? eq(users.role, q.role) : undefined,
      q.status ? eq(users.status, q.status) : undefined,
    );
    const order =
      q.sort === 'email' ? asc(users.email) : q.sort === 'created_asc' ? asc(users.createdAt) : q.sort === 'last_login' ? sql`${users.lastLoginAt} DESC NULLS LAST` : desc(users.createdAt);
    const gridCount = this.db.select({ userId: grids.userId, n: count().as('n') }).from(grids).groupBy(grids.userId).as('gc');
    const [rows, total] = await Promise.all([
      this.db
        .select({ u: users, gridCount: sql<number>`COALESCE(${gridCount.n}, 0)`.mapWith(Number) })
        .from(users)
        .leftJoin(gridCount, eq(gridCount.userId, users.id))
        .where(where)
        .orderBy(order, asc(users.id))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit),
      this.db.select({ n: count() }).from(users).where(where),
    ]);
    return {
      items: rows.map((r) => ({ ...toPublicUser(r.u), gridCount: r.gridCount, lockedUntil: r.u.lockoutUntil && r.u.lockoutUntil > new Date() ? r.u.lockoutUntil.toISOString() : null, emailVerified: !!r.u.emailVerifiedAt })),
      total: total[0]?.n ?? 0,
      page: q.page,
      limit: q.limit,
    };
  }

  async getUser(id: string) {
    const r = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    const u = r[0];
    if (!u) throw Errors.notFound('Пользователь');
    // администратор видит названия и состав схем, но не их содержимое
    const [gl, recent, logins, sessions] = await Promise.all([
      this.db
        .select({ id: grids.id, title: grids.title, isPublic: grids.isPublic, updatedAt: grids.updatedAt, createdAt: grids.createdAt })
        .from(grids)
        .where(eq(grids.userId, id))
        .orderBy(desc(grids.updatedAt))
        .limit(100),
      this.db.select().from(auditLogs).where(eq(auditLogs.userId, id)).orderBy(desc(auditLogs.timestamp)).limit(30),
      this.db
        .select({ n: count() })
        .from(auditLogs)
        .where(and(eq(auditLogs.userId, id), eq(auditLogs.action, 'AUTH_LOGIN_SUCCESS'), gte(auditLogs.timestamp, new Date(Date.now() - 30 * 86400_000)))),
      this.sessions.countForUser(id),
    ]);
    return {
      user: { ...toPublicUser(u), emailVerified: !!u.emailVerifiedAt, lockedUntil: u.lockoutUntil && u.lockoutUntil > new Date() ? u.lockoutUntil.toISOString() : null, failedLoginAttempts: u.failedLoginAttempts },
      grids: gl.map((g) => ({ ...g, updatedAt: g.updatedAt.toISOString(), createdAt: g.createdAt.toISOString() })),
      stats: { gridCount: gl.length, logins30d: logins[0]?.n ?? 0, activeSessions: sessions },
      recentActivity: recent.map((a) => ({ id: a.id, action: a.action, ip: a.ipAddress, timestamp: a.timestamp.toISOString(), details: a.details })),
    };
  }

  /* в системе всегда должен оставаться хотя бы один активный администратор */
  private async otherActiveAdmins(tx: Pick<Db, 'select'>, exceptId: string): Promise<number> {
    const r = await tx.select({ n: count() }).from(users).where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE'), ne(users.id, exceptId)));
    return r[0]?.n ?? 0;
  }

  async setStatus(admin: LoadedSession, id: string, status: 'ACTIVE' | 'BLOCKED', meta: RequestMeta) {
    if (id === admin.uid) throw Errors.forbidden('Нельзя изменить статус своего аккаунта.');
    const updated = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADMIN_LOCK})`);
      const r = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      const u = r[0];
      if (!u) throw Errors.notFound('Пользователь');
      if (u.role === 'ADMIN' && status === 'BLOCKED' && (await this.otherActiveAdmins(tx, id)) === 0) {
        throw Errors.conflict('LAST_ADMIN', 'Нельзя заблокировать последнего активного администратора.');
      }
      const patch: Partial<typeof users.$inferInsert> = { status, updatedAt: new Date() };
      if (status === 'ACTIVE') { patch.failedLoginAttempts = 0; patch.lockoutUntil = null; }
      const up = await tx.update(users).set(patch).where(eq(users.id, id)).returning();
      return { before: u.status, after: up[0] };
    });
    if (!updated.after) throw Errors.notFound('Пользователь');
    if (status === 'BLOCKED') await this.sessions.destroyAllForUser(id);
    await this.audit.record('ADMIN_USER_STATUS', admin.uid, meta, { targetUserId: id, from: updated.before, to: status });
    return toPublicUser(updated.after);
  }

  async setRole(admin: LoadedSession, id: string, role: Role, meta: RequestMeta) {
    if (id === admin.uid) throw Errors.forbidden('Нельзя изменить роль своего аккаунта.');
    const updated = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADMIN_LOCK})`);
      const r = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      const u = r[0];
      if (!u) throw Errors.notFound('Пользователь');
      if (u.role === role) return { before: u.role, after: u };
      if (u.role === 'ADMIN' && role === 'USER' && (await this.otherActiveAdmins(tx, id)) === 0) {
        throw Errors.conflict('LAST_ADMIN', 'Нельзя снять роль с последнего активного администратора.');
      }
      if (role === 'ADMIN' && u.status !== 'ACTIVE') throw Errors.conflict('NOT_ACTIVE', 'Роль администратора можно дать только активному пользователю.');
      const up = await tx.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, id)).returning();
      return { before: u.role, after: up[0] };
    });
    if (!updated.after) throw Errors.notFound('Пользователь');
    if (updated.before !== role) {
      // роль хранится в сессии: после смены роли пользователь входит заново
      await this.sessions.destroyAllForUser(id);
      await this.audit.record('ADMIN_USER_ROLE', admin.uid, meta, { targetUserId: id, from: updated.before, to: role });
    }
    return toPublicUser(updated.after);
  }

  async revokeSessions(admin: LoadedSession, id: string, meta: RequestMeta) {
    const r = await this.db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
    if (!r[0]) throw Errors.notFound('Пользователь');
    const n = await this.sessions.destroyAllForUser(id, id === admin.uid ? admin.key : undefined);
    await this.audit.record('ADMIN_REVOKE_SESSIONS', admin.uid, meta, { targetUserId: id, sessions: n });
    return { revoked: n };
  }

  async listAudit(q: z.infer<typeof AuditQuery>) {
    const where = and(
      q.userId ? eq(auditLogs.userId, q.userId) : undefined,
      q.action ? eq(auditLogs.action, q.action) : undefined,
      q.from ? gte(auditLogs.timestamp, new Date(q.from)) : undefined,
      q.to ? lte(auditLogs.timestamp, new Date(q.to)) : undefined,
    );
    const [rows, total] = await Promise.all([
      this.db
        .select({ a: auditLogs, email: users.email })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.userId))
        .where(where)
        .orderBy(desc(auditLogs.timestamp), desc(auditLogs.id))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit),
      this.db.select({ n: count() }).from(auditLogs).where(where),
    ]);
    return {
      items: rows.map((r) => ({ id: r.a.id, userId: r.a.userId, email: r.email, action: r.a.action, ip: r.a.ipAddress, userAgent: r.a.userAgent, details: r.a.details, timestamp: r.a.timestamp.toISOString() })),
      total: total[0]?.n ?? 0,
      page: q.page,
      limit: q.limit,
    };
  }

  async stats() {
    const day = new Date(Date.now() - 86400_000);
    const week = new Date(Date.now() - 7 * 86400_000);
    const [byStatus, byRole, gridTotal, gridPublic, reg7, login24, fail24] = await Promise.all([
      this.db.select({ k: users.status, n: count() }).from(users).groupBy(users.status),
      this.db.select({ k: users.role, n: count() }).from(users).groupBy(users.role),
      this.db.select({ n: count() }).from(grids),
      this.db.select({ n: count() }).from(grids).where(eq(grids.isPublic, true)),
      this.db.select({ n: count() }).from(users).where(gte(users.createdAt, week)),
      this.db.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.action, 'AUTH_LOGIN_SUCCESS'), gte(auditLogs.timestamp, day))),
      this.db.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.action, 'AUTH_LOGIN_FAILED'), gte(auditLogs.timestamp, day))),
    ]);
    const obj = (rows: { k: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r.k, r.n]));
    return {
      users: { byStatus: obj(byStatus), byRole: obj(byRole), registeredLast7d: reg7[0]?.n ?? 0 },
      grids: { total: gridTotal[0]?.n ?? 0, public: gridPublic[0]?.n ?? 0 },
      auth: { loginsLast24h: login24[0]?.n ?? 0, failedLoginsLast24h: fail24[0]?.n ?? 0 },
    };
  }
}
