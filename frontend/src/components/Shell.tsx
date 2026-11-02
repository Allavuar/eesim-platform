import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../lib/auth';

/* Перед уходом со страницы тренажёра — дождаться сохранения открытой схемы (не дольше 1,5 с) */
export function flushSimulator(): Promise<void> {
  const f = document.querySelector<HTMLIFrameElement>('iframe#sim');
  if (!f || !f.contentWindow) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('message', onMsg);
      clearTimeout(t);
      resolve();
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin === location.origin && ev.source === f.contentWindow && ev.data?.type === 'eesim:flushed') done();
    };
    const t = setTimeout(done, 1500);
    window.addEventListener('message', onMsg);
    f.contentWindow?.postMessage({ type: 'eesim:flush' }, location.origin);
  });
}

function Item({ to, children, onNav }: { to: string; children: React.ReactNode; onNav: (to: string) => void }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={(e) => {
        e.preventDefault();
        onNav(to);
      }}
      className={({ isActive }) => `rounded-md px-2.5 py-1.5 text-[14.5px] whitespace-nowrap ${isActive ? 'bg-panel2 text-white' : 'text-muted hover:text-fg'}`}
    >
      {children}
    </NavLink>
  );
}

export function Shell() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  useEffect(() => setMenu(false), [loc.pathname]);

  const go = async (to: string) => {
    if (loc.pathname === '/' || loc.pathname.startsWith('/s/')) await flushSimulator();
    nav(to);
  };
  const doLogout = async () => {
    await flushSimulator();
    await logout();
    nav('/');
  };

  const sim = loc.pathname === '/' || loc.pathname.startsWith('/s/');
  return (
    <div className={sim ? 'flex h-dvh flex-col overflow-hidden' : 'min-h-dvh'}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-[#0d151b] px-3">
        <Link to="/" className="mr-1 flex items-center gap-2 font-semibold text-white" onClick={(e) => { e.preventDefault(); go('/'); }}>
          <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden>
            <rect width="32" height="32" rx="7" fill="#162530" />
            <path d="M18 3 8 18h7l-2 11 11-16h-7z" fill="#4cc3e6" />
          </svg>
          <span className="hidden sm:inline">Диспетчер ЕЭС</span>
        </Link>
        <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
          <Item to="/" onNav={go}>Тренажёр</Item>
          {user && <Item to="/grids" onNav={go}>Мои схемы</Item>}
          {user?.role === 'ADMIN' && <Item to="/admin" onNav={go}>Администрирование</Item>}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {!user && (
            <>
              <Link to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} className="rounded-md px-2.5 py-1.5 text-[14.5px] text-fg hover:bg-panel2">
                Войти
              </Link>
              <Link to="/register" className="rounded-md border border-sky-600 bg-sky-800 px-2.5 py-1 text-[14.5px] text-white hover:bg-sky-700">
                Регистрация
              </Link>
            </>
          )}
          {user && (
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu((m) => !m)} className="flex max-w-[46vw] items-center gap-1 truncate rounded-md px-2 py-1.5 text-[14px] text-muted hover:bg-panel2 hover:text-fg" aria-haspopup="menu" aria-expanded={menu}>
                <span className="truncate">{user.email}</span> ▾
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 z-50 mt-1 w-56 rounded-lg border border-line bg-panel p-1 shadow-2xl">
                  <button role="menuitem" className="block w-full rounded px-3 py-2 text-left text-[14.5px] hover:bg-panel2" onClick={() => go('/account')}>
                    Аккаунт и пароль
                  </button>
                  <button role="menuitem" className="block w-full rounded px-3 py-2 text-left text-[14.5px] hover:bg-panel2" onClick={() => go('/grids')}>
                    Мои схемы
                  </button>
                  <button role="menuitem" className="block w-full rounded px-3 py-2 text-left text-[14.5px] text-[#ffb4ad] hover:bg-panel2" onClick={doLogout}>
                    Выйти
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      <main className={sim ? 'min-h-0 flex-1' : ''}>
        <Outlet />
      </main>
    </div>
  );
}

export function PageFrame({ title, children, narrow }: { title: string; children: React.ReactNode; narrow?: boolean }) {
  useEffect(() => {
    document.title = title + ' — Диспетчер ЕЭС';
  }, [title]);
  return (
    <div className={`mx-auto px-4 py-6 sm:py-10 ${narrow ? 'max-w-md' : 'max-w-6xl'}`}>
      <h1 className="mb-5 text-2xl font-semibold text-white">{title}</h1>
      {children}
    </div>
  );
}
