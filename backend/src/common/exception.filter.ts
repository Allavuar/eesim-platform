import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors';

interface PgLikeError {
  code?: string;
  constraint?: string;
}

/* Все ошибки — в одном формате. Внутренние детали (SQL, стек) наружу не уходят. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const req = ctx.getRequest<FastifyRequest>();

    if (exception instanceof ApiError) {
      if (exception.headers) for (const [k, v] of Object.entries(exception.headers)) reply.header(k, v);
      reply.status(exception.getStatus()).send(exception.getResponse());
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message = typeof body === 'string' ? body : (body as { message?: unknown }).message;
      reply.status(status).send({ error: HttpStatus[status] ?? 'HTTP_ERROR', message: typeof message === 'string' ? message : 'Ошибка запроса.' });
      return;
    }
    const fe = exception as { statusCode?: number; code?: string; message?: string };
    if (typeof fe?.statusCode === 'number' && fe.statusCode >= 400 && fe.statusCode < 500) {
      // ошибки разбора тела запроса Fastify (неверный JSON, слишком большой размер)
      const tooLarge = fe.code === 'FST_ERR_CTP_BODY_TOO_LARGE';
      reply.status(fe.statusCode).send({ error: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', message: tooLarge ? 'Запрос слишком большой.' : 'Неверный формат запроса.' });
      return;
    }
    const pg = exception as PgLikeError;
    if (pg && typeof pg.code === 'string') {
      if (pg.code === '23505') { reply.status(409).send({ error: 'CONFLICT', message: 'Такая запись уже существует.' }); return; }
      if (pg.code === '23503') { reply.status(409).send({ error: 'CONFLICT', message: 'Связанная запись не найдена.' }); return; }
      if (pg.code === '23514' || pg.code === '22P02') { reply.status(400).send({ error: 'VALIDATION_FAILED', message: 'Данные не прошли проверку базы данных.' }); return; }
      if (pg.code === '57014') { reply.status(503).send({ error: 'TIMEOUT', message: 'База данных не ответила вовремя. Повторите запрос.' }); return; }
    }
    this.log.error({ msg: 'unhandled error', path: req.url, method: req.method, err: exception instanceof Error ? { message: exception.message, stack: exception.stack } : String(exception) });
    reply.status(500).send({ error: 'INTERNAL', message: 'Внутренняя ошибка сервера.' });
  }
}
