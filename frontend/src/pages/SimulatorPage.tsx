import { useEffect, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useAuth } from '../lib/auth';

/* Тренажёр в iframe того же источника. Он сам говорит с API (гость — без сохранения),
   а оболочке сообщает, какая схема открыта, чтобы адрес страницы можно было обновить и сохранить в закладки. */
export function SimulatorPage() {
  const { user, loading, refresh } = useAuth();
  const [params, setParams] = useSearchParams();
  const { slug } = useParams();
  const ref = useRef<HTMLIFrameElement>(null);
  const grid = params.get('grid');

  // адрес iframe задаётся один раз при открытии страницы (смена адреса оболочки не перезагружает тренажёр)
  const initial = useRef<string>('');
  if (!initial.current) {
    const q = new URLSearchParams();
    if (slug) q.set('public', slug);
    else if (grid && /^[0-9a-f-]{36}$/i.test(grid)) q.set('grid', grid);
    initial.current = '/sim/index.html' + (q.toString() ? '?' + q.toString() : '');
  }

  useEffect(() => {
    document.title = slug ? 'Схема по ссылке — Диспетчер ЕЭС' : 'Тренажёр — Диспетчер ЕЭС';
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== location.origin || ev.source !== ref.current?.contentWindow || typeof ev.data !== 'object' || !ev.data) return;
      const d = ev.data as { type?: string; id?: string | null; title?: string; user?: unknown };
      if (d.type === 'eesim:grid' && !slug) {
        const next = new URLSearchParams(window.location.search);
        if (d.id) next.set('grid', d.id);
        else next.delete('grid');
        setParams(next, { replace: true });
        document.title = (d.title ? d.title + ' — ' : '') + 'Диспетчер ЕЭС';
      }
      if (d.type === 'eesim:auth') refresh().catch(() => undefined);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [slug, setParams, refresh]);

  if (loading) return <div className="p-6 text-muted">Загрузка…</div>;
  return (
    <iframe
      id="sim"
      ref={ref}
      key={user?.id ?? 'guest'}
      src={initial.current}
      title="Тренажёр диспетчера энергосистемы"
      className="block h-full w-full border-0"
      allow="fullscreen; autoplay"
    />
  );
}
