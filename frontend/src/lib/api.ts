/* Клиент API: cookie сессии (HttpOnly) отправляет браузер, CSRF-токен — заголовком. */
export interface ApiErrorBody {
  error: string;
  message: string;
  details?: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
  /* текст для человека, включая причины ошибок проверки */
  get full(): string {
    if (Array.isArray(this.details)) {
      const parts = (this.details as { path?: string; message?: string }[]).slice(0, 5).map((d) => d.message).filter(Boolean);
      if (parts.length) return parts.join(' ');
    }
    return this.message;
  }
}

let csrfToken = '';
let onUnauthorized: (() => void) | null = null;

export function setCsrf(t: string): void {
  csrfToken = t;
}
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, opts: { silent401?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Нет связи с сервером. Проверьте подключение.');
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const b = (data ?? {}) as Partial<ApiErrorBody>;
    if (res.status === 401 && !opts.silent401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, b.error ?? 'HTTP_' + res.status, b.message ?? 'Ошибка сервера (' + res.status + ').', b.details);
  }
  return data as T;
}

export const errText = (e: unknown): string => (e instanceof ApiError ? e.full : e instanceof Error ? e.message : 'Неизвестная ошибка.');
