import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageFrame } from '../components/Shell';
import { Alert, Badge, Button, Card, PasswordField } from '../components/ui';
import { api, errText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { passwordOk } from '../lib/password';
import { fmtDate } from '../lib/text';

export function AccountPage() {
  const { user, setSession, logoutAll } = useAuth();
  const nav = useNavigate();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  if (!user) return null;

  const change = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('pw');
    setMsg(null);
    try {
      const r = await api<{ message: string; csrfToken: string }>('POST', '/api/auth/change-password', { currentPassword: cur, newPassword: pw });
      setSession(r.csrfToken);
      setCur('');
      setPw('');
      setPw2('');
      setMsg({ kind: 'ok', text: r.message });
    } catch (x) {
      setMsg({ kind: 'error', text: errText(x) });
    } finally {
      setBusy('');
    }
  };
  const all = async () => {
    setBusy('all');
    try {
      await logoutAll();
      nav('/login');
    } catch (x) {
      setMsg({ kind: 'error', text: errText(x) });
      setBusy('');
    }
  };

  return (
    <PageFrame title="Аккаунт">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Профиль">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
            <dt className="text-muted">Email</dt>
            <dd className="break-all">{user.email}</dd>
            <dt className="text-muted">Роль</dt>
            <dd>{user.role === 'ADMIN' ? <Badge tone="accent">администратор</Badge> : <Badge>пользователь</Badge>}</dd>
            <dt className="text-muted">Регистрация</dt>
            <dd>{fmtDate(user.createdAt)}</dd>
            <dt className="text-muted">Последний вход</dt>
            <dd>{fmtDate(user.lastLoginAt)}</dd>
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-2 text-sm text-muted">Если вы входили на чужом устройстве или подозреваете взлом — завершите все сеансы.</p>
            <Button variant="danger" busy={busy === 'all'} onClick={all}>Выйти на всех устройствах</Button>
          </div>
        </Card>
        <Card title="Смена пароля">
          <form onSubmit={change} className="space-y-4" noValidate>
            {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
            <PasswordField label="Текущий пароль" value={cur} onChange={setCur} autoComplete="current-password" />
            <PasswordField label="Новый пароль" value={pw} onChange={setPw} showRules autoComplete="new-password" />
            <PasswordField label="Новый пароль ещё раз" value={pw2} onChange={setPw2} autoComplete="new-password" />
            {pw2 && pw !== pw2 && <p className="text-xs text-crit">Пароли не совпадают.</p>}
            <Button type="submit" variant="primary" busy={busy === 'pw'} disabled={!cur || !passwordOk(pw) || pw !== pw2 || pw === cur}>
              Сменить пароль
            </Button>
            <p className="text-xs text-muted">После смены пароля другие сеансы завершатся, на почту придёт уведомление.</p>
          </form>
        </Card>
      </div>
    </PageFrame>
  );
}
