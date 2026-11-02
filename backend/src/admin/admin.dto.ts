import { z } from 'zod';
import { AUDIT_ACTIONS } from '../audit/audit.service';

const term = z
  .string()
  .transform((s) => s.normalize('NFC').trim())
  .pipe(z.string().max(100));

export const UsersQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: term.optional(),
    role: z.enum(['ADMIN', 'USER']).optional(),
    status: z.enum(['ACTIVE', 'BLOCKED', 'PENDING']).optional(),
    sort: z.enum(['created_desc', 'created_asc', 'email', 'last_login']).default('created_desc'),
  })
  .strict();

export const StatusDto = z.object({ status: z.enum(['ACTIVE', 'BLOCKED']) }).strict();
export const RoleDto = z.object({ role: z.enum(['ADMIN', 'USER']) }).strict();

export const AuditQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    userId: z.uuid().optional(),
    action: z.enum(AUDIT_ACTIONS as unknown as [string, ...string[]]).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();
