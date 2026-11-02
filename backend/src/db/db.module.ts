import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { ENV, Env } from '../config/env';
import { createDb, createPool, DB, PG_POOL } from './db';

@Global()
@Module({
  providers: [
    { provide: PG_POOL, inject: [ENV], useFactory: (e: Env) => createPool(e) },
    { provide: DB, inject: [PG_POOL], useFactory: (p: Pool) => createDb(p) },
  ],
  exports: [DB, PG_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
