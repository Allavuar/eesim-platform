import { eq } from 'drizzle-orm';
import readline from 'node:readline';
import { EmailSchema } from '../auth/auth.service';
import { PasswordHasher, PasswordSchema } from '../auth/password';
import { loadEnv } from '../config/env';
import { createDb, createPool } from '../db/db';
import { auditLogs, users } from '../db/schema';

/* Управление администраторами из консоли контейнера:
   node dist/cli/admin.js create --email admin@example.kz   (пароль: из ADMIN_CLI_PASSWORD или ввод без отображения)
   node dist/cli/admin.js promote --email user@example.kz */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function askHidden(q: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Нет терминала для ввода пароля. Задайте ADMIN_CLI_PASSWORD.'));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let muted = false;
    out._writeToOutput = (s: string) => {
      if (!muted) process.stdout.write(s);
    };
    rl.question(q, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    });
    muted = true;
  });
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  const emailRaw = arg('email');
  if ((cmd !== 'create' && cmd !== 'promote') || !emailRaw) {
    throw new Error('Использование: admin.js create|promote --email <email>');
  }
  const email = EmailSchema.parse(emailRaw);
  const e = loadEnv();
  const pool = createPool({ ...e, DB_POOL_MIN: 0, DB_POOL_MAX: 2, DATABASE_URL: e.DATABASE_URL_DIRECT ?? e.DATABASE_URL });
  const db = createDb(pool);
  try {
    const ex = (await db.select().from(users).where(eq(users.email, email)).limit(1))[0];
    if (cmd === 'promote') {
      if (!ex) throw new Error('Пользователь не найден: ' + email);
      if (ex.status === 'BLOCKED') throw new Error('Пользователь заблокирован. Сначала разблокируйте его.');
      await db.update(users).set({ role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: ex.emailVerifiedAt ?? new Date(), updatedAt: new Date() }).where(eq(users.id, ex.id));
      await db.insert(auditLogs).values({ action: 'ADMIN_BOOTSTRAP', userId: ex.id, details: { via: 'cli-promote' } });
      process.stdout.write(`Готово: ${email} — администратор. Его текущие сеансы нужно открыть заново.\n`);
      return;
    }
    if (ex) throw new Error('Пользователь уже существует. Используйте команду promote.');
    const pw = process.env.ADMIN_CLI_PASSWORD ?? (await askHidden('Пароль администратора: '));
    const parsed = PasswordSchema.safeParse(pw);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' '));
    const hash = await new PasswordHasher(e).hash(pw);
    const r = await db.insert(users).values({ email, passwordHash: hash, role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: new Date() }).returning({ id: users.id });
    await db.insert(auditLogs).values({ action: 'ADMIN_BOOTSTRAP', userId: r[0]?.id ?? null, details: { via: 'cli-create' } });
    process.stdout.write(`Готово: администратор ${email} создан.\n`);
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  process.stderr.write('Ошибка: ' + (err instanceof Error ? err.message : String(err)) + '\n');
  process.exit(1);
});
