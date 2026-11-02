/* экранирование шаблона LIKE/ILIKE: символы % _ \ ищутся буквально (Postgres: escape по умолчанию — \) */
export function likeContains(term: string): string {
  return '%' + term.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}
