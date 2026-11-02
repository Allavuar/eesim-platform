import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { PageFrame } from '../components/Shell';
import { Alert, Badge, Button, Card, Confirm, Field, Modal, Pager, Spinner } from '../components/ui';
import { api, ApiError, errText } from '../lib/api';
import { fmtDate, plain } from '../lib/text';
import { GridFull, GridSummary, Page } from '../lib/types';

type Sort = 'updated' | 'created' | 'title';
const LIMIT = 20;

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function GridsPage() {
  const [data, setData] = useState<Page<GridSummary> | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort>('updated');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [edit, setEdit] = useState<GridSummary | null>(null);
  const [del, setDel] = useState<GridSummary | null>(null);
  const [busy, setBusy] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // запрос к серверу — после паузы во вводе поиска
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
      const p = new URLSearchParams({ page: String(page), limit: String(LIMIT), sort });
      if (q) p.set('search', q);
      setData(await api<Page<GridSummary>>('GET', '/api/grids?' + p.toString()));
    } catch (x) {
      setErr(errText(x));
    }
  }, [page, sort, q]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr('');
    setInfo('');
    try {
      await fn();
    } catch (x) {
      setErr(errText(x));
    } finally {
      setBusy('');
    }
  };

  const share = (g: GridSummary) =>
    act('share' + g.id, async () => {
      const r = await api<GridFull>('POST', `/api/grids/${g.id}/share`, { isPublic: !g.isPublic });
      if (r.isPublic && r.shareSlug) {
        const url = `${location.origin}/s/${r.shareSlug}`;
        try {
          await navigator.clipboard.writeText(url);
          setInfo('Публичная ссылка скопирована: ' + url);
        } catch {
          setInfo('Публичная ссылка: ' + url);
        }
      } else setInfo('Ссылка закрыта. Старая ссылка больше не работает.');
      await load();
    });

  const duplicate = (g: GridSummary) =>
    act('dup' + g.id, async () => {
      const full = await api<GridFull>('GET', `/api/grids/${g.id}`);
      await api('POST', '/api/grids', { title: (full.title + ' (копия)').slice(0, 255), description: full.description, schemaData: full.schemaData });
      setInfo('Копия создана.');
      await load();
    });

  const exportJson = (g: GridSummary) =>
    act('exp' + g.id, async () => {
      const full = await api<GridFull>('GET', `/api/grids/${g.id}`);
      download(full.title, full.schemaData);
    });

  const importJson = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 1_048_576) {
      setErr('Файл больше 1 МБ.');
      return;
    }
    act('import', async () => {
      let model: unknown;
      try {
        model = JSON.parse(await f.text());
      } catch {
        throw new Error('Файл не является JSON.');
      }
      await api('POST', '/api/grids', { title: f.name.replace(/\.json$/i, '').slice(0, 255) || 'Импорт', schemaData: model });
      setInfo('Схема «' + f.name + '» импортирована.');
      await load();
    });
  };

  const remove = () =>
    del &&
    act('del', async () => {
      await api('DELETE', `/api/grids/${del.id}`);
      setDel(null);
      setInfo('Схема удалена.');
      await load();
    });

  return (
    <PageFrame title="Мои схемы">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <Field label="Поиск по названию" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="например, Мангистау" />
        </div>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">Порядок</span>
          <select value={sort} onChange={(e) => { setSort(e.target.value as Sort); setPage(1); }} className="rounded-md border border-line bg-bg px-3 py-2.5 text-[15px]">
            <option value="updated">сначала изменённые</option>
            <option value="created">сначала новые</option>
            <option value="title">по названию</option>
          </select>
        </label>
        <Button onClick={() => fileRef.current?.click()} busy={busy === 'import'}>Импорт .json</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={importJson} />
        <Link to="/" className="rounded-md border border-sky-500 bg-sky-700 px-3.5 py-2 text-[15px] font-medium text-white hover:bg-sky-600">Открыть тренажёр</Link>
      </div>
      {err && <div className="mb-3"><Alert kind="error">{err}</Alert></div>}
      {info && <div className="mb-3"><Alert kind="ok">{info}</Alert></div>}
      {!data && !err && <Spinner />}
      {data && data.items.length === 0 && (
        <Card>
          <p className="text-muted">{q ? 'Ничего не найдено.' : 'Схем пока нет. Откройте тренажёр, постройте или загрузите схему и нажмите «Сохранить».'}</p>
        </Card>
      )}
      <div className="grid gap-3">
        {data?.items.map((g) => (
          <article key={g.id} className="rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-[17px] font-semibold text-white">{g.title}</h2>
                <p className="mt-0.5 text-sm text-muted">
                  {g.counts.stations} ст. · {g.counts.substations} ПС · {g.counts.loads} потр. · {g.counts.lines} ЛЭП · изменена {fmtDate(g.updatedAt)} · версия {g.version}
                </p>
                {g.description && <p className="mt-1.5 line-clamp-2 text-sm text-fg/90">{plain(g.description)}</p>}
              </div>
              {g.isPublic && <Badge tone="accent">по ссылке</Badge>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/?grid=${g.id}`} className="rounded-md border border-sky-500 bg-sky-700 px-3 py-1.5 text-[14.5px] text-white hover:bg-sky-600">Открыть</Link>
              <Button onClick={() => setEdit(g)}>Название и описание</Button>
              <Button onClick={() => share(g)} busy={busy === 'share' + g.id}>{g.isPublic ? 'Закрыть ссылку' : 'Поделиться ссылкой'}</Button>
              {g.isPublic && g.shareSlug && (
                <Button variant="ghost" onClick={() => navigator.clipboard.writeText(`${location.origin}/s/${g.shareSlug}`).then(() => setInfo('Ссылка скопирована.'), () => setInfo(`${location.origin}/s/${g.shareSlug}`))}>
                  Копировать ссылку
                </Button>
              )}
              <Button onClick={() => duplicate(g)} busy={busy === 'dup' + g.id}>Копия</Button>
              <Button onClick={() => exportJson(g)} busy={busy === 'exp' + g.id}>Скачать .json</Button>
              <Button variant="danger" onClick={() => setDel(g)}>Удалить</Button>
            </div>
          </article>
        ))}
      </div>
      {data && <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />}
      {edit && <EditGrid grid={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setInfo('Сохранено.'); load(); }} />}
      <Confirm open={!!del} title="Удалить схему?" text={<>Схема «{del?.title}» будет удалена без возможности восстановления.{del?.isPublic ? ' Публичная ссылка перестанет работать.' : ''}</>} confirmLabel="Удалить" danger busy={busy === 'del'} onConfirm={remove} onClose={() => setDel(null)} />
    </PageFrame>
  );
}

function EditGrid({ grid, onClose, onSaved }: { grid: GridSummary; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(grid.title);
  const [description, setDescription] = useState(grid.description ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('PUT', `/api/grids/${grid.id}`, { version: grid.version, title: title.trim(), description: description.trim() || null });
      onSaved();
    } catch (x) {
      setErr(x instanceof ApiError && x.code === 'VERSION_CONFLICT' ? 'Схему изменили в другом окне. Закройте окно и откройте его снова — данные обновятся.' : errText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title="Название и описание" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {err && <Alert kind="error">{err}</Alert>}
        <Field label="Название" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} required />
        <label className="block">
          <span className="mb-1 block text-sm text-muted">Описание</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} rows={4} className="w-full rounded-md border border-line bg-bg px-3 py-2 text-[15px]" />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Отмена</Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!title.trim()}>Сохранить</Button>
        </div>
      </form>
    </Modal>
  );
}
