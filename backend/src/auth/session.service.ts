import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV, Env } from '../config/env';
import { randomToken, sha256hex } from '../common/crypto';
import { Role } from '../db/schema';
import { REDIS } from '../redis/redis.module';

export interface SessionData {
  uid: string;
  role: Role;
  email: string;
  csrf: string;
  createdAt: number;
  lastSeen: number;
  ip: string;
  ua: string | null;
}

export interface LoadedSession extends SessionData {
  key: string;
}

/* Серверные сессии в Redis. В cookie — случайный идентификатор (256 бит).
   В Redis ключ — SHA-256 от идентификатора: утечка Redis не даёт готовых cookie. */
@Injectable()
export class SessionService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  cookieName(): string {
    return this.env.COOKIE_SECURE ? '__Host-sid' : 'sid';
  }

  private key(hash: string): string {
    return 'sess:' + hash;
  }
  private userSet(uid: string): string {
    return 'usess:' + uid;
  }

  async create(d: Omit<SessionData, 'csrf' | 'createdAt' | 'lastSeen'>): Promise<{ sid: string; csrf: string }> {
    const sid = randomToken(32);
    const csrf = randomToken(32);
    const hash = sha256hex(sid);
    const now = Date.now();
    const data: SessionData = { ...d, csrf, createdAt: now, lastSeen: now };
    await this.redis
      .multi()
      .set(this.key(hash), JSON.stringify(data), 'EX', this.env.SESSION_IDLE_TTL_SEC)
      .sadd(this.userSet(d.uid), hash)
      .expire(this.userSet(d.uid), this.env.SESSION_ABSOLUTE_TTL_SEC)
      .exec();
    return { sid, csrf };
  }

  async load(sid: string | undefined): Promise<LoadedSession | null> {
    if (!sid || sid.length < 20 || sid.length > 100) return null;
    const hash = sha256hex(sid);
    const raw = await this.redis.get(this.key(hash));
    if (!raw) return null;
    let data: SessionData;
    try {
      data = JSON.parse(raw) as SessionData;
    } catch {
      await this.redis.del(this.key(hash));
      return null;
    }
    const now = Date.now();
    if (now - data.createdAt > this.env.SESSION_ABSOLUTE_TTL_SEC * 1000) {
      await this.destroyByHash(data.uid, hash);
      return null;
    }
    // скользящий срок: продлевать не чаще раза в минуту
    if (now - data.lastSeen > 60_000) {
      data.lastSeen = now;
      const left = Math.ceil((data.createdAt + this.env.SESSION_ABSOLUTE_TTL_SEC * 1000 - now) / 1000);
      await this.redis.set(this.key(hash), JSON.stringify(data), 'EX', Math.max(1, Math.min(this.env.SESSION_IDLE_TTL_SEC, left)));
    }
    return { ...data, key: hash };
  }

  async destroy(sid: string | undefined): Promise<void> {
    if (!sid) return;
    const hash = sha256hex(sid);
    const raw = await this.redis.get(this.key(hash));
    if (!raw) return;
    try {
      const d = JSON.parse(raw) as SessionData;
      await this.destroyByHash(d.uid, hash);
    } catch {
      await this.redis.del(this.key(hash));
    }
  }

  private async destroyByHash(uid: string, hash: string): Promise<void> {
    await this.redis.multi().del(this.key(hash)).srem(this.userSet(uid), hash).exec();
  }

  /* выход на всех устройствах; except — оставить текущую сессию */
  async destroyAllForUser(uid: string, exceptHash?: string): Promise<number> {
    const hashes = await this.redis.smembers(this.userSet(uid));
    const victims = hashes.filter((h) => h !== exceptHash);
    if (victims.length) {
      const m = this.redis.multi();
      for (const h of victims) m.del(this.key(h)).srem(this.userSet(uid), h);
      await m.exec();
    }
    return victims.length;
  }

  async countForUser(uid: string): Promise<number> {
    const hashes = await this.redis.smembers(this.userSet(uid));
    if (!hashes.length) return 0;
    const exists = await this.redis.exists(...hashes.map((h) => this.key(h)));
    return exists;
  }
}
