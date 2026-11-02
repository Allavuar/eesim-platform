import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PasswordHasher, PasswordSchema } from '../src/auth/password';
import { EmailSchema } from '../src/auth/auth.service';
import { likeContains } from '../src/common/like';
import { loadEnv } from '../src/config/env';
import { Title } from '../src/grids/grids.dto';
import { GridModelSchema } from '../src/grids/model.schema';

const BASE = { APP_ORIGIN: 'https://ees.example.kz', DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x', SMTP_HOST: 'smtp', MAIL_FROM: 'a@b.kz' };

describe('пароль', () => {
  it.each([
    ['Abcdef1!', true],
    ['Пароль1!', true],
    ['abcdefg1!', false],
    ['ABCDEFG1!', false],
    ['Abcdefgh!', false],
    ['Abcdefg1', false],
    ['Ab1!', false],
  ])('%s → %s', (p, ok) => expect(PasswordSchema.safeParse(p).success).toBe(ok));

  it('Argon2id: хеш и проверка', async () => {
    const h = new PasswordHasher({ ARGON2_MEMORY_KIB: 19456, ARGON2_TIME_COST: 2, ARGON2_PARALLELISM: 1 });
    const hash = await h.hash('Abcdef1!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await h.verify(hash, 'Abcdef1!')).toBe(true);
    expect(await h.verify(hash, 'Abcdef1?')).toBe(false);
    expect(await h.verify('мусор', 'Abcdef1!')).toBe(false);
  });
});

describe('email и текст', () => {
  it('нормализация email', () => expect(EmailSchema.parse('  Ivan.Petrov@Mail.KZ ')).toBe('ivan.petrov@mail.kz'));
  it('неверный email', () => expect(EmailSchema.safeParse('ivan@').success).toBe(false));
  it('название: управляющие и bidi-символы удаляются', () => expect(Title.parse(' a‮b\u0000c ')).toBe('abc'));
  it('название: пустое после очистки — ошибка', () => expect(Title.safeParse('​ ').success).toBe(false));
  it('LIKE-шаблон экранирован', () => expect(likeContains('50%_a\\b')).toBe('%50\\%\\_a\\\\b%'));
});

describe('модель тренажёра', () => {
  const simple = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/simple.json'), 'utf8'));
  const ext = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/extended.json'), 'utf8'));
  it('готовые схемы тренажёра проходят проверку', () => {
    expect(GridModelSchema.safeParse(simple).success).toBe(true);
    expect(GridModelSchema.safeParse(ext).success).toBe(true);
  });
  it('доп. поля интерфейса сохраняются', () => {
    const m = { ...simple, stations: simple.stations.map((s: object) => ({ ...s, customName: true })) };
    const r = GridModelSchema.parse(m);
    expect((r.stations[0] as { customName?: boolean }).customName).toBe(true);
  });
  it('повтор id шины и неверный тип станции отклоняются', () => {
    const d = JSON.parse(JSON.stringify(simple));
    d.buses.push({ ...d.buses[0] });
    expect(GridModelSchema.safeParse(d).success).toBe(false);
    const t = JSON.parse(JSON.stringify(simple));
    t.stations[0].type = 'FUSION';
    expect(GridModelSchema.safeParse(t).success).toBe(false);
  });
  it('NaN/Infinity в координатах отклоняются', () => {
    const d = JSON.parse(JSON.stringify(simple));
    d.buses[0].x = Number.POSITIVE_INFINITY;
    expect(GridModelSchema.safeParse(d).success).toBe(false);
  });
});

describe('переменные окружения', () => {
  it('корректный набор', () => {
    const e = loadEnv(BASE);
    expect(e.DB_POOL_MIN).toBe(10);
    expect(e.DB_POOL_MAX).toBe(100);
    expect(e.COOKIE_SECURE).toBe(true);
    expect(e.TRUST_PROXY_CIDRS.length).toBeGreaterThan(0);
  });
  it('production + http + secure cookie — ошибка', () => expect(() => loadEnv({ ...BASE, APP_ORIGIN: 'http://x.kz' })).toThrow(/https/));
  it('ADMIN_EMAIL без пароля — ошибка', () => expect(() => loadEnv({ ...BASE, ADMIN_EMAIL: 'a@b.kz' })).toThrow(/ADMIN/));
  it('min пула больше max — ошибка', () => expect(() => loadEnv({ ...BASE, DB_POOL_MIN: '50', DB_POOL_MAX: '10' })).toThrow(/DB_POOL_MIN/));
});
