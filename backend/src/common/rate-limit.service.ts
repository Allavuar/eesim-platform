import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';
import { sha256hex } from './crypto';
import { Errors } from './errors';

/* Фиксированное окно в Redis. Атомарно: INCR и установка срока одним Lua-скриптом.
   Ключи хешируются: email и IP не лежат в Redis открытым текстом. */
const SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local t = redis.call('PTTL', KEYS[1])
return {c, t}
`;

export interface Limit {
  key: string;
  max: number;
  windowSec: number;
}

@Injectable()
export class RateLimitService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(l: Limit): Promise<{ count: number; ttlMs: number; blocked: boolean }> {
    const k = 'rl:' + sha256hex(l.key);
    const res = (await this.redis.eval(SCRIPT, 1, k, String(l.windowSec * 1000))) as [number, number];
    const count = Number(res[0]);
    const ttlMs = Number(res[1]) > 0 ? Number(res[1]) : l.windowSec * 1000;
    return { count, ttlMs, blocked: count > l.max };
  }

  /* проверить все лимиты; при превышении любого — 429 с Retry-After */
  async enforce(...limits: Limit[]): Promise<void> {
    let worst = 0;
    for (const l of limits) {
      const r = await this.hit(l);
      if (r.blocked) worst = Math.max(worst, Math.ceil(r.ttlMs / 1000));
    }
    if (worst > 0) throw Errors.tooMany(worst);
  }

  async reset(key: string): Promise<void> {
    await this.redis.del('rl:' + sha256hex(key));
  }
}
