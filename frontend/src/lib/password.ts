/* те же правила, что на сервере (backend/src/auth/password.ts) */
export const PASSWORD_RULES: { test: (p: string) => boolean; label: string }[] = [
  { test: (p) => p.length >= 8 && p.length <= 128, label: 'от 8 до 128 символов' },
  { test: (p) => /[a-zа-яё]/.test(p), label: 'строчная буква' },
  { test: (p) => /[A-ZА-ЯЁ]/.test(p), label: 'заглавная буква' },
  { test: (p) => /\d/.test(p), label: 'цифра' },
  { test: (p) => /[^\p{L}\p{N}]/u.test(p), label: 'спецсимвол' },
];
export const passwordOk = (p: string) => PASSWORD_RULES.every((r) => r.test(p));
export const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim()) && e.trim().length <= 254;
