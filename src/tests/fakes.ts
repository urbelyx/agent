// Выдуманные примеры для проверок. Никаких реальных адресов, номеров и людей.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { QueryPack } from '../sql/queries.ts';
import type { ParamValue, ReadResult, Row, Source } from '../sql/source.ts';

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'agent-test-'));
}

export class FakeSource implements Source {
  calls: { sql: string; params: Record<string, ParamValue>; maxRows: number }[] = [];
  private readonly answer: (params: Record<string, ParamValue>) => Row[];
  constructor(answer: (params: Record<string, ParamValue>) => Row[]) {
    this.answer = answer;
  }
  async read(sql: string, params: Record<string, ParamValue>, maxRows: number): Promise<ReadResult> {
    this.calls.push({ sql, params, maxRows });
    const rows = this.answer(params);
    return { rows: rows.slice(0, maxRows), truncated: rows.length > maxRows };
  }
  async close(): Promise<void> {}
}

const q = (id: string, stream: QueryPack['queries'][number]['stream'], params: string[] = [], maxRows = 1000) => ({
  id, stream, params, maxRows,
  sql: `SELECT TOP (@max_rows) a AS external_id FROM [Пример]${params.includes('cursor') ? ' WHERE c > @cursor ORDER BY c' : ''}`,
});

export const PACK: QueryPack = {
  version: 'test.1',
  queries: [
    q('units.all', 'units'), q('houses.all', 'houses'), q('accounts.all', 'accounts', [], 3),
    q('debts.snapshot', 'debts'), q('calls.changed', 'calls', ['cursor'], 2),
    q('contacts.all', 'contacts'), q('receipts.last_month', 'receipts'), q('readings.changed', 'readings', ['cursor'], 2),
  ],
};

export const callRow = (id: number, extra: Row = {}): Row => ({
  external_id: id, cursor: id, received_at: new Date('2026-12-01T09:30:00Z'), topic_code: 'ТЕЧЬ',
  address_text: 'ул. Лесная, д. 7', state: 'open', ...extra,
});
