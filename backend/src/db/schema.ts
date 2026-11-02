import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['ADMIN', 'USER']);
export const userStatus = pgEnum('user_status', ['ACTIVE', 'BLOCKED', 'PENDING']);
export const tokenType = pgEnum('token_type', ['VERIFY_EMAIL', 'RESET_PASSWORD']);

const tsz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    role: userRole('role').notNull().default('USER'),
    status: userStatus('status').notNull().default('PENDING'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockoutUntil: tsz('lockout_until'),
    emailVerifiedAt: tsz('email_verified_at'),
    lastLoginAt: tsz('last_login_at'),
    passwordChangedAt: tsz('password_changed_at'),
    createdAt: tsz('created_at').notNull().defaultNow(),
    updatedAt: tsz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    index('users_created_at_idx').on(t.createdAt),
    index('users_role_status_idx').on(t.role, t.status),
  ],
);

export const grids = pgTable(
  'grids',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    schemaData: jsonb('schema_data').notNull(),
    version: integer('version').notNull().default(1),
    isPublic: boolean('is_public').notNull().default(false),
    shareSlug: varchar('share_slug', { length: 32 }),
    createdAt: tsz('created_at').notNull().defaultNow(),
    updatedAt: tsz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('grids_user_id_idx').on(t.userId),
    index('grids_user_updated_idx').on(t.userId, t.updatedAt.desc()),
    index('grids_created_at_idx').on(t.createdAt),
    uniqueIndex('grids_share_slug_uq').on(t.shareSlug),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 100 }).notNull(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: text('user_agent'),
    details: jsonb('details'),
    timestamp: tsz('timestamp').notNull().defaultNow(),
  },
  (t) => [
    index('audit_user_id_idx').on(t.userId),
    index('audit_timestamp_idx').on(t.timestamp.desc()),
    index('audit_action_idx').on(t.action),
  ],
);

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: tokenType('type').notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: tsz('expires_at').notNull(),
    usedAt: tsz('used_at'),
    createdAt: tsz('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('email_tokens_hash_uq').on(t.tokenHash), index('email_tokens_user_type_idx').on(t.userId, t.type)],
);

export type User = typeof users.$inferSelect;
export type Grid = typeof grids.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type Role = (typeof userRole.enumValues)[number];
export type Status = (typeof userStatus.enumValues)[number];
