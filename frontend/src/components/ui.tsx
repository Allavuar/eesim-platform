import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, useEffect, useId, useRef, useState } from 'react';
import { PASSWORD_RULES } from '../lib/password';

type Variant = 'primary' | 'default' | 'danger' | 'ghost';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-sky-700 hover:bg-sky-600 text-white border-sky-500',
  default: 'bg-panel2 hover:bg-[#1d2e3b] text-fg border-line',
  danger: 'bg-[#3a1515] hover:bg-[#4a1a1a] text-[#ffc9c3] border-[#7a2a2a]',
  ghost: 'bg-transparent hover:bg-panel2 text-muted border-transparent',
};

export function Button({ variant = 'default', busy, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...p}
      disabled={p.disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-md border px-3.5 py-2 text-[15px] font-medium transition disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${VARIANT[variant]} ${className}`}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span aria-hidden className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? 'h-3.5 w-3.5' : 'h-6 w-6'}`} />;
}

export function Field({ label, hint, error, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; error?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <input
        id={id}
        {...p}
        aria-invalid={!!error}
        className={`w-full rounded-md border bg-bg px-3 py-2.5 text-[15px] text-fg placeholder:text-[#566a75] focus:outline-none focus:ring-2 focus:ring-accent/60 ${error ? 'border-crit' : 'border-line'}`}
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-crit">{error}</span>}
    </label>
  );
}

export function PasswordField({ label, value, onChange, showRules, autoComplete }: { label: string; value: string; onChange: (v: string) => void; showRules?: boolean; autoComplete: string }) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-muted">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          maxLength={128}
          required
          className="w-full rounded-md border border-line bg-bg px-3 py-2.5 text-[15px] text-fg focus:outline-none focus:ring-2 focus:ring-accent/60"
        />
        <Button type="button" variant="ghost" onClick={() => setShow((s) => !s)} aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}>
          {show ? 'Скрыть' : 'Показать'}
        </Button>
      </div>
      {showRules && (
        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
          {PASSWORD_RULES.map((r) => {
            const ok = r.test(value);
            return (
              <li key={r.label} className={ok ? 'text-ok' : 'text-muted'}>
                {ok ? '✓' : '○'} {r.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function Alert({ kind = 'info', children }: { kind?: 'info' | 'error' | 'ok' | 'warn'; children: ReactNode }) {
  const c = { info: 'border-sky-800 bg-sky-950/40 text-sky-100', error: 'border-[#7a2a2a] bg-[#2a1010] text-[#ffd0cb]', ok: 'border-emerald-800 bg-emerald-950/40 text-emerald-100', warn: 'border-yellow-800 bg-yellow-950/30 text-yellow-100' }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-md border px-3.5 py-2.5 text-sm ${c}`}>
      {children}
    </div>
  );
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-panel p-5">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold text-white">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return <p className="mt-3 text-sm text-muted">Всего: {total}</p>;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted">
      <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← Назад
      </Button>
      <span>
        Страница {page} из {pages} · всего {total}
      </span>
      <Button variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Вперёд →
      </Button>
    </div>
  );
}

/* модальное окно подтверждения на основе <dialog> (фокус и Esc — средствами браузера) */
export function Confirm({ open, title, text, confirmLabel, danger, busy, onConfirm, onClose }: { open: boolean; title: string; text: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="text-[15px] text-fg">{text}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Отмена</Button>
        <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Modal({ open, title, children, onClose, wide }: { open: boolean; title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      // события вложенного окна (подтверждение внутри карточки) не должны закрывать внешнее окно
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
      className={`m-auto w-[calc(100%-32px)] ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-xl border border-line bg-panel p-0 text-fg backdrop:bg-black/60`}
    >
      {open && (
        <div className="p-5">
          <div className="mb-3 flex items-start justify-between gap-3">
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <button onClick={onClose} className="rounded px-2 text-muted hover:text-fg" aria-label="Закрыть">
              ✕
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export const Badge = ({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'crit' | 'accent' }) => {
  const c = { muted: 'border-line text-muted', ok: 'border-emerald-700 text-ok', warn: 'border-yellow-700 text-warn', crit: 'border-[#7a2a2a] text-crit', accent: 'border-sky-700 text-accent' }[tone];
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-xs ${c}`}>{children}</span>;
};
