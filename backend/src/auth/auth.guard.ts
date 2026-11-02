import { applyDecorators, CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyRequest } from 'fastify';
import { safeEqual } from '../common/crypto';
import { Errors } from '../common/errors';
import { Role } from '../db/schema';
import { LoadedSession, SessionService } from './session.service';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: LoadedSession;
  }
}

const ROLES = 'auth:roles';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/* Проверка сессии, CSRF-токена (для изменяющих запросов) и роли. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const sid = req.cookies?.[this.sessions.cookieName()];
    const s = await this.sessions.load(sid);
    if (!s) throw Errors.unauthorized();
    if (!SAFE.has(req.method)) {
      const h = req.headers['x-csrf-token'];
      if (typeof h !== 'string' || !safeEqual(h, s.csrf)) throw Errors.csrf();
    }
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (roles && roles.length && !roles.includes(s.role)) throw Errors.forbidden();
    req.auth = s;
    return true;
  }
}

/* @Auth() — любой вошедший пользователь; @Auth('ADMIN') — только администратор */
export function Auth(...roles: Role[]) {
  return applyDecorators(SetMetadata(ROLES, roles), UseGuards(SessionGuard));
}

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext): LoadedSession => {
  const req = ctx.switchToHttp().getRequest<FastifyRequest>();
  if (!req.auth) throw Errors.unauthorized();
  return req.auth;
});
