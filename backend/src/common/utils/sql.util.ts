/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (`\`, `%`, `_`) in user input
 * so patterns are matched literally when paired with `ESCAPE '\'`.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
