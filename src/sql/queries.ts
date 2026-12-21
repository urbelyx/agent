// Список разрешённых запросов. Сам файл лежит на месте у организации, вне открытого репозитория:
// в нём внутренние имена чужой базы. Агент принимает файл, только если совпала его SHA-256 из настроек.
// Каждый запрос отдаёт столбцы с именами общего языка (external_id, name, ...), см. records/columns.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Stream } from '../core/records.ts';
import { checkReadOnly } from './guard.ts';

export interface QueryDef {
  id: string;
  stream: Stream;
  sql: string;
  params: string[];
  maxRows: number;
}

export interface QueryPack {
  version: string;
  queries: QueryDef[];
}

export class QueryPackError extends Error {}

const STREAMS: Stream[] = ['units', 'houses', 'accounts', 'debts', 'calls', 'payments', 'receipts', 'meters', 'readings', 'contacts'];
const MAX_ROWS_LIMIT = 200_000;

function checkOne(q: QueryDef, seen: Set<string>): string[] {
  const where = `запрос ${q.id ?? '?'}`;
  const errors: string[] = [];
  if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(q.id ?? '')) errors.push(`${where}: неверный id`);
  if (seen.has(q.id)) errors.push(`${where}: повтор id`);
  seen.add(q.id);
  if (!STREAMS.includes(q.stream)) errors.push(`${where}: неизвестный поток ${q.stream}`);
  if (!Array.isArray(q.params) || q.params.some((p) => !/^[a-z][a-z0-9_]*$/.test(p))) {
    errors.push(`${where}: params — список имён латиницей`);
  }
  if (!Number.isInteger(q.maxRows) || q.maxRows < 1 || q.maxRows > MAX_ROWS_LIMIT) {
    errors.push(`${where}: maxRows от 1 до ${MAX_ROWS_LIMIT}`);
  }
  const guard = checkReadOnly(String(q.sql ?? ''), q.params ?? []);
  errors.push(...guard.problems.map((p) => `${where}: ${p}`));
  return errors;
}

export function validatePack(raw: unknown): QueryPack {
  const pack = raw as QueryPack;
  if (!pack || typeof pack.version !== 'string' || !pack.version) throw new QueryPackError('нет version');
  if (!Array.isArray(pack.queries) || pack.queries.length === 0) throw new QueryPackError('нет queries');
  const seen = new Set<string>();
  const errors = pack.queries.flatMap((q) => checkOne(q, seen));
  if (errors.length > 0) throw new QueryPackError(errors.join('; '));
  return pack;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function loadPack(path: string, expectedSha256: string): QueryPack {
  const text = readFileSync(path, 'utf8');
  if (sha256(text) !== expectedSha256) {
    throw new QueryPackError('файл запросов изменён без смены queriesSha256 в настройках');
  }
  return validatePack(JSON.parse(text));
}

export function findQuery(pack: QueryPack, id: string): QueryDef | undefined {
  return pack.queries.find((q) => q.id === id);
}
