import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV, Env } from '../config/env';

export const REDIS = Symbol('REDIS');

export function createRedis(url: string): Redis {
  const r = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: 5000,
    retryStrategy: (n) => Math.min(n * 200, 3000),
  });
  r.on('error', (err) => {
    process.stderr.write(JSON.stringify({ level: 'error', msg: 'redis error', err: err.message }) + '\n');
  });
  return r;
}

@Global()
@Module({
  providers: [{ provide: REDIS, inject: [ENV], useFactory: (e: Env) => createRedis(e.REDIS_URL) }],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
