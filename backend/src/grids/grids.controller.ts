import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Auth, CurrentSession } from '../auth/auth.guard';
import { LoadedSession } from '../auth/session.service';
import { RateLimitService } from '../common/rate-limit.service';
import { metaOf } from '../common/request-meta';
import { ZodPipe } from '../common/zod.pipe';
import { CreateGridDto, ListQuery, ShareDto, SlugParam, UpdateGridDto, UuidParam } from './grids.dto';
import { GridsService } from './grids.service';

@Controller('grids')
@Auth()
export class GridsController {
  constructor(private readonly grids: GridsService) {}

  @Get()
  list(@CurrentSession() s: LoadedSession, @Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>) {
    return this.grids.list(s.uid, q);
  }

  @Post()
  create(@CurrentSession() s: LoadedSession, @Body(new ZodPipe(CreateGridDto)) dto: z.infer<typeof CreateGridDto>, @Req() req: FastifyRequest) {
    return this.grids.create(s.uid, dto, metaOf(req));
  }

  @Get(':id')
  get(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string) {
    return this.grids.get(s.uid, id);
  }

  @Put(':id')
  update(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Body(new ZodPipe(UpdateGridDto)) dto: z.infer<typeof UpdateGridDto>) {
    return this.grids.update(s.uid, id, dto);
  }

  @Post(':id/share')
  @HttpCode(200)
  share(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Body(new ZodPipe(ShareDto)) dto: z.infer<typeof ShareDto>, @Req() req: FastifyRequest) {
    return this.grids.share(s.uid, id, dto.isPublic, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentSession() s: LoadedSession, @Param('id', new ZodPipe(UuidParam)) id: string, @Req() req: FastifyRequest) {
    await this.grids.remove(s.uid, id, metaOf(req));
  }
}

@Controller('public/grids')
export class PublicGridsController {
  constructor(
    private readonly grids: GridsService,
    private readonly limits: RateLimitService,
  ) {}

  @Get(':slug')
  async get(@Param('slug', new ZodPipe(SlugParam)) slug: string, @Req() req: FastifyRequest) {
    await this.limits.enforce({ key: `pub:ip:${metaOf(req).ip}`, max: 60, windowSec: 60 });
    return this.grids.getPublic(slug);
  }
}
