// Проверка запроса из списка разрешённых: только одно чтение, никакой записи и вызовов процедур.
// Это вторая линия защиты: учётка во внешней системе может иметь больше прав, чем нужно.
const FORBIDDEN = [
  'insert', 'update', 'delete', 'merge', 'drop', 'alter', 'create', 'truncate', 'exec', 'execute',
  'grant', 'revoke', 'deny', 'into', 'openrowset', 'openquery', 'opendatasource', 'bulk', 'backup',
  'restore', 'dbcc', 'shutdown', 'kill', 'waitfor', 'reconfigure', 'use', 'declare', 'set', 'begin',
  'commit', 'rollback', 'save', 'go', 'print', 'raiserror', 'throw', 'checkpoint', 'readtext',
  'writetext', 'updatetext', 'enable', 'disable', 'sp_executesql',
];

/** Убирает комментарии и содержимое строк и [имён], чтобы слова внутри них не мешали проверке. */
export function stripLiterals(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/N?'(?:[^']|'')*'/g, "''")
    .replace(/\[(?:[^\]]|\]\])*\]/g, '[x]')
    .replace(/"(?:[^"]|"")*"/g, '[x]');
}

export interface GuardResult {
  ok: boolean;
  problems: string[];
}

function words(sql: string): string[] {
  return sql.toLowerCase().match(/[a-z_][a-z0-9_@#$]*/g) ?? [];
}

export function checkReadOnly(sql: string, params: string[]): GuardResult {
  const problems: string[] = [];
  const bare = stripLiterals(sql).trim().replace(/;\s*$/, '');
  if (bare.includes(';')) problems.push('несколько команд в одном запросе');
  if (!/^(select|with)\b/i.test(bare)) problems.push('запрос должен начинаться с SELECT или WITH');
  const list = words(bare);
  for (const w of new Set(list)) {
    if (FORBIDDEN.includes(w)) problems.push(`запрещённое слово ${w.toUpperCase()}`);
    if (/^(sp|xp)_/.test(w)) problems.push(`вызов процедуры ${w}`);
  }
  if (!/\btop\s*\(?\s*(\d+|@max_rows)\s*\)?/i.test(bare)) problems.push('нет TOP: запрос без предела строк');
  const used = new Set((bare.match(/@[a-z_][a-z0-9_]*/gi) ?? []).map((p) => p.slice(1).toLowerCase()));
  for (const p of used) if (p !== 'max_rows' && !params.includes(p)) problems.push(`параметр @${p} не объявлен`);
  return { ok: problems.length === 0, problems };
}
