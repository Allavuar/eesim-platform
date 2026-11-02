import 'reflect-metadata';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import Redis from 'ioredis';
import { Client } from 'pg';
import { SMTPServer } from 'smtp-server';
import { createApp } from '../src/app.factory';
import { loadEnv } from '../src/config/env';
import { runMigrations } from '../src/db/migrate';

/* Тесты идут на настоящих PostgreSQL, Redis и SMTP (локальный SMTP-сервер принимает письма). */
export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:55432/eesim_test';
export const TEST_REDIS = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:56379/5';
export const ORIGIN = 'http://app.test';
export const ADMIN = { email: 'root@app.test', password: 'Adm1n!Passw0rd' };

export interface Captured {
  to: string;
  raw: string;
}

export class MailSink {
  readonly messages: Captured[] = [];
  private server: SMTPServer;
  port = 0;
  constructor() {
    this.server = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      onData: (stream, session, cb) => {
        let raw = '';
        stream.on('data', (c: Buffer) => (raw += c.toString('utf8')));
        stream.on('end', () => {
          this.messages.push({ to: session.envelope.rcptTo.map((r) => r.address).join(','), raw });
          cb();
        });
      },
    });
  }
  start(): Promise<void> {
    return new Promise((res) => {
      this.server.listen(0, '127.0.0.1', () => {
        const a = this.server.server.address();
        this.port = typeof a === 'object' && a ? a.port : 0;
        res();
      });
    });
  }
  stop(): Promise<void> {
    return new Promise((res) => this.server.close(() => res()));
  }
  /* последний токен из письма этому адресату (текстовая часть: ...?token=XXX) */
  lastToken(to: string, path: string): string {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (!m.to.includes(to)) continue;
      const flat = m.raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
      const re = new RegExp(path.replace(/\//g, '\\/') + '\\?token=([A-Za-z0-9_-]{20,100})');
      const mm = flat.match(re);
      if (mm) return mm[1]!;
    }
    throw new Error(`нет письма для ${to} со ссылкой ${path}`);
  }
}

export async function resetDatabase(): Promise<void> {
  const c = new Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await c.end();
  await runMigrations(TEST_DB);
  const r = new Redis(TEST_REDIS);
  await r.flushdb();
  await r.quit();
}

export async function bootApp(sink: MailSink, extra: Record<string, string> = {}): Promise<NestFastifyApplication> {
  const e = loadEnv({
    NODE_ENV: 'test',
    APP_ORIGIN: ORIGIN,
    DATABASE_URL: TEST_DB,
    DB_POOL_MIN: '0',
    DB_POOL_MAX: '10',
    REDIS_URL: TEST_REDIS,
    COOKIE_SECURE: 'false',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(sink.port),
    SMTP_SECURE: 'false',
    SMTP_REQUIRE_TLS: 'false',
    MAIL_FROM: 'Диспетчер ЕЭС <noreply@app.test>',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    GRIDS_PER_USER_MAX: '5',
    GRID_MAX_BYTES: '200000',
    ARGON2_TIME_COST: '2',
    ...extra,
  });
  const app = await createApp(e);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export interface Res {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Record<string, string | string[] | number | undefined>;
  cookie?: string;
}

/* клиент с cookie-хранилищем, как браузер */
export class Agent {
  cookie = '';
  csrf = '';
  constructor(
    private readonly app: NestFastifyApplication,
    public ip = '10.1.0.1',
  ) {}

  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const h: Record<string, string> = { origin: ORIGIN, ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf && method !== 'GET' && !('x-csrf-token' in headers)) h['x-csrf-token'] = this.csrf;
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await this.app.getHttpAdapter().getInstance().inject({
      method: method as 'GET',
      url,
      headers: h,
      payload: body === undefined ? undefined : JSON.stringify(body),
      remoteAddress: this.ip,
    });
    const sc = r.headers['set-cookie'];
    const list = Array.isArray(sc) ? sc : sc ? [sc] : [];
    for (const c of list) {
      const [pair] = c.split(';');
      if (!pair) continue;
      const [name, val] = pair.split('=');
      if (name === 'sid') this.cookie = val ? `sid=${val}` : '';
    }
    let parsed: unknown = null;
    try {
      parsed = r.body ? JSON.parse(r.body) : null;
    } catch {
      parsed = r.body;
    }
    return { status: r.statusCode, body: parsed, headers: r.headers };
  }
  get(url: string) { return this.req('GET', url); }
  post(url: string, body?: unknown, headers?: Record<string, string>) { return this.req('POST', url, body ?? {}, headers); }
  put(url: string, body: unknown) { return this.req('PUT', url, body); }
  patch(url: string, body: unknown) { return this.req('PATCH', url, body); }
  del(url: string) { return this.req('DELETE', url); }

  async login(email: string, password: string): Promise<Res> {
    const r = await this.post('/api/auth/login', { email, password });
    if (r.status === 200) this.csrf = r.body.csrfToken;
    return r;
  }
}

export async function registerAndVerify(app: NestFastifyApplication, sink: MailSink, email: string, password: string, ip: string): Promise<Agent> {
  const a = new Agent(app, ip);
  const r = await a.post('/api/auth/register', { email, password });
  if (r.status !== 202) throw new Error('register ' + r.status + ' ' + JSON.stringify(r.body));
  const t = sink.lastToken(email, '/verify-email');
  const v = await a.post('/api/auth/verify-email', { token: t });
  if (v.status !== 200) throw new Error('verify ' + v.status);
  const l = await a.login(email, password);
  if (l.status !== 200) throw new Error('login ' + l.status + ' ' + JSON.stringify(l.body));
  return a;
}
