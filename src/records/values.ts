// Перевод значений из строк внешней базы в поля общего языка.
export class RowError extends Error {}

export function str(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  // Нулевой знак база ядра не принимает: из-за него отвергалась бы вся запись.
  const s = (v instanceof Date ? v.toISOString() : String(v)).replaceAll('\u0000', ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

export function reqStr(v: unknown, max: number, field: string): string {
  const s = str(v, Number.MAX_SAFE_INTEGER);
  if (!s) throw new RowError(`пусто: ${field}`);
  if (s.length > max) throw new RowError(`длиннее ${max}: ${field}`);
  return s;
}

export function int(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

export function bool(v: unknown, fallback: boolean): boolean {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'boolean') return v;
  return Number(v) !== 0;
}

export function uuid(v: unknown): string | null {
  const s = str(v, 64)?.toLowerCase() ?? null;
  return s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s) ? s : null;
}

/** Деньги строкой «1234.50». Число из базы не прогоняем через округление дважды. */
export function money(v: unknown, field: string): string {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || Math.abs(n) >= 1e12) throw new RowError(`не сумма: ${field}`);
  return n.toFixed(2);
}

/**
 * Время внешней системы хранится без пояса (местное). Драйвер отдаёт его как UTC с теми же цифрами,
 * поэтому дописываем пояс организации, например «+05:00».
 */
export function localDateTime(v: unknown, offset: string): string | null {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toISOString().slice(0, 19)}${offset}`;
}

export function localDate(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function period(v: unknown): string {
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new RowError('не месяц: period');
  return d.toISOString().slice(0, 7);
}
