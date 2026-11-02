import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { PageFrame } from '../components/Shell';
import { Alert, Button, Card, Field, PasswordField } from '../components/ui';
import { api, ApiError, errText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { emailOk, passwordOk } from '../lib/password';

/* защита от открытого перенаправления: только внутренние пути */
export function safeNext(v: string | null): string {
  if (!v || !v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return '/';
  return v;
}

/* токен из ссылки письма читается один раз и убирается из адресной строки */
function useUrlToken(): string {
  const [params] = useSearchParams();
  const ref = useRef<string>(params.get('token') ?? '');
  useEffect(() => {
    if (params.has('token')) window.history.replaceState(null, '', window.location.pathname);
  }, [params]);
  return ref.current;
}

export function LoginPage() {
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setInfo('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      nav(safeNext(params.get('next')), { replace: true });
    } catch (x) {
      setErr(x instanceof ApiError ? x : new ApiError(0, 'X', errText(x)));
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    try {
      const r = await api<{ message: string }>('POST', '/api/auth/resend-verification', { email: email.trim() });
      setInfo(r.message);
      setErr(null);
    } catch (x) {
      setErr(x instanceof ApiError ? x : null);
    }
  };

  if (user && !busy) return <Navigate to={safeNext(params.get('next'))} replace />;
  return (
    <PageFrame title="Вход" narrow>
      <Card>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {err && (
            <Alert kind="error">
              {err.full}
              {err.code === 'EMAIL_NOT_VERIFIED' && (
                <div className="mt-2">
                  <Button type="button" onClick={resend}>Отправить письмо ещё раз</Button>
                </div>
              )}
            </Alert>
          )}
          {info && <Alert kind="ok">{info}</Alert>}
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} />
          <PasswordField label="Пароль" value={password} onChange={setPassword} autoComplete="current-password" />
          <Button type="submit" variant="primary" busy={busy} disabled={!emailOk(email) || !password} className="w-full">
            Войти
          </Button>
          <div className="flex justify-between text-sm">
            <Link to="/forgot-password" className="text-accent hover:underline">Забыли пароль?</Link>
            <Link to="/register" className="text-accent hover:underline">Регистрация</Link>
          </div>
        </form>
      </Card>
      <p className="mt-4 text-sm text-muted">
        Тренажёр работает и без входа: <Link to="/" className="text-accent hover:underline">открыть тренажёр</Link>. Вход нужен только для сохранения схем.
      </p>
    </PageFrame>
  );
}

export function RegisterPage() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const mismatch = password2.length > 0 && password !== password2;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await api<{ message: string }>('POST', '/api/auth/register', { email: email.trim(), password });
      setDone(r.message);
    } catch (x) {
      setErr(errText(x));
    } finally {
      setBusy(false);
    }
  };
  if (user) return <Navigate to="/" replace />;
  if (done)
    return (
      <PageFrame title="Регистрация" narrow>
        <Alert kind="ok">{done}</Alert>
        <p className="mt-4 text-sm text-muted">Письмо не пришло? Проверьте папку «Спам». Повторить письмо можно на странице входа.</p>
      </PageFrame>
    );
  return (
    <PageFrame title="Регистрация" narrow>
      <Card>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {err && <Alert kind="error">{err}</Alert>}
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} error={email && !emailOk(email) ? 'Неверный email.' : undefined} />
          <PasswordField label="Пароль" value={password} onChange={setPassword} showRules autoComplete="new-password" />
          <PasswordField label="Пароль ещё раз" value={password2} onChange={setPassword2} autoComplete="new-password" />
          {mismatch && <p className="text-xs text-crit">Пароли не совпадают.</p>}
          <Button type="submit" variant="primary" busy={busy} disabled={!emailOk(email) || !passwordOk(password) || password !== password2} className="w-full">
            Зарегистрироваться
          </Button>
          <p className="text-xs text-muted">После регистрации придёт письмо со ссылкой для подтверждения email. Без подтверждения вход невозможен.</p>
        </form>
      </Card>
      <p className="mt-4 text-sm text-muted">
        Уже есть аккаунт? <Link to="/login" className="text-accent hover:underline">Войти</Link>
      </p>
    </PageFrame>
  );
}

export function VerifyEmailPage() {
  const token = useUrlToken();
  const [state, setState] = useState<{ kind: 'info' | 'ok' | 'error'; text: string }>({ kind: 'info', text: 'Проверяем ссылку…' });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setState({ kind: 'error', text: 'В ссылке нет токена. Откройте ссылку из письма полностью.' });
      return;
    }
    api<{ message: string }>('POST', '/api/auth/verify-email', { token })
      .then((r) => setState({ kind: 'ok', text: r.message }))
      .catch((x) => setState({ kind: 'error', text: errText(x) }));
  }, [token]);
  return (
    <PageFrame title="Подтверждение email" narrow>
      <Alert kind={state.kind}>{state.text}</Alert>
      {state.kind === 'ok' && (
        <Link to="/login" className="mt-4 inline-block text-accent hover:underline">
          Перейти ко входу →
        </Link>
      )}
    </PageFrame>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ message: string }>('POST', '/api/auth/forgot-password', { email: email.trim() });
      setMsg({ kind: 'ok', text: r.message });
    } catch (x) {
      setMsg({ kind: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageFrame title="Восстановление пароля" narrow>
      <Card>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <Field label="Email аккаунта" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} />
          <Button type="submit" variant="primary" busy={busy} disabled={!emailOk(email)} className="w-full">
            Отправить ссылку
          </Button>
          <p className="text-xs text-muted">Ссылка действует 1 час и работает один раз.</p>
        </form>
      </Card>
    </PageFrame>
  );
}

export function ResetPasswordPage() {
  const token = useUrlToken();
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(token ? null : { kind: 'error', text: 'В ссылке нет токена. Откройте ссылку из письма полностью.' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ message: string }>('POST', '/api/auth/reset-password', { token, newPassword: password });
      setMsg({ kind: 'ok', text: r.message });
    } catch (x) {
      setMsg({ kind: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageFrame title="Новый пароль" narrow>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {msg?.kind === 'ok' ? (
        <Link to="/login" className="text-accent hover:underline">Перейти ко входу →</Link>
      ) : (
        token && (
          <Card>
            <form onSubmit={submit} className="space-y-4" noValidate>
              <PasswordField label="Новый пароль" value={password} onChange={setPassword} showRules autoComplete="new-password" />
              <PasswordField label="Новый пароль ещё раз" value={password2} onChange={setPassword2} autoComplete="new-password" />
              {password2 && password !== password2 && <p className="text-xs text-crit">Пароли не совпадают.</p>}
              <Button type="submit" variant="primary" busy={busy} disabled={!passwordOk(password) || password !== password2} className="w-full">
                Сохранить пароль
              </Button>
              <p className="text-xs text-muted">После смены пароля все сеансы на других устройствах будут завершены.</p>
            </form>
          </Card>
        )
      )}
    </PageFrame>
  );
}
