import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { ConsoleLogger, LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { Env } from './config/env';

const LEVELS: Record<Env['LOG_LEVEL'], LogLevel[]> = {
  fatal: ['fatal'],
  error: ['fatal', 'error'],
  warn: ['fatal', 'error', 'warn'],
  info: ['fatal', 'error', 'warn', 'log'],
  debug: ['fatal', 'error', 'warn', 'log', 'debug'],
  trace: ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'],
};

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function createApp(e: Env): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    trustProxy: e.TRUST_PROXY_CIDRS.length ? e.TRUST_PROXY_CIDRS : false,
    bodyLimit: e.GRID_MAX_BYTES + 64 * 1024,
    routerOptions: { maxParamLength: 200 },
    logger: false,
    return503OnClosing: true,
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.forRoot(e), adapter, {
    // в production — журнал в JSON (удобно для сбора логов), в разработке — цветной текст
    logger: new ConsoleLogger({ json: e.NODE_ENV === 'production', colors: e.NODE_ENV === 'development', logLevels: e.NODE_ENV === 'test' ? ['fatal', 'error'] : LEVELS[e.LOG_LEVEL] }),
    bufferLogs: false,
  });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();

  await app.register(cookie);
  await app.register(helmet, {
    // API отдаёт только JSON: самая строгая политика
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
    frameguard: { action: 'deny' },
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: false },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
  });
  await app.register(cors, { origin: [e.APP_ORIGIN], credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'X-CSRF-Token'], maxAge: 600 });

  const fastify = app.getHttpAdapter().getInstance();
  // защита от CSRF на уровне Origin: изменяющий запрос из браузера с чужого сайта отклоняется сразу
  fastify.addHook('onRequest', async (req, reply) => {
    if (!UNSAFE.has(req.method)) return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if ((typeof origin === 'string' && origin !== e.APP_ORIGIN) || site === 'cross-site') {
      await reply.code(403).send({ error: 'CSRF_FAILED', message: 'Запрос с чужого сайта отклонён.' });
      return reply;
    }
    const ct = req.headers['content-type'];
    if (req.method !== 'DELETE' && req.headers['content-length'] !== '0' && (typeof ct !== 'string' || !ct.toLowerCase().startsWith('application/json'))) {
      await reply.code(415).send({ error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Нужен Content-Type: application/json.' });
      return reply;
    }
  });
  fastify.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });
  return app;
}
