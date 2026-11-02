import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { Env } from '../config/env';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export const DB = Symbol('DB');
export const PG_POOL = Symbol('PG_POOL');

export function createPool(e: Env): Pool {
  const pool = new Pool({
    connectionString: e.DATABASE_URL,
    min: e.DB_POOL_MIN,
    max: e.DB_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: e.DB_STATEMENT_TIMEOUT_MS,
    application_name: 'eesim-backend',
  });
  // ошибка простаивающего соединения не должна ронять процесс
  pool.on('error', (err) => {
    process.stderr.write(JSON.stringify({ level: 'error', msg: 'pg pool error', err: err.message }) + '\n');
  });
  return pool;
}

export function createDb(pool: Pool): Db {
  return drizzle(pool, { schema });
}
