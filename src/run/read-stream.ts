// Одно чтение потока: запрос → записи → пачки в очередь → новая метка.
import type { Batch } from '../core/records.ts';
import type { Logger } from '../log.ts';
import type { MapOptions } from '../records/map.ts';
import { findQuery, type QueryPack } from '../sql/queries.ts';
import type { ParamValue, Source } from '../sql/source.ts';
import { chunks, maxCursor, snapshotPeriod, toRecords } from './collect.ts';
import type { Cursors } from './cursors.ts';
import type { Outbox } from './outbox.ts';
import { BATCH_SIZE, type StreamPlan } from './plan.ts';

export interface StreamDeps {
  connector: string;
  pack: QueryPack;
  source: Source;
  outbox: Outbox;
  cursors: Cursors;
  map: Omit<MapOptions, 'readAt'>;
  log: Logger;
  now: () => Date;
}

function cursorParam(cursor: string | null): ParamValue {
  return cursor !== null && /^\d{1,15}$/.test(cursor) ? Number(cursor) : cursor;
}

export async function readStream(plan: StreamPlan, d: StreamDeps): Promise<number> {
  const query = findQuery(d.pack, plan.queryId);
  if (!query || query.stream !== plan.stream) throw new Error(`нет запроса ${plan.queryId} для потока ${plan.stream}`);
  const mark = d.cursors.get(plan.stream);
  const readAt = d.now().toISOString();
  const params: Record<string, ParamValue> = {};
  if (query.params.includes('cursor')) params.cursor = cursorParam(mark.cursor);
  const { rows, truncated } = await d.source.read(query.sql, params, query.maxRows);
  if (truncated) d.log('read_truncated', { stream: plan.stream, maxRows: query.maxRows });
  const meta = { connector: d.connector, readAt, queryVersion: d.pack.version };
  const sent = enqueue(plan, d, rows, truncated, meta, mark.cursor);
  d.log('stream_read', { stream: plan.stream, rows: rows.length, batches: sent.batches });
  d.cursors.set(plan.stream, { cursor: sent.cursor, lastRunAt: readAt });
  return sent.batches;
}

type Meta = Pick<Batch, 'connector' | 'readAt' | 'queryVersion'>;

function enqueue(plan: StreamPlan, d: StreamDeps, rows: Parameters<typeof toRecords>[1], truncated: boolean,
  meta: Meta, prev: string | null): { batches: number; cursor: string | null } {
  const records = toRecords(plan.stream, rows, { ...d.map, readAt: meta.readAt }, d.log);
  if (plan.mode === 'incremental') {
    const cursor = maxCursor(rows, prev, truncated);
    // Нового нет — всё равно сообщаем: по этому ядро отличает «звонков не было» от «звонки не читаются».
    const parts = records.length > 0 ? chunks(records, BATCH_SIZE) : [[]];
    parts.forEach((items) => d.outbox.push({ stream: plan.stream, batch: { ...meta, cursor, items } }));
    return { batches: parts.length, cursor };
  }
  if (records.length === 0) {
    d.log('empty_full_list', { stream: plan.stream });
    return { batches: 0, cursor: prev };
  }
  const runId = `${plan.stream}:${meta.readAt}`;
  const full = plan.mode === 'snapshot' || !truncated;
  const extra = plan.mode === 'snapshot' ? { period: snapshotPeriod(rows), complete: !truncated } : {};
  const parts = chunks(records, BATCH_SIZE);
  parts.forEach((items, i) => {
    const fullEnd = full && i === parts.length - 1;
    d.outbox.push({ stream: plan.stream, batch: { ...meta, ...extra, cursor: runId, full, fullEnd, items } });
  });
  return { batches: parts.length, cursor: runId };
}
