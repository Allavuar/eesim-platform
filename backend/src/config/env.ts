import { z } from 'zod';

/* Все настройки — только из переменных окружения. Ошибка в настройке останавливает запуск. */
const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_ORIGIN: z.url().transform((u) => u.replace(/\/+$/, '')),
    // адреса обратных прокси, которым можно верить в X-Forwarded-For (CIDR через запятую); пусто — не верить никому
    TRUST_PROXY_CIDRS: z
      .string()
      .default('127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16')
      .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean)),

    DATABASE_URL: z.string().min(1),
    DATABASE_URL_DIRECT: z.string().min(1).optional(),
    DB_POOL_MIN: z.coerce.number().int().min(0).default(10),
    DB_POOL_MAX: z.coerce.number().int().min(1).default(100),
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).default(15000),

    REDIS_URL: z.string().min(1),

    COOKIE_SECURE: bool.default(true),
    SESSION_IDLE_TTL_SEC: z.coerce.number().int().min(300).default(7 * 24 * 3600),
    SESSION_ABSOLUTE_TTL_SEC: z.coerce.number().int().min(600).default(30 * 24 * 3600),

    ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).default(2),
    ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),

    LOGIN_MAX_FAILED: z.coerce.number().int().min(1).default(5),
    LOGIN_LOCKOUT_MIN: z.coerce.number().int().min(1).default(15),

    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: bool.default(false),
    SMTP_REQUIRE_TLS: bool.default(true),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().min(3),

    GRIDS_PER_USER_MAX: z.coerce.number().int().min(1).default(200),
    GRID_MAX_BYTES: z.coerce.number().int().min(10_000).default(1_048_576),

    ADMIN_EMAIL: z.email().optional(),
    ADMIN_PASSWORD: z.string().optional(),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  })
  .superRefine((e, ctx) => {
    if (e.DB_POOL_MIN > e.DB_POOL_MAX) ctx.addIssue({ code: 'custom', path: ['DB_POOL_MIN'], message: 'DB_POOL_MIN больше DB_POOL_MAX' });
    if (e.SESSION_IDLE_TTL_SEC > e.SESSION_ABSOLUTE_TTL_SEC) ctx.addIssue({ code: 'custom', path: ['SESSION_IDLE_TTL_SEC'], message: 'неактивный срок больше абсолютного' });
    if ((e.ADMIN_EMAIL && !e.ADMIN_PASSWORD) || (!e.ADMIN_EMAIL && e.ADMIN_PASSWORD))
      ctx.addIssue({ code: 'custom', path: ['ADMIN_EMAIL'], message: 'ADMIN_EMAIL и ADMIN_PASSWORD задаются вместе' });
    if (e.NODE_ENV === 'production' && !e.APP_ORIGIN.startsWith('https://') && e.COOKIE_SECURE)
      ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'в production с COOKIE_SECURE=true адрес должен быть https://' });
    if (e.SMTP_USER && !e.SMTP_PASSWORD) ctx.addIssue({ code: 'custom', path: ['SMTP_PASSWORD'], message: 'нужен пароль SMTP' });
  });

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new Error('Неверные переменные окружения:\n' + lines.join('\n'));
  }
  return parsed.data;
}

export function env(): Env {
  if (!cached) cached = loadEnv();
  return cached;
}

/* для тестов: сбросить кэш после изменения process.env */
export function resetEnvCache(): void {
  cached = null;
}

export const ENV = Symbol('ENV');
