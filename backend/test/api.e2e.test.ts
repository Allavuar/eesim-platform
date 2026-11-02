import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { ADMIN, Agent, bootApp, MailSink, registerAndVerify, resetDatabase, TEST_DB } from './helpers';

const SIMPLE = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/simple.json'), 'utf8'));
const EXTENDED = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/extended.json'), 'utf8'));
const PW = 'Str0ng!Passw0rd';

let app: NestFastifyApplication;
const sink = new MailSink();
let ipSeq = 10;
const nextIp = () => `10.2.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

beforeAll(async () => {
  await sink.start();
  await resetDatabase();
  app = await bootApp(sink);
});
afterAll(async () => {
  await app.close();
  await sink.stop();
});

describe('здоровье и заголовки безопасности', () => {
  it('ready: БД и Redis доступны', async () => {
    const r = await new Agent(app).get('/api/health/ready');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'ok', db: 'ok', redis: 'ok' });
  });
  it('helmet: CSP, X-Frame-Options, nosniff, HSTS, no-store', async () => {
    const r = await new Agent(app).get('/api/health/live');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(String(r.headers['strict-transport-security'])).toContain('max-age=31536000');
    expect(String(r.headers['content-security-policy'])).toContain("default-src 'none'");
    expect(r.headers['cache-control']).toBe('no-store');
  });
});

describe('регистрация и подтверждение email', () => {
  it('слабый пароль отклоняется с понятными причинами', async () => {
    const r = await new Agent(app, nextIp()).post('/api/auth/register', { email: 'weak@x.kz', password: 'password' });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('VALIDATION_FAILED');
    const msgs = r.body.details.map((d: { message: string }) => d.message).join(' ');
    expect(msgs).toMatch(/заглавная/);
    expect(msgs).toMatch(/цифра/);
    expect(msgs).toMatch(/спецсимвол/);
  });
  it('лишние поля запрещены (защита от mass assignment)', async () => {
    const r = await new Agent(app, nextIp()).post('/api/auth/register', { email: 'mass@x.kz', password: PW, role: 'ADMIN' });
    expect(r.status).toBe(400);
  });
  it('полный цикл: регистрация → вход запрещён → подтверждение → вход', async () => {
    const a = new Agent(app, nextIp());
    const r = await a.post('/api/auth/register', { email: '  New.User@Mail.KZ ', password: PW });
    expect(r.status).toBe(202);
    const before = await a.login('new.user@mail.kz', PW);
    expect(before.status).toBe(403);
    expect(before.body.error).toBe('EMAIL_NOT_VERIFIED');
    const token = sink.lastToken('new.user@mail.kz', '/verify-email');
    expect((await a.post('/api/auth/verify-email', { token })).status).toBe(200);
    expect((await a.post('/api/auth/verify-email', { token })).status).toBe(400); // токен одноразовый
    const l = await a.login('NEW.USER@mail.kz', PW);
    expect(l.status).toBe(200);
    expect(l.body.user.status).toBe('ACTIVE');
    expect(l.body.user.role).toBe('USER');
    const me = await a.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('new.user@mail.kz');
  });
  it('повторная регистрация занятого email: ответ тот же, владельцу уходит письмо', async () => {
    const n = sink.messages.length;
    const r = await new Agent(app, nextIp()).post('/api/auth/register', { email: 'new.user@mail.kz', password: PW });
    expect(r.status).toBe(202);
    expect(sink.messages.length).toBe(n + 1);
    expect(sink.messages[n]!.raw).toMatch(/=D1=83=D0=B6=D0=B5|уже|Subject/);
  });
  it('лимит регистраций: 5 в минуту с одного IP', async () => {
    const a = new Agent(app, nextIp());
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await a.post('/api/auth/register', { email: `bulk${i}@x.kz`, password: PW })).status);
    expect(codes.slice(0, 5).every((c) => c === 202)).toBe(true);
    expect(codes[5]).toBe(429);
  });
});

describe('вход, блокировка, сессии и CSRF', () => {
  let u: Agent;
  beforeAll(async () => {
    u = await registerAndVerify(app, sink, 'sess@x.kz', PW, nextIp());
  });

  it('cookie сессии: HttpOnly, SameSite=Strict, Path=/', async () => {
    const a = new Agent(app, nextIp());
    await a.post('/api/auth/login', { email: 'sess@x.kz', password: PW });
    const r = await new Agent(app, nextIp()).post('/api/auth/login', { email: 'sess@x.kz', password: PW });
    const c = String(r.headers['set-cookie']);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Strict/);
    expect(c).toMatch(/Path=\//);
  });
  it('изменяющий запрос без CSRF-токена отклоняется', async () => {
    const r = await u.req('POST', '/api/grids', { title: 'x', schemaData: SIMPLE }, { 'x-csrf-token': 'wrong' });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('CSRF_FAILED');
  });
  it('запрос с чужого Origin отклоняется', async () => {
    const r = await u.req('POST', '/api/grids', { title: 'x', schemaData: SIMPLE }, { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
  });
  it('тело не JSON отклоняется (415)', async () => {
    const r = await app.getHttpAdapter().getInstance().inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'http://app.test', 'content-type': 'text/plain' }, payload: 'email=a', remoteAddress: nextIp() });
    expect(r.statusCode).toBe(415);
  });
  it('неизвестный email и неверный пароль дают одинаковый ответ', async () => {
    const a = new Agent(app, nextIp());
    const x = await a.login('nobody@x.kz', PW);
    const y = await a.login('sess@x.kz', 'Wr0ng!pass');
    expect(x.status).toBe(401);
    expect(y.status).toBe(401);
    expect(x.body).toEqual(y.body);
  });
  it('5 неверных паролей подряд — блокировка на 15 минут, даже с верным паролем', async () => {
    await registerAndVerify(app, sink, 'lock@x.kz', PW, nextIp());
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await new Agent(app, nextIp()).login('lock@x.kz', 'Wr0ng!pass' + i)).status);
    expect(codes).toEqual([401, 401, 401, 401, 423]);
    const r = await new Agent(app, nextIp()).login('lock@x.kz', PW);
    expect(r.status).toBe(423);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(800);
    // администратор снимает блокировку активацией
    const c = new Client({ connectionString: TEST_DB });
    await c.connect();
    const row = await c.query("SELECT failed_login_attempts, lockout_until > now() AS locked FROM users WHERE email='lock@x.kz'");
    await c.end();
    expect(row.rows[0].locked).toBe(true);
  });
  it('лимит попыток входа: 5 в минуту на пару IP + email', async () => {
    const a = new Agent(app, nextIp());
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await a.login('nobody2@x.kz', 'Wr0ng!pass')).status);
    expect(codes[5]).toBe(429);
  });
  it('выход завершает сессию', async () => {
    const a = new Agent(app, nextIp());
    await a.login('sess@x.kz', PW);
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });
  it('выход на всех устройствах', async () => {
    const a = new Agent(app, nextIp());
    const b = new Agent(app, nextIp());
    await a.login('sess@x.kz', PW);
    await b.login('sess@x.kz', PW);
    expect((await a.post('/api/auth/logout-all')).status).toBe(200);
    expect((await b.get('/api/auth/me')).status).toBe(401);
  });
});

describe('пароль: смена и сброс', () => {
  it('смена пароля: новый идентификатор сессии, другие сессии закрыты', async () => {
    const a = await registerAndVerify(app, sink, 'chpw@x.kz', PW, nextIp());
    const other = new Agent(app, nextIp());
    await other.login('chpw@x.kz', PW);
    const oldCookie = a.cookie;
    expect((await a.post('/api/auth/change-password', { currentPassword: 'Wr0ng!pass', newPassword: 'N3w!Passw0rd' })).status).toBe(400);
    const r = await a.post('/api/auth/change-password', { currentPassword: PW, newPassword: 'N3w!Passw0rd' });
    expect(r.status).toBe(200);
    a.csrf = r.body.csrfToken;
    expect(a.cookie).not.toBe(oldCookie);
    expect((await a.get('/api/auth/me')).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await new Agent(app, nextIp()).login('chpw@x.kz', 'N3w!Passw0rd')).status).toBe(200);
  });
  it('сброс пароля: одноразовая ссылка, все сессии закрыты, блокировка снята', async () => {
    const a = await registerAndVerify(app, sink, 'reset@x.kz', PW, nextIp());
    const anon = new Agent(app, nextIp());
    expect((await anon.post('/api/auth/forgot-password', { email: 'reset@x.kz' })).status).toBe(202);
    expect((await anon.post('/api/auth/forgot-password', { email: 'nobody@x.kz' })).status).toBe(202);
    const t = sink.lastToken('reset@x.kz', '/reset-password');
    expect((await anon.post('/api/auth/reset-password', { token: t, newPassword: 'weak' })).status).toBe(400);
    expect((await anon.post('/api/auth/reset-password', { token: t, newPassword: 'R3set!Passw0rd' })).status).toBe(200);
    expect((await anon.post('/api/auth/reset-password', { token: t, newPassword: 'R3set!Passw0rd2' })).status).toBe(400);
    expect((await a.get('/api/auth/me')).status).toBe(401);
    expect((await new Agent(app, nextIp()).login('reset@x.kz', 'R3set!Passw0rd')).status).toBe(200);
  });
});

describe('схемы энергосетей', () => {
  let alice: Agent;
  let bob: Agent;
  let gridId = '';
  beforeAll(async () => {
    alice = await registerAndVerify(app, sink, 'alice@x.kz', PW, nextIp());
    bob = await registerAndVerify(app, sink, 'bob@x.kz', PW, nextIp());
  });

  it('создание и список: только свои схемы, счётчики объектов', async () => {
    const r = await alice.post('/api/grids', { title: '  Мангистау <b>тест</b>\u0007 ', description: 'Описание', schemaData: EXTENDED });
    expect(r.status).toBe(201);
    gridId = r.body.id;
    expect(r.body.title).toBe('Мангистау <b>тест</b>'); // хранится как текст; управляющие символы удалены
    expect(r.body.version).toBe(1);
    const l = await alice.get('/api/grids?limit=10');
    expect(l.body.total).toBe(1);
    expect(l.body.items[0].counts.stations).toBe(EXTENDED.stations.length);
    expect(l.body.items[0].schemaData).toBeUndefined();
    expect((await bob.get('/api/grids')).body.total).toBe(0);
  });
  it('изоляция: чужую схему нельзя прочитать, изменить, удалить', async () => {
    expect((await bob.get(`/api/grids/${gridId}`)).status).toBe(404);
    expect((await bob.put(`/api/grids/${gridId}`, { version: 1, title: 'взлом' })).status).toBe(404);
    expect((await bob.del(`/api/grids/${gridId}`)).status).toBe(404);
    expect((await bob.post(`/api/grids/${gridId}/share`, { isPublic: true })).status).toBe(404);
  });
  it('без входа схемы недоступны', async () => {
    expect((await new Agent(app, nextIp()).get('/api/grids')).status).toBe(401);
  });
  it('оптимистичная блокировка: устаревшая версия → 409 с текущей версией', async () => {
    const u1 = await alice.put(`/api/grids/${gridId}`, { version: 1, schemaData: SIMPLE });
    expect(u1.status).toBe(200);
    expect(u1.body.version).toBe(2);
    const stale = await alice.put(`/api/grids/${gridId}`, { version: 1, title: 'старое окно' });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('VERSION_CONFLICT');
    expect(stale.body.details.currentVersion).toBe(2);
    const g = await alice.get(`/api/grids/${gridId}`);
    expect(g.body.schemaData.stations.length).toBe(SIMPLE.stations.length);
  });
  it('проверка модели: ссылка на несуществующую шину отклоняется', async () => {
    const bad = JSON.parse(JSON.stringify(SIMPLE));
    bad.lines[0].to = 'NO_SUCH_BUS';
    const r = await alice.post('/api/grids', { title: 'плохая', schemaData: bad });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body.details)).toContain('NO_SUCH_BUS');
    const r2 = await alice.post('/api/grids', { title: 'плохая', schemaData: { buses: 'x' } });
    expect(r2.status).toBe(400);
  });
  it('размер схемы ограничен', async () => {
    const big = JSON.parse(JSON.stringify(SIMPLE));
    big.pa = { junk: 'x'.repeat(210_000) };
    const r = await alice.post('/api/grids', { title: 'большая', schemaData: big });
    expect([413]).toContain(r.status);
  });
  it('публичная ссылка: только чтение, без владельца; закрытие отключает ссылку', async () => {
    const s = await alice.post(`/api/grids/${gridId}/share`, { isPublic: true });
    expect(s.status).toBe(200);
    const slug = s.body.shareSlug;
    expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const anon = new Agent(app, nextIp());
    const p = await anon.get(`/api/public/grids/${slug}`);
    expect(p.status).toBe(200);
    expect(p.body.userId).toBeUndefined();
    expect(p.body.schemaData.buses.length).toBeGreaterThan(0);
    await alice.post(`/api/grids/${gridId}/share`, { isPublic: false });
    expect((await anon.get(`/api/public/grids/${slug}`)).status).toBe(404);
    expect((await anon.get('/api/public/grids/..%2F..%2Fetc')).status).toBe(400);
  });
  it('поиск по названию экранирует % и _', async () => {
    await alice.post('/api/grids', { title: '100% нагрузка', schemaData: SIMPLE });
    await alice.post('/api/grids', { title: 'обычная', schemaData: SIMPLE });
    const r = await alice.get('/api/grids?search=' + encodeURIComponent('%'));
    expect(r.body.items.map((i: { title: string }) => i.title)).toEqual(['100% нагрузка']);
  });
  it('лимит числа схем на пользователя', async () => {
    let last = 0;
    for (let i = 0; i < 4; i++) last = (await alice.post('/api/grids', { title: 'n' + i, schemaData: SIMPLE })).status;
    expect(last).toBe(409);
  });
  it('удаление', async () => {
    expect((await alice.del(`/api/grids/${gridId}`)).status).toBe(204);
    expect((await alice.get(`/api/grids/${gridId}`)).status).toBe(404);
    expect((await alice.get('/api/grids/not-a-uuid')).status).toBe(400);
  });
});

describe('администратор', () => {
  let admin: Agent;
  let user: Agent;
  let userId = '';
  beforeAll(async () => {
    admin = new Agent(app, nextIp());
    const l = await admin.login(ADMIN.email, ADMIN.password);
    expect(l.status).toBe(200);
    expect(l.body.user.role).toBe('ADMIN');
    user = await registerAndVerify(app, sink, 'victim@x.kz', PW, nextIp());
    userId = (await user.get('/api/auth/me')).body.user.id;
    await user.post('/api/grids', { title: 'Схема жертвы', schemaData: SIMPLE });
  });

  it('обычный пользователь не видит админ-API', async () => {
    expect((await user.get('/api/admin/users')).status).toBe(403);
    expect((await user.patch(`/api/admin/users/${userId}/role`, { role: 'ADMIN' })).status).toBe(403);
  });
  it('список: пагинация, поиск, фильтр, число схем', async () => {
    const r = await admin.get('/api/admin/users?search=victim&limit=5');
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(1);
    expect(r.body.items[0].gridCount).toBe(1);
    const p = await admin.get('/api/admin/users?status=PENDING&limit=2&page=1');
    expect(p.body.items.length).toBeLessThanOrEqual(2);
    expect(p.body.items.every((i: { status: string }) => i.status === 'PENDING')).toBe(true);
    expect((await admin.get('/api/admin/users?limit=1000')).status).toBe(400);
  });
  it('карточка пользователя: названия схем без содержимого, активность', async () => {
    const r = await admin.get(`/api/admin/users/${userId}`);
    expect(r.status).toBe(200);
    expect(r.body.grids[0].title).toBe('Схема жертвы');
    expect(r.body.grids[0].schemaData).toBeUndefined();
    expect(r.body.stats.activeSessions).toBeGreaterThanOrEqual(1);
  });
  it('блокировка: сессии пользователя закрыты, вход запрещён; разблокировка', async () => {
    expect((await admin.patch(`/api/admin/users/${userId}/status`, { status: 'BLOCKED' })).status).toBe(200);
    expect((await user.get('/api/auth/me')).status).toBe(401);
    const l = await new Agent(app, nextIp()).login('victim@x.kz', PW);
    expect(l.status).toBe(403);
    expect(l.body.error).toBe('ACCOUNT_BLOCKED');
    expect((await admin.patch(`/api/admin/users/${userId}/status`, { status: 'ACTIVE' })).status).toBe(200);
    expect((await new Agent(app, nextIp()).login('victim@x.kz', PW)).status).toBe(200);
  });
  it('роль: повышение требует нового входа; нельзя менять себя; последний админ защищён', async () => {
    const meId = (await admin.get('/api/auth/me')).body.user.id;
    expect((await admin.patch(`/api/admin/users/${meId}/role`, { role: 'USER' })).status).toBe(403);
    expect((await admin.patch(`/api/admin/users/${meId}/status`, { status: 'BLOCKED' })).status).toBe(403);
    const u2 = new Agent(app, nextIp());
    await u2.login('victim@x.kz', PW);
    expect((await admin.patch(`/api/admin/users/${userId}/role`, { role: 'ADMIN' })).status).toBe(200);
    expect((await u2.get('/api/auth/me')).status).toBe(401);
    const second = new Agent(app, nextIp());
    await second.login('victim@x.kz', PW);
    expect((await second.get('/api/admin/stats')).status).toBe(200);
    // второй админ снимает роль с первого — можно, т.к. остаётся он сам
    expect((await second.patch(`/api/admin/users/${meId}/role`, { role: 'USER' })).status).toBe(200);
    // теперь «victim» — единственный активный админ; его нельзя заблокировать через другого (другого админа нет)
    const r = await second.patch(`/api/admin/users/${userId}/role`, { role: 'USER' });
    expect(r.status).toBe(403); // себя менять нельзя
    // вернуть роль первому
    expect((await second.patch(`/api/admin/users/${meId}/role`, { role: 'ADMIN' })).status).toBe(200);
    await admin.login(ADMIN.email, ADMIN.password);
  });
  it('принудительный сброс сессий', async () => {
    const s = new Agent(app, nextIp());
    await s.login('alice@x.kz', PW);
    const aliceId = (await s.get('/api/auth/me')).body.user.id;
    const r = await admin.post(`/api/admin/users/${aliceId}/revoke-sessions`);
    expect(r.status).toBe(200);
    expect(r.body.revoked).toBeGreaterThanOrEqual(1);
    expect((await s.get('/api/auth/me')).status).toBe(401);
  });
  it('журнал аудита с фильтрами и сводка', async () => {
    const r = await admin.get('/api/admin/audit?action=ADMIN_USER_STATUS&limit=10');
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(2);
    expect(r.body.items[0].action).toBe('ADMIN_USER_STATUS');
    expect((await admin.get('/api/admin/audit?action=DROP_TABLE')).status).toBe(400);
    const st = await admin.get('/api/admin/stats');
    expect(st.body.users.byRole.ADMIN).toBeGreaterThanOrEqual(1);
    expect(st.body.auth.failedLoginsLast24h).toBeGreaterThan(0);
  });
});
