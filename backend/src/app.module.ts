import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/exception.filter';
import { ENV, Env } from './config/env';
import { DbModule } from './db/db.module';
import { GridsController, PublicGridsController } from './grids/grids.controller';
import { GridsService } from './grids/grids.service';
import { HealthController } from './health/health.controller';
import { MailModule } from './mail/mail.service';
import { RedisModule } from './redis/redis.module';

@Module({})
class EnvModule {
  static forRoot(e: Env): DynamicModule {
    return { module: EnvModule, global: true, providers: [{ provide: ENV, useValue: e }], exports: [ENV] };
  }
}

@Module({})
export class AppModule {
  static forRoot(e: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [EnvModule.forRoot(e), DbModule, RedisModule, AuditModule, MailModule, AuthModule],
      controllers: [HealthController, GridsController, PublicGridsController, AdminController],
      providers: [GridsService, AdminService, { provide: APP_FILTER, useClass: AllExceptionsFilter }],
    };
  }
}
