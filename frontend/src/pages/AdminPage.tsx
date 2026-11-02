import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageFrame } from '../components/Shell';
import { Alert, Badge, Button, Confirm, Field, Modal, Pager, Spinner } from '../components/ui';
import { api, errText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/text';
import { AdminUser, AuditItem, Page, Role, Status } from '../lib/types';

const ACTIONS: Record<string, string> = {
  AUTH_REGISTER: 'Регистрация',
  AUTH_VERIFY_EMAIL: 'Подтверждение email',
  AUTH_LOGIN_SUCCESS: 'Вход',
  AUTH_LOGIN_FAILED: 'Неудачный вход',
  AUTH_LOCKOUT: 'Блокировка после попыток',
  AUTH_LOGOUT: 'Выход',
  AUTH_LOGOUT_ALL: 'Выход на всех устройствах',
  AUTH_PASSWORD_CHANGE: 'Смена пароля',
  AUTH_PASSWORD_RESET_REQUEST: 'Запрос сброса пароля',
  AUTH_PASSWORD_RESET: 'Сброс пароля',
  GRID_CREATE: 'Создание схемы',
  GRID_DELETE: 'Удаление схемы',
  GRID_SHARE: 'Открыта ссылка на схему',
  GRID_UNSHARE: 'Закрыта ссылка на схему',
  ADMIN_USER_STATUS: 'Смена статуса',
  ADMIN_USER_ROLE: 'Смена роли',
  ADMIN_REVOKE_SESSIONS: 'Сброс сессий',
  ADMIN_BOOTSTRAP: 'Создание администратора',
};
const STATUS_LABEL: Record<Status, string> = { ACTIVE: 'активен', BLOCKED: 'заблокирован', PENDING: 'ждёт подтверждения' };
const statusTone = (s: Status) => (s === 'ACTIVE' ? 'ok' : s === 'BLOCKED' ? 'crit' : 'warn');
const sel = 'rounded-md border border-line bg-bg px-3 py-2.5 text-[15px]';

interface Stats {
  users: { byStatus: Partial<Record<Status, number>>; byRole: Partial<Record<Role, number>>; registeredLast7d: number };
  grids: { total: number; public: number };
  auth: { loginsLast24h: number; failedLoginsLast24h: number };
}

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'audit' ? 'audit' : 'users';
  const [auditUser, setAuditUser] = useState<{ id: string; email: string } | null>(null);
  return (
    <PageFrame title="Администрирование">
      <StatsRow />
      <div role="tablist" className="mb-4 flex gap-1 border-b border-line">
        {(['users', 'audit'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParams({ tab: t })} className={`-mb-px border-b-2 px-4 py-2 text-[15px] ${tab === t ? 'border-accent text-white' : 'border-transparent text-muted hover:text-fg'}`}>
            {t === 'users' ? 'Пользователи' : 'Журнал аудита'}
          </button>
        ))}
      </div>
      {tab === 'users' ? (
        <UsersTab
          onAudit={(u) => {
            setAuditUser(u);
            setParams({ tab: 'audit' });
          }}
        />
      ) : (
        <AuditTab user={auditUser} clearUser={() => setAuditUser(null)} />
      )}
    </PageFrame>
  );
}

function StatsRow() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    api<Stats>('GET', '/api/admin/stats').then(setS, () => setS(null));
  }, []);
  if (!s) return null;
  const items: [string, number | string][] = [
    ['Пользователей', (s.users.byStatus.ACTIVE ?? 0) + (s.users.byStatus.PENDING ?? 0) + (s.users.byStatus.BLOCKED ?? 0)],
    ['Ждут подтверждения', s.users.byStatus.PENDING ?? 0],
    ['Заблокировано', s.users.byStatus.BLOCKED ?? 0],
    ['Новых за 7 дней', s.users.registeredLast7d],
    ['Схем / по ссылке', `${s.grids.total} / ${s.grids.public}`],
    ['Входов / неудачных за сутки', `${s.auth.loginsLast24h} / ${s.auth.failedLoginsLast24h}`],
  ];
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-panel px-3 py-2.5">
          <div className="text-xs text-muted">{k}</div>
          <div className="font-mono text-xl text-white">{v}</div>
        </div>
      ))}
    </div>
  );
}

function UsersTab({ onAudit }: { onAudit: (u: { id: string; email: string }) => void }) {
  const [data, setData] = useState<Page<AdminUser> | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('created_desc');
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const load = useCallback(async () => {
    setErr('');
    try {
      const p = new URLSearchParams({ page: String(page), limit: '25', sort });
      if (q) p.set('search', q);
      if (role) p.set('role', role);
      if (status) p.set('status', status);
      setData(await api<Page<AdminUser>>('GET', '/api/admin/users?' + p.toString()));
    } catch (x) {
      setErr(errText(x));
    }
  }, [page, q, role, status, sort]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <Field label="Поиск по email" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} />
        </div>
        <label>
          <span className="mb-1 block text-sm text-muted">Роль</span>
          <select className={sel} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
            <option value="">все</option>
            <option value="ADMIN">администраторы</option>
            <option value="USER">пользователи</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-sm text-muted">Статус</span>
          <select className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">все</option>
            <option value="ACTIVE">активные</option>
            <option value="PENDING">ждут подтверждения</option>
            <option value="BLOCKED">заблокированные</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-sm text-muted">Порядок</span>
          <select className={sel} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="created_desc">новые сначала</option>
            <option value="created_asc">старые сначала</option>
            <option value="email">по email</option>
            <option value="last_login">по последнему входу</option>
          </select>
        </label>
      </div>
      {err && <Alert kind="error">{err}</Alert>}
      {!data && !err && <Spinner />}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[720px] text-left text-[14.5px]">
            <thead className="bg-panel2 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2.5">Email</th>
                <th className="px-3 py-2.5">Роль</th>
                <th className="px-3 py-2.5">Статус</th>
                <th className="px-3 py-2.5">Схем</th>
                <th className="px-3 py-2.5">Последний вход</th>
                <th className="px-3 py-2.5">Регистрация</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id} onClick={() => setOpen(u.id)} className="cursor-pointer border-t border-line bg-panel hover:bg-panel2">
                  <td className="max-w-[280px] truncate px-3 py-2.5">
                    <button className="text-left text-accent hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(u.id); }}>{u.email}</button>
                  </td>
                  <td className="px-3 py-2.5">{u.role === 'ADMIN' ? <Badge tone="accent">админ</Badge> : 'пользователь'}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={statusTone(u.status)}>{STATUS_LABEL[u.status]}</Badge> {u.lockedUntil && <Badge tone="warn">вход заблокирован</Badge>}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{u.gridCount}</td>
                  <td className="px-3 py-2.5 text-muted">{fmtDate(u.lastLoginAt)}</td>
                  <td className="px-3 py-2.5 text-muted">{fmtDate(u.createdAt)}</td>
                </tr>
              ))}
              {!data.items.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted">Никого не найдено.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
      {open && <UserCard id={open} onClose={() => setOpen(null)} onChanged={load} onAudit={onAudit} />}
    </>
  );
}

interface UserDetails {
  user: AdminUser & { failedLoginAttempts: number };
  grids: { id: string; title: string; isPublic: boolean; updatedAt: string }[];
  stats: { gridCount: number; logins30d: number; activeSessions: number };
  recentActivity: { id: string; action: string; ip: string | null; timestamp: string }[];
}

function UserCard({ id, onClose, onChanged, onAudit }: { id: string; onClose: () => void; onChanged: () => void; onAudit: (u: { id: string; email: string }) => void }) {
  const { user: me } = useAuth();
  const [d, setD] = useState<UserDetails | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [ask, setAsk] = useState<null | { title: string; text: string; label: string; danger?: boolean; run: () => Promise<void> }>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setD(await api<UserDetails>('GET', `/api/admin/users/${id}`));
    } catch (x) {
      setErr(errText(x));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async () => {
    if (!ask) return;
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      await ask.run();
      setAsk(null);
      await load();
      onChanged();
    } catch (x) {
      setErr(errText(x));
      setAsk(null);
    } finally {
      setBusy(false);
    }
  };

  const self = d?.user.id === me?.id;
  const u = d?.user;
  return (
    <Modal open wide title={u ? u.email : 'Пользователь'} onClose={onClose}>
      {err && <div className="mb-3"><Alert kind="error">{err}</Alert></div>}
      {info && <div className="mb-3"><Alert kind="ok">{info}</Alert></div>}
      {!d && !err && <Spinner />}
      {d && u && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Badge tone={statusTone(u.status)}>{STATUS_LABEL[u.status]}</Badge>
            {u.role === 'ADMIN' && <Badge tone="accent">администратор</Badge>}
            {!u.emailVerified && <Badge tone="warn">email не подтверждён</Badge>}
            {u.lockedUntil && <Badge tone="warn">вход заблокирован до {fmtDate(u.lockedUntil)}</Badge>}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              ['Схем', d.stats.gridCount],
              ['Входов за 30 дней', d.stats.logins30d],
              ['Активных сеансов', d.stats.activeSessions],
              ['Неудачных попыток', u.failedLoginAttempts],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-lg border border-line bg-bg px-3 py-2">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="font-mono text-lg text-white">{v}</dd>
              </div>
            ))}
          </dl>
          {self ? (
            <Alert kind="info">Это ваш аккаунт: свою роль и статус изменить нельзя.</Alert>
          ) : (
            <div className="flex flex-wrap gap-2">
              {u.status !== 'BLOCKED' ? (
                <Button variant="danger" onClick={() => setAsk({ title: 'Заблокировать пользователя?', text: `${u.email} не сможет войти, все его сеансы будут завершены. Схемы сохранятся.`, label: 'Заблокировать', danger: true, run: () => api('PATCH', `/api/admin/users/${u.id}/status`, { status: 'BLOCKED' }).then(() => setInfo('Пользователь заблокирован.')) })}>
                  Заблокировать
                </Button>
              ) : (
                <Button onClick={() => setAsk({ title: 'Разблокировать?', text: `${u.email} снова сможет войти.`, label: 'Разблокировать', run: () => api('PATCH', `/api/admin/users/${u.id}/status`, { status: 'ACTIVE' }).then(() => setInfo('Пользователь разблокирован.')) })}>
                  Разблокировать
                </Button>
              )}
              {u.status === 'PENDING' && (
                <Button onClick={() => setAsk({ title: 'Активировать без подтверждения email?', text: 'Пользователь сможет войти, не открывая ссылку из письма. Делайте это, только если уверены, что email принадлежит ему.', label: 'Активировать', run: () => api('PATCH', `/api/admin/users/${u.id}/status`, { status: 'ACTIVE' }).then(() => setInfo('Аккаунт активирован.')) })}>
                  Активировать вручную
                </Button>
              )}
              {u.role === 'USER' ? (
                <Button disabled={u.status !== 'ACTIVE'} onClick={() => setAsk({ title: 'Сделать администратором?', text: `${u.email} получит полный доступ к пользователям и журналу. Ему нужно будет войти заново.`, label: 'Сделать администратором', run: () => api('PATCH', `/api/admin/users/${u.id}/role`, { role: 'ADMIN' }).then(() => setInfo('Роль изменена.')) })}>
                  Сделать администратором
                </Button>
              ) : (
                <Button onClick={() => setAsk({ title: 'Снять роль администратора?', text: `${u.email} станет обычным пользователем. Ему нужно будет войти заново.`, label: 'Снять роль', danger: true, run: () => api('PATCH', `/api/admin/users/${u.id}/role`, { role: 'USER' }).then(() => setInfo('Роль изменена.')) })}>
                  Снять роль администратора
                </Button>
              )}
              <Button onClick={() => setAsk({ title: 'Завершить все сеансы?', text: `${u.email} будет выведен из системы на всех устройствах.`, label: 'Завершить сеансы', danger: true, run: () => api<{ revoked: number }>('POST', `/api/admin/users/${u.id}/revoke-sessions`, {}).then((r) => setInfo(`Завершено сеансов: ${r.revoked}.`)) })}>
                Сбросить сеансы
              </Button>
            </div>
          )}
          <div>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Схемы (только названия)</h3>
            {d.grids.length ? (
              <ul className="max-h-48 divide-y divide-line overflow-auto rounded-lg border border-line text-sm">
                {d.grids.map((g) => (
                  <li key={g.id} className="flex justify-between gap-3 px-3 py-2">
                    <span className="truncate">{g.title} {g.isPublic && <Badge tone="accent">по ссылке</Badge>}</span>
                    <span className="shrink-0 text-muted">{fmtDate(g.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Схем нет.</p>
            )}
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Последние действия</h3>
              <Button variant="ghost" onClick={() => { onClose(); onAudit({ id: u.id, email: u.email }); }}>Весь журнал →</Button>
            </div>
            <ul className="max-h-56 divide-y divide-line overflow-auto rounded-lg border border-line text-sm">
              {d.recentActivity.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 px-3 py-2">
                  <span>{ACTIONS[a.action] ?? a.action}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{a.ip ?? ''} · {fmtDate(a.timestamp)}</span>
                </li>
              ))}
              {!d.recentActivity.length && <li className="px-3 py-2 text-muted">Нет записей.</li>}
            </ul>
          </div>
        </div>
      )}
      <Confirm open={!!ask} title={ask?.title ?? ''} text={ask?.text ?? ''} confirmLabel={ask?.label ?? 'OK'} danger={ask?.danger} busy={busy} onConfirm={run} onClose={() => setAsk(null)} />
    </Modal>
  );
}

function AuditTab({ user, clearUser }: { user: { id: string; email: string } | null; clearUser: () => void }) {
  const [data, setData] = useState<Page<AuditItem> | null>(null);
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      const p = new URLSearchParams({ page: String(page), limit: '50' });
      if (user) p.set('userId', user.id);
      if (action) p.set('action', action);
      if (from) p.set('from', new Date(from + 'T00:00:00').toISOString());
      if (to) p.set('to', new Date(to + 'T23:59:59.999').toISOString());
      setData(await api<Page<AuditItem>>('GET', '/api/admin/audit?' + p.toString()));
    } catch (x) {
      setErr(errText(x));
    }
  }, [page, user, action, from, to]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label>
          <span className="mb-1 block text-sm text-muted">Действие</span>
          <select className={sel} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            <option value="">все</option>
            {Object.entries(ACTIONS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-sm text-muted">С даты</span>
          <input type="date" className={sel} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </label>
        <label>
          <span className="mb-1 block text-sm text-muted">По дату</span>
          <input type="date" className={sel} value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </label>
        {user && (
          <div className="flex items-center gap-2 pb-1.5 text-sm">
            <Badge tone="accent">{user.email}</Badge>
            <Button variant="ghost" onClick={() => { clearUser(); setPage(1); }}>✕ все пользователи</Button>
          </div>
        )}
      </div>
      {err && <Alert kind="error">{err}</Alert>}
      {!data && !err && <Spinner />}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[760px] text-left text-[14px]">
            <thead className="bg-panel2 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2.5">Время</th>
                <th className="px-3 py-2.5">Действие</th>
                <th className="px-3 py-2.5">Пользователь</th>
                <th className="px-3 py-2.5">IP</th>
                <th className="px-3 py-2.5">Подробности</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id} className="border-t border-line bg-panel align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted">{fmtDate(a.timestamp)}</td>
                  <td className="px-3 py-2">
                    <span className={a.action === 'AUTH_LOGIN_FAILED' || a.action === 'AUTH_LOCKOUT' ? 'text-warn' : ''}>{ACTIONS[a.action] ?? a.action}</span>
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2">{a.email ?? <span className="text-muted">—</span>}</td>
                  <td className="px-3 py-2 font-mono text-xs">{a.ip ?? '—'}</td>
                  <td className="max-w-[320px] px-3 py-2 font-mono text-xs break-all text-muted" title={a.userAgent ?? ''}>{a.details ? JSON.stringify(a.details) : ''}</td>
                </tr>
              ))}
              {!data.items.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted">Записей нет.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
    </>
  );
}
