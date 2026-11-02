import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { ENV, Env } from '../config/env';
import { randomToken, sha256hex } from '../common/crypto';
import { ApiError, Errors } from '../common/errors';
import { RateLimitService } from '../common/rate-limit.service';
import { RequestMeta } from '../common/request-meta';
import { Db, DB } from '../db/db';
import { emailTokens, User, users } from '../db/schema';
import { MailService } from '../mail/mail.service';
import { PASSWORD_HASHER, PasswordHasher, PasswordSchema } from './password';
import { LoadedSession, SessionService } from './session.service';

export const EmailSchema = z
  .string()
  .trim()
  .max(254)
  .transform((v) => v.normalize('NFC').toLowerCase())
  .pipe(z.email('Неверный email.'));

export const RegisterDto = z.object({ email: EmailSchema, password: PasswordSchema }).strict();
export const LoginDto = z.object({ email: EmailSchema, password: z.string().min(1).max(128) }).strict();
export const EmailOnlyDto = z.object({ email: EmailSchema }).strict();
export const TokenDto = z.object({ token: z.string().min(20).max(100).regex(/^[A-Za-z0-9_-]+$/) }).strict();
export const ResetDto = TokenDto.extend({ newPassword: PasswordSchema }).strict();
export const ChangePasswordDto = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: PasswordSchema })
  .strict()
  .refine((d) => d.currentPassword !== d.newPassword, { message: 'Новый пароль совпадает с текущим.', path: ['newPassword'] });

export interface PublicUser {
  id: string;
  email: string;
  role: User['role'];
  status: User['status'];
  createdAt: string;
  lastLoginAt: string | null;
}

export const toPublicUser = (u: User): PublicUser => ({
  id: u.id,
  email: u.email,
  role: u.role,
  status: u.status,
  createdAt: u.createdAt.toISOString(),
  lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
});

export interface LoginResult {
  user: PublicUser;
  sid: string;
  csrfToken: string;
}

const VERIFY_TTL_H = 24;
const RESET_TTL_H = 1;
// фиктивный хеш: при неизвестном email время ответа такое же, как при неверном пароле
let DUMMY_HASH: string | null = null;

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly limits: RateLimitService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  private link(path: string, token?: string): string {
    return `${this.env.APP_ORIGIN}${path}${token ? '?token=' + encodeURIComponent(token) : ''}`;
  }

  private async findByEmail(email: string): Promise<User | undefined> {
    const r = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return r[0];
  }

  async findById(id: string): Promise<User | undefined> {
    const r = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return r[0];
  }

  /* новый одноразовый токен; прежние неиспользованные токены того же типа гасятся */
  private async issueToken(userId: string, type: 'VERIFY_EMAIL' | 'RESET_PASSWORD', ttlHours: number): Promise<string> {
    const raw = randomToken(32);
    await this.db.transaction(async (tx) => {
      await tx
        .update(emailTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(emailTokens.userId, userId), eq(emailTokens.type, type), isNull(emailTokens.usedAt)));
      await tx.insert(emailTokens).values({ userId, type, tokenHash: sha256hex(raw), expiresAt: new Date(Date.now() + ttlHours * 3600_000) });
    });
    return raw;
  }

  /* атомарно: токен годен, не использован, не истёк → помечается использованным */
  private async consumeToken(raw: string, type: 'VERIFY_EMAIL' | 'RESET_PASSWORD'): Promise<string | null> {
    const r = await this.db
      .update(emailTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(emailTokens.tokenHash, sha256hex(raw)), eq(emailTokens.type, type), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
      .returning({ userId: emailTokens.userId });
    return r[0]?.userId ?? null;
  }

  async register(dto: z.infer<typeof RegisterDto>, meta: RequestMeta): Promise<void> {
    await this.limits.enforce({ key: `reg:ip:${meta.ip}`, max: 5, windowSec: 60 }, { key: `reg:em:${dto.email}`, max: 3, windowSec: 900 });
    const existing = await this.findByEmail(dto.email);
    if (existing) {
      // ответ одинаковый, чтобы нельзя было узнать, занят ли email; владельцу уходит письмо
      if (existing.status === 'PENDING') {
        const t = await this.issueToken(existing.id, 'VERIFY_EMAIL', VERIFY_TTL_H);
        await this.mail.send(this.mail.verifyEmail(existing.email, this.link('/verify-email', t)));
      } else {
        await this.mail.send(this.mail.alreadyRegistered(existing.email, this.link('/login'), this.link('/forgot-password')));
      }
      return;
    }
    const passwordHash = await this.hasher.hash(dto.password);
    let created: User | undefined;
    try {
      const r = await this.db.insert(users).values({ email: dto.email, passwordHash, role: 'USER', status: 'PENDING' }).returning();
      created = r[0];
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return; // одновременная регистрация того же email
      throw err;
    }
    if (!created) throw new Error('insert user returned no row');
    const token = await this.issueToken(created.id, 'VERIFY_EMAIL', VERIFY_TTL_H);
    const sent = await this.mail.send(this.mail.verifyEmail(created.email, this.link('/verify-email', token)));
    await this.audit.record('AUTH_REGISTER', created.id, meta, { mailSent: sent });
  }

  async resendVerification(email: string, meta: RequestMeta): Promise<void> {
    await this.limits.enforce({ key: `rsv:ip:${meta.ip}`, max: 10, windowSec: 60 }, { key: `rsv:em:${email}`, max: 3, windowSec: 900 });
    const u = await this.findByEmail(email);
    if (!u || u.status !== 'PENDING') return;
    const t = await this.issueToken(u.id, 'VERIFY_EMAIL', VERIFY_TTL_H);
    await this.mail.send(this.mail.verifyEmail(u.email, this.link('/verify-email', t)));
  }

  async verifyEmail(token: string, meta: RequestMeta): Promise<void> {
    await this.limits.enforce({ key: `vfy:ip:${meta.ip}`, max: 20, windowSec: 60 });
    const uid = await this.consumeToken(token, 'VERIFY_EMAIL');
    if (!uid) throw Errors.badRequest('TOKEN_INVALID', 'Ссылка недействительна или устарела. Запросите новое письмо.');
    // заблокированный пользователь остаётся заблокированным; подтверждается только email
    await this.db
      .update(users)
      .set({ emailVerifiedAt: new Date(), status: sql`CASE WHEN ${users.status} = 'PENDING' THEN 'ACTIVE'::user_status ELSE ${users.status} END`, updatedAt: new Date() })
      .where(eq(users.id, uid));
    await this.audit.record('AUTH_VERIFY_EMAIL', uid, meta);
  }

  async login(dto: z.infer<typeof LoginDto>, meta: RequestMeta): Promise<LoginResult> {
    const pairKey = `login:pair:${meta.ip}:${dto.email}`;
    await this.limits.enforce({ key: pairKey, max: 5, windowSec: 60 }, { key: `login:ip:${meta.ip}`, max: 30, windowSec: 60 });

    const u = await this.findByEmail(dto.email);
    const invalid = () => new ApiError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Неверный email или пароль.');
    if (!u) {
      if (!DUMMY_HASH) DUMMY_HASH = await this.hasher.hash(randomToken(16));
      await this.hasher.verify(DUMMY_HASH, dto.password);
      await this.audit.record('AUTH_LOGIN_FAILED', null, meta, { reason: 'unknown_email', emailHash: sha256hex(dto.email).slice(0, 16) });
      throw invalid();
    }
    const locked = (until: Date) => {
      const sec = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
      return new ApiError(HttpStatus.LOCKED, 'ACCOUNT_LOCKED', `Вход временно заблокирован после нескольких неудачных попыток. Повторите через ${Math.ceil(sec / 60)} мин.`, { retryAfterSec: sec }, { 'Retry-After': String(sec) });
    };
    if (u.lockoutUntil && u.lockoutUntil.getTime() > Date.now()) throw locked(u.lockoutUntil);

    const ok = await this.hasher.verify(u.passwordHash, dto.password);
    if (!ok) {
      const max = this.env.LOGIN_MAX_FAILED;
      const r = await this.db
        .update(users)
        .set({
          failedLoginAttempts: sql`CASE WHEN ${users.failedLoginAttempts} + 1 >= ${max} THEN 0 ELSE ${users.failedLoginAttempts} + 1 END`,
          lockoutUntil: sql`CASE WHEN ${users.failedLoginAttempts} + 1 >= ${max} THEN now() + make_interval(mins => ${this.env.LOGIN_LOCKOUT_MIN}) ELSE ${users.lockoutUntil} END`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, u.id))
        .returning({ lockoutUntil: users.lockoutUntil, attempts: users.failedLoginAttempts });
      const row = r[0];
      await this.audit.record('AUTH_LOGIN_FAILED', u.id, meta, { reason: 'bad_password' });
      if (row?.lockoutUntil && row.lockoutUntil.getTime() > Date.now()) {
        await this.audit.record('AUTH_LOCKOUT', u.id, meta, { minutes: this.env.LOGIN_LOCKOUT_MIN });
        throw locked(row.lockoutUntil);
      }
      throw invalid();
    }
    if (u.status === 'BLOCKED') throw new ApiError(HttpStatus.FORBIDDEN, 'ACCOUNT_BLOCKED', 'Аккаунт заблокирован администратором.');
    if (u.status === 'PENDING') throw new ApiError(HttpStatus.FORBIDDEN, 'EMAIL_NOT_VERIFIED', 'Email не подтверждён. Откройте ссылку из письма или запросите новое письмо.');

    const patch: Partial<typeof users.$inferInsert> = { failedLoginAttempts: 0, lockoutUntil: null, lastLoginAt: new Date(), updatedAt: new Date() };
    if (this.hasher.needsRehash(u.passwordHash)) patch.passwordHash = await this.hasher.hash(dto.password);
    const upd = await this.db.update(users).set(patch).where(eq(users.id, u.id)).returning();
    const fresh = upd[0] ?? u;
    await this.limits.reset(pairKey);
    const { sid, csrf } = await this.sessions.create({ uid: u.id, role: fresh.role, email: fresh.email, ip: meta.ip, ua: meta.userAgent });
    await this.audit.record('AUTH_LOGIN_SUCCESS', u.id, meta);
    return { user: toPublicUser(fresh), sid, csrfToken: csrf };
  }

  async me(s: LoadedSession): Promise<PublicUser> {
    const u = await this.findById(s.uid);
    if (!u || u.status !== 'ACTIVE') {
      await this.sessions.destroyAllForUser(s.uid);
      throw Errors.unauthorized();
    }
    return toPublicUser(u);
  }

  async logout(sid: string | undefined, s: LoadedSession | undefined, meta: RequestMeta): Promise<void> {
    await this.sessions.destroy(sid);
    if (s) await this.audit.record('AUTH_LOGOUT', s.uid, meta);
  }

  async logoutAll(s: LoadedSession, meta: RequestMeta): Promise<number> {
    const n = await this.sessions.destroyAllForUser(s.uid);
    await this.audit.record('AUTH_LOGOUT_ALL', s.uid, meta, { sessions: n });
    return n;
  }

  /* смена пароля: все другие сеансы закрываются, текущий получает новый идентификатор */
  async changePassword(s: LoadedSession, dto: z.infer<typeof ChangePasswordDto>, meta: RequestMeta): Promise<{ sid: string; csrfToken: string }> {
    await this.limits.enforce({ key: `chpw:${s.uid}`, max: 5, windowSec: 900 });
    const u = await this.findById(s.uid);
    if (!u || u.status !== 'ACTIVE') throw Errors.unauthorized();
    if (!(await this.hasher.verify(u.passwordHash, dto.currentPassword))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'INVALID_CURRENT_PASSWORD', 'Текущий пароль указан неверно.');
    }
    const passwordHash = await this.hasher.hash(dto.newPassword);
    await this.db.update(users).set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, u.id));
    await this.sessions.destroyAllForUser(u.id);
    const n = await this.sessions.create({ uid: u.id, role: u.role, email: u.email, ip: meta.ip, ua: meta.userAgent });
    await this.mail.send(this.mail.passwordChanged(u.email));
    await this.audit.record('AUTH_PASSWORD_CHANGE', u.id, meta);
    return { sid: n.sid, csrfToken: n.csrf };
  }

  async forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    await this.limits.enforce({ key: `fpw:ip:${meta.ip}`, max: 10, windowSec: 60 }, { key: `fpw:em:${email}`, max: 3, windowSec: 900 });
    const u = await this.findByEmail(email);
    if (!u || u.status === 'BLOCKED') {
      await this.audit.record('AUTH_PASSWORD_RESET_REQUEST', null, meta, { found: false });
      return;
    }
    const t = await this.issueToken(u.id, 'RESET_PASSWORD', RESET_TTL_H);
    const sent = await this.mail.send(this.mail.resetPassword(u.email, this.link('/reset-password', t)));
    await this.audit.record('AUTH_PASSWORD_RESET_REQUEST', u.id, meta, { mailSent: sent });
  }

  async resetPassword(dto: z.infer<typeof ResetDto>, meta: RequestMeta): Promise<void> {
    await this.limits.enforce({ key: `rpw:ip:${meta.ip}`, max: 20, windowSec: 60 });
    const uid = await this.consumeToken(dto.token, 'RESET_PASSWORD');
    if (!uid) throw Errors.badRequest('TOKEN_INVALID', 'Ссылка недействительна или устарела. Запросите сброс пароля ещё раз.');
    const passwordHash = await this.hasher.hash(dto.newPassword);
    const now = new Date();
    // владение email доказано письмом: аккаунт в ожидании подтверждения становится активным
    const r = await this.db
      .update(users)
      .set({
        passwordHash,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockoutUntil: null,
        emailVerifiedAt: sql`COALESCE(${users.emailVerifiedAt}, now())`,
        status: sql`CASE WHEN ${users.status} = 'PENDING' THEN 'ACTIVE'::user_status ELSE ${users.status} END`,
        updatedAt: now,
      })
      .where(eq(users.id, uid))
      .returning();
    const u = r[0];
    if (!u) throw Errors.notFound('Пользователь');
    await this.sessions.destroyAllForUser(uid);
    await this.mail.send(this.mail.passwordChanged(u.email));
    await this.audit.record('AUTH_PASSWORD_RESET', uid, meta);
  }

  /* первый администратор из ADMIN_EMAIL/ADMIN_PASSWORD, только если администраторов ещё нет */
  async bootstrapAdmin(): Promise<void> {
    const email = this.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = this.env.ADMIN_PASSWORD;
    if (!email || !password) return;
    const pw = PasswordSchema.safeParse(password);
    if (!pw.success) {
      this.log.error({ msg: 'ADMIN_PASSWORD не соответствует требованиям к паролю — администратор не создан' });
      return;
    }
    const hash = await this.hasher.hash(password);
    const created = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(74210312)`);
      const admins = await tx.select({ id: users.id }).from(users).where(eq(users.role, 'ADMIN')).limit(1);
      if (admins.length) return null;
      const ex = await tx.select().from(users).where(eq(users.email, email)).limit(1);
      if (ex[0]) {
        const r = await tx.update(users).set({ role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: ex[0].emailVerifiedAt ?? new Date(), updatedAt: new Date() }).where(eq(users.id, ex[0].id)).returning();
        return r[0] ?? null;
      }
      const r = await tx.insert(users).values({ email, passwordHash: hash, role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: new Date() }).returning();
      return r[0] ?? null;
    });
    if (created) {
      await this.audit.record('ADMIN_BOOTSTRAP', created.id, null, { email: created.email });
      this.log.log({ msg: 'первый администратор создан', email: created.email });
    }
  }
}
