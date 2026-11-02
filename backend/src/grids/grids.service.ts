import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { ENV, Env } from '../config/env';
import { randomToken } from '../common/crypto';
import { Errors } from '../common/errors';
import { likeContains } from '../common/like';
import { RequestMeta } from '../common/request-meta';
import { Db, DB } from '../db/db';
import { Grid, grids } from '../db/schema';
import { CreateGridDto, ListQuery, UpdateGridDto } from './grids.dto';

export interface GridSummary {
  id: string;
  title: string;
  description: string | null;
  version: number;
  isPublic: boolean;
  shareSlug: string | null;
  createdAt: string;
  updatedAt: string;
  counts: { stations: number; substations: number; loads: number; lines: number };
}

export interface GridFull extends Omit<GridSummary, 'counts'> {
  schemaData: unknown;
}

const full = (g: Grid): GridFull => ({
  id: g.id,
  title: g.title,
  description: g.description,
  version: g.version,
  isPublic: g.isPublic,
  shareSlug: g.isPublic ? g.shareSlug : null,
  createdAt: g.createdAt.toISOString(),
  updatedAt: g.updatedAt.toISOString(),
  schemaData: g.schemaData,
});

const jlen = (k: string) => sql<number>`COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(${grids.schemaData} -> ${k}) = 'array' THEN ${grids.schemaData} -> ${k} END), 0)`.mapWith(Number);

@Injectable()
export class GridsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  private checkSize(data: unknown): void {
    const bytes = Buffer.byteLength(JSON.stringify(data), 'utf8');
    if (bytes > this.env.GRID_MAX_BYTES) throw Errors.payloadTooLarge(this.env.GRID_MAX_BYTES);
  }

  async list(uid: string, q: z.infer<typeof ListQuery>): Promise<{ items: GridSummary[]; total: number; page: number; limit: number }> {
    const where = and(eq(grids.userId, uid), q.search ? ilike(grids.title, likeContains(q.search)) : undefined);
    const order = q.sort === 'title' ? asc(grids.title) : q.sort === 'created' ? desc(grids.createdAt) : desc(grids.updatedAt);
    const [rows, totalRow] = await Promise.all([
      this.db
        .select({
          id: grids.id, title: grids.title, description: grids.description, version: grids.version, isPublic: grids.isPublic,
          shareSlug: grids.shareSlug, createdAt: grids.createdAt, updatedAt: grids.updatedAt,
          stations: jlen('stations'), substations: jlen('substations'), loads: jlen('loads'), lines: jlen('lines'),
        })
        .from(grids)
        .where(where)
        .orderBy(order, desc(grids.id))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit),
      this.db.select({ n: count() }).from(grids).where(where),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id, title: r.title, description: r.description, version: r.version, isPublic: r.isPublic,
        shareSlug: r.isPublic ? r.shareSlug : null, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
        counts: { stations: r.stations, substations: r.substations, loads: r.loads, lines: r.lines },
      })),
      total: totalRow[0]?.n ?? 0,
      page: q.page,
      limit: q.limit,
    };
  }

  async get(uid: string, id: string): Promise<GridFull> {
    const r = await this.db.select().from(grids).where(and(eq(grids.id, id), eq(grids.userId, uid))).limit(1);
    if (!r[0]) throw Errors.notFound('Схема');
    return full(r[0]);
  }

  async create(uid: string, dto: z.infer<typeof CreateGridDto>, meta: RequestMeta): Promise<GridFull> {
    this.checkSize(dto.schemaData);
    const g = await this.db.transaction(async (tx) => {
      // лимит схем на пользователя без гонки: блокировка на время транзакции по пользователю
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${uid}))`);
      const n = await tx.select({ n: count() }).from(grids).where(eq(grids.userId, uid));
      if ((n[0]?.n ?? 0) >= this.env.GRIDS_PER_USER_MAX) {
        throw Errors.conflict('GRID_LIMIT', `Достигнут предел: ${this.env.GRIDS_PER_USER_MAX} схем. Удалите ненужные схемы.`);
      }
      const r = await tx.insert(grids).values({ userId: uid, title: dto.title, description: dto.description ?? null, schemaData: dto.schemaData }).returning();
      return r[0];
    });
    if (!g) throw new Error('insert grid returned no row');
    await this.audit.record('GRID_CREATE', uid, meta, { gridId: g.id });
    return full(g);
  }

  /* оптимистичная блокировка: запись проходит, только если версия не изменилась */
  async update(uid: string, id: string, dto: z.infer<typeof UpdateGridDto>): Promise<GridFull> {
    if (dto.schemaData !== undefined) this.checkSize(dto.schemaData);
    const patch: Partial<typeof grids.$inferInsert> = { updatedAt: new Date(), version: sql`${grids.version} + 1` as unknown as number };
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.schemaData !== undefined) patch.schemaData = dto.schemaData;
    const r = await this.db
      .update(grids)
      .set(patch)
      .where(and(eq(grids.id, id), eq(grids.userId, uid), eq(grids.version, dto.version)))
      .returning();
    if (r[0]) return full(r[0]);
    const cur = await this.db
      .select({ version: grids.version, updatedAt: grids.updatedAt, title: grids.title })
      .from(grids)
      .where(and(eq(grids.id, id), eq(grids.userId, uid)))
      .limit(1);
    if (!cur[0]) throw Errors.notFound('Схема');
    throw Errors.conflict('VERSION_CONFLICT', 'Схему уже изменили в другом окне или на другом устройстве.', {
      currentVersion: cur[0].version,
      updatedAt: cur[0].updatedAt.toISOString(),
      title: cur[0].title,
    });
  }

  async share(uid: string, id: string, isPublic: boolean, meta: RequestMeta): Promise<GridFull> {
    // при закрытии ссылка удаляется: старая ссылка больше не работает
    const r = await this.db
      .update(grids)
      .set({ isPublic, shareSlug: isPublic ? sql`COALESCE(${grids.shareSlug}, ${randomToken(16)})` : null, updatedAt: new Date() })
      .where(and(eq(grids.id, id), eq(grids.userId, uid)))
      .returning();
    if (!r[0]) throw Errors.notFound('Схема');
    await this.audit.record(isPublic ? 'GRID_SHARE' : 'GRID_UNSHARE', uid, meta, { gridId: id });
    return full(r[0]);
  }

  async remove(uid: string, id: string, meta: RequestMeta): Promise<void> {
    const r = await this.db.delete(grids).where(and(eq(grids.id, id), eq(grids.userId, uid))).returning({ id: grids.id, title: grids.title });
    if (!r[0]) throw Errors.notFound('Схема');
    await this.audit.record('GRID_DELETE', uid, meta, { gridId: id, title: r[0].title });
  }

  async getPublic(slug: string): Promise<{ title: string; description: string | null; schemaData: unknown; updatedAt: string }> {
    const r = await this.db
      .select({ title: grids.title, description: grids.description, schemaData: grids.schemaData, updatedAt: grids.updatedAt })
      .from(grids)
      .where(and(eq(grids.shareSlug, slug), eq(grids.isPublic, true)))
      .limit(1);
    if (!r[0]) throw Errors.notFound('Схема');
    return { ...r[0], updatedAt: r[0].updatedAt.toISOString() };
  }
}
