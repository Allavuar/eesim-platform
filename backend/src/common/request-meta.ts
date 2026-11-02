import { FastifyRequest } from 'fastify';

export interface RequestMeta {
  ip: string;
  userAgent: string | null;
}

export function metaOf(req: FastifyRequest): RequestMeta {
  const ua = req.headers['user-agent'];
  return { ip: (req.ip || '0.0.0.0').slice(0, 45), userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null };
}
