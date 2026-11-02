import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Auth, CurrentSession } from '../auth/auth.guard';
import { LoadedSession } from '../auth/session.service';
import { metaOf } from '../common/request-meta';
import { ZodPipe } from '../common/zod.pipe';
import { UuidParam } from '../grids/grids.dto';
import { AuditQuery, RoleDto, StatusDto, UsersQuery } from './admin.dto';
import { AdminService } from './admin.service';

@Controller('admin')
@Auth('ADMIN')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('users')
  users(@Query(new ZodPipe(UsersQuery)) q: z.infer<typeof UsersQuery>) {
    return this.admin.listUsers(q);
  }

  @Get('users/:id')
  user(@Param('id', new ZodPipe(UuidParam)) id: string) {
    return this.admin.getUser(id);
  }

  @Patch('users/:id/status')
  status(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Body(new ZodPipe(StatusDto)) dto: z.infer<typeof StatusDto>, @Req() req: FastifyRequest) {
    return this.admin.setStatus(s, id, dto.status, metaOf(req));
  }

  @Patch('users/:id/role')
  role(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Body(new ZodPipe(RoleDto)) dto: z.infer<typeof RoleDto>, @Req() req: FastifyRequest) {
    return this.admin.setRole(s, id, dto.role, metaOf(req));
  }

  @Post('users/:id/revoke-sessions')
  @HttpCode(200)
  revoke(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Req() req: FastifyRequest) {
    return this.admin.revokeSessions(s, id, metaOf(req));
  }

  @Get('audit')
  audit(@Query(new ZodPipe(AuditQuery)) q: z.infer<typeof AuditQuery>) {
    return this.admin.listAudit(q);
  }
}
