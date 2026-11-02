import { z } from 'zod';
import { GridModelSchema } from './model.schema';

/* управляющие символы в названиях недопустимы; HTML не исполняется — клиент выводит текст как текст */
const cleanText = (max: number) =>
  z
    .string()
    .transform((s) => s.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').trim())
    .pipe(z.string().max(max));

export const Title = cleanText(255).pipe(z.string().min(1, 'Название не может быть пустым.'));
export const Description = cleanText(5000);

export const CreateGridDto = z
  .object({ title: Title, description: Description.optional().nullable(), schemaData: GridModelSchema })
  .strict();

export const UpdateGridDto = z
  .object({
    version: z.number().int().min(1),
    title: Title.optional(),
    description: Description.optional().nullable(),
    schemaData: GridModelSchema.optional(),
  })
  .strict()
  .refine((d) => d.title !== undefined || d.description !== undefined || d.schemaData !== undefined, { message: 'Нет изменений.' });

export const ShareDto = z.object({ isPublic: z.boolean() }).strict();

export const ListQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: cleanText(100).optional(),
    sort: z.enum(['updated', 'created', 'title']).default('updated'),
  })
  .strict();

export const UuidParam = z.uuid('Неверный идентификатор.');
export const SlugParam = z.string().regex(/^[A-Za-z0-9_-]{16,32}$/, 'Неверная ссылка.');
