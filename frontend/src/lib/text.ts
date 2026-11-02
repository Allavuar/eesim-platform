import DOMPurify from 'dompurify';

/* Пользовательский текст выводится только как текст. DOMPurify без разрешённых тегов —
   второй рубеж защиты от XSS, если такой текст когда-нибудь попадёт в HTML-контекст. */
export function plain(s: string | null | undefined): string {
  if (!s) return '';
  return DOMPurify.sanitize(s, { ALLOWED_TAGS: [], ALLOWED_ATTR: [], KEEP_CONTENT: true, RETURN_DOM_FRAGMENT: true }).textContent ?? '';
}

export const fmtDate = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
};
