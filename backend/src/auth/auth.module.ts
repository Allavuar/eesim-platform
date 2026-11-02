import { Global, Module } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { RateLimitService } from '../common/rate-limit.service';
import { AuthController } from './auth.controller';
import { SessionGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { PASSWORD_HASHER, PasswordHasher } from './password';
import { SessionService } from './session.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    SessionGuard,
    RateLimitService,
    { provide: PASSWORD_HASHER, inject: [ENV], useFactory: (e: Env) => new PasswordHasher(e) },
  ],
  exports: [AuthService, SessionService, SessionGuard, RateLimitService, PASSWORD_HASHER],
})
export class AuthModule {}
