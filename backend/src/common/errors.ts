import { HttpException, HttpStatus } from '@nestjs/common';

/* Единый формат ошибок API: { error: КОД, message: текст для человека, details?: ... } */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, message: string, details?: unknown, headers?: Record<string, string>) {
    super({ error: code, message, ...(details !== undefined ? { details } : {}) }, status);
    this.headers = headers;
  }
  readonly headers?: Record<string, string>;
}

export const Errors = {
  validation: (details: unknown) => new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Данные запроса не прошли проверку.', details),
  unauthorized: () => new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Нужен вход в систему.'),
  forbidden: (msg = 'Недостаточно прав.') => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', msg),
  csrf: () => new ApiError(HttpStatus.FORBIDDEN, 'CSRF_FAILED', 'Запрос отклонён: неверный CSRF-токен. Обновите страницу.'),
  notFound: (what = 'Объект') => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} не найден.`),
  conflict: (code: string, msg: string, details?: unknown) => new ApiError(HttpStatus.CONFLICT, code, msg, details),
  tooMany: (retryAfterSec: number) =>
    new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', `Слишком много запросов. Повторите через ${retryAfterSec} с.`, { retryAfterSec }, { 'Retry-After': String(retryAfterSec) }),
  payloadTooLarge: (limit: number) => new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'PAYLOAD_TOO_LARGE', `Схема больше допустимого размера (${Math.round(limit / 1024)} КБ).`),
  badRequest: (code: string, msg: string) => new ApiError(HttpStatus.BAD_REQUEST, code, msg),
};
