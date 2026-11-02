import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { loadEnv } from '../config/env';

/* Миграции при старте контейнера. Advisory lock: при нескольких репликах миграции выполняет одна. */
const LOCK_KEY = 74_210_311;

export async function runMigrations(connectionString: string): Promise<void> {
  const client = new Client({ connectionString, application_name: 'eesim-migrate' });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    try {
      const folder = path.resolve(__dirname, '..', '..', 'drizzle');
      await migrate(drizzle(client), { migrationsFolder: folder });
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const e = loadEnv();
  runMigrations(e.DATABASE_URL_DIRECT ?? e.DATABASE_URL)
    .then(() => {
      process.stdout.write(JSON.stringify({ level: 'info', msg: 'migrations applied' }) + '\n');
    })
    .catch((err: unknown) => {
      process.stderr.write(JSON.stringify({ level: 'fatal', msg: 'migration failed', err: err instanceof Error ? err.message : String(err) }) + '\n');
      process.exit(1);
    });
}
