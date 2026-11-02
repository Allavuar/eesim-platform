import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, setCsrf, setUnauthorizedHandler } from './api';
import { User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<string>;
  setSession: (csrf: string) => void;
}

const Ctx = createContext<AuthState | null>(null);
const SIM_WORK_KEY = 'eesim.platform.work';

/* при выходе рабочая копия схемы удаляется из вкладки: на общем компьютере её не увидит следующий человек */
function clearLocalWork(): void {
  try {
    sessionStorage.removeItem(SIM_WORK_KEY);
  } catch {
    /* хранилище недоступно — удалять нечего */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User; csrfToken: string }>('GET', '/api/auth/me', undefined, { silent401: true });
      setCsrf(r.csrfToken);
      setUser(r.user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setCsrf('');
        setUser(null);
      } else throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCsrf('');
      setUser(null);
    });
    refresh().catch(() => setLoading(false));
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ user: User; csrfToken: string }>('POST', '/api/auth/login', { email, password }, { silent401: true });
    setCsrf(r.csrfToken);
    setUser(r.user);
    return r.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('POST', '/api/auth/logout', {}, { silent401: true });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
    } finally {
      clearLocalWork();
      setCsrf('');
      setUser(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    const r = await api<{ message: string }>('POST', '/api/auth/logout-all', {});
    clearLocalWork();
    setCsrf('');
    setUser(null);
    return r.message;
  }, []);

  const setSession = useCallback((csrf: string) => setCsrf(csrf), []);

  const v = useMemo(() => ({ user, loading, refresh, login, logout, logoutAll, setSession }), [user, loading, refresh, login, logout, logoutAll, setSession]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth вне AuthProvider');
  return c;
}
