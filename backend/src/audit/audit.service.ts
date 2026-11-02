import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { RequestMeta } from '../common/request-meta';
import { Db, DB } from '../db/db';
import { auditLogs } from '../db/schema';

export type AuditAction =
  | 'AUTH_REGISTER'
  | 'AUTH_VERIFY_EMAIL'
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOCKOUT'
  | 'AUTH_LOGOUT'
  | 'AUTH_LOGOUT_ALL'
  | 'AUTH_PASSWORD_CHANGE'
  | 'AUTH_PASSWORD_RESET_REQUEST'
  | 'AUTH_PASSWORD_RESET'
  | 'GRID_CREATE'
  | 'GRID_DELETE'
  | 'GRID_SHARE'
  | 'GRID_UNSHARE'
  | 'ADMIN_USER_STATUS'
  | 'ADMIN_USER_ROLE'
  | 'ADMIN_REVOKE_SESSIONS'
  | 'ADMIN_BOOTSTRAP';

export const AUDIT_ACTIONS: readonly AuditAction[] = [
  'AUTH_REGISTER', 'AUTH_VERIFY_EMAIL', 'AUTH_LOGIN_SUCCESS', 'AUTH_LOGIN_FAILED', 'AUTH_LOCKOUT', 'AUTH_LOGOUT', 'AUTH_LOGOUT_ALL',
  'AUTH_PASSWORD_CHANGE', 'AUTH_PASSWORD_RESET_REQUEST', 'AUTH_PASSWORD_RESET', 'GRID_CREATE', 'GRID_DELETE', 'GRID_SHARE', 'GRID_UNSHARE',
  'ADMIN_USER_STATUS', 'ADMIN_USER_ROLE', 'ADMIN_REVOKE_SESSIONS', 'ADMIN_BOOTSTRAP',
];

/* Журнал аудита. Ошибка записи журнала не ломает основное действие, но пишется в лог сервера. */
@Injectable()
export class AuditService {
  private readonly log = new Logger('Audit');
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(action: AuditAction, userId: string | null, meta: RequestMeta | null, details?: Record<string, unknown>): Promise<void> {
    try {
      await this.db.insert(auditLogs).values({
        action,
        userId,
        ipAddress: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
        details: details ?? null,
      });
    } catch (err) {
      this.log.error({ msg: 'audit write failed', action, err: err instanceof Error ? err.message : String(err) });
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
