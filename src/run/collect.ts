// Разбор прочитанных строк: перевод в записи, отбор неверных строк, метка продолжения.
import type { AnyRecord, Stream } from '../core/records.ts';
import type { Logger } from '../log.ts';
import { contacts } from '../records/billing.ts';
import { keyOf, mapRow, type MapOptions } from '../records/map.ts';
import { period, RowError } from '../records/values.ts';
import type { Row } from '../sql/source.ts';

export function toRecords(stream: Stream, rows: Row[], o: MapOptions, log: Logger): AnyRecord[] {
  if (stream === 'contacts') return contacts(rows, (row, reason) => log('row_skipped', { stream, key: keyOf(row), reason }));
  const out = new Map<string, AnyRecord>();
  let skipped = 0;
  for (const row of rows) {
    try {
      const rec = mapRow(stream, row, o);
      const key = 'externalId' in rec ? rec.externalId : rec.accountExternalId;
      out.delete(key);
      out.set(key, rec);
    } catch (err) {
      if (!(err instanceof RowError)) throw err;
      skipped += 1;
      log('row_skipped', { stream, key: keyOf(row), reason: err.message });
    }
  }
  if (skipped > 0) log('rows_skipped', { stream, count: skipped });
  return [...out.values()];
}

function compareCursor(a: string, b: string): number {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    return a.length === b.length ? a.localeCompare(b) : a.length - b.length;
  }
  return a.localeCompare(b);
}

export class CursorOrderError extends Error {}

/** Наибольшая метка среди строк. При обрезанном чтении строки обязаны идти по возрастанию метки. */
export function maxCursor(rows: Row[], previous: string | null, truncated: boolean): string | null {
  let max = previous;
  let last: string | null = null;
  for (const row of rows) {
    const c = row.cursor === null || row.cursor === undefined ? null : String(row.cursor);
    if (c === null) throw new CursorOrderError('строка без cursor');
    if (truncated && last !== null && compareCursor(c, last) < 0) {
      throw new CursorOrderError('при обрезанном чтении строки не отсортированы по cursor');
    }
    last = c;
    if (max === null || compareCursor(c, max) > 0) max = c;
  }
  return max;
}

export function snapshotPeriod(rows: Row[]): string {
  const periods = new Set(rows.map((r) => period(r.period)));
  if (periods.size !== 1) throw new RowError('в снимке (долги, квитанции) должен быть один месяц');
  return [...periods][0] as string;
}

export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
