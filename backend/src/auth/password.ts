import argon2 from 'argon2';
import { z } from 'zod';
import { Env } from '../config/env';

/* Требования к паролю — те же, что на клиенте: от 8 символов, строчная, заглавная, цифра, спецсимвол. */
export const PasswordSchema = z
  .string()
  .min(8, 'Пароль: не меньше 8 символов.')
  .max(128, 'Пароль: не больше 128 символов.')
  .refine((p) => /[a-zа-яё]/.test(p), 'Пароль: нужна строчная буква.')
  .refine((p) => /[A-ZА-ЯЁ]/.test(p), 'Пароль: нужна заглавная буква.')
  .refine((p) => /\d/.test(p), 'Пароль: нужна цифра.')
  .refine((p) => /[^\p{L}\p{N}]/u.test(p), 'Пароль: нужен спецсимвол.');

export class PasswordHasher {
  constructor(private readonly e: Pick<Env, 'ARGON2_MEMORY_KIB' | 'ARGON2_TIME_COST' | 'ARGON2_PARALLELISM'>) {}

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, {
      type: argon2.argon2id,
      memoryCost: this.e.ARGON2_MEMORY_KIB,
      timeCost: this.e.ARGON2_TIME_COST,
      parallelism: this.e.ARGON2_PARALLELISM,
    });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, { memoryCost: this.e.ARGON2_MEMORY_KIB, timeCost: this.e.ARGON2_TIME_COST, parallelism: this.e.ARGON2_PARALLELISM });
  }
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');
