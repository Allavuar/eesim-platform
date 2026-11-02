import { Injectable, PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { Errors } from './errors';

@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw Errors.validation(r.error.issues.slice(0, 50).map((i) => ({ path: i.path.join('.'), message: i.message })));
    }
    return r.data;
  }
}
