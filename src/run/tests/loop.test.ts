// Цикл агента: сбой одного чтения или одной пачки не останавливает звонки, а если звонки не читаются — ядро об этом знает.
import { describe, expect, it } from 'vitest';
import type { CoreClient } from '../../core/client.ts';
import type { Batch, Heartbeat, Stream } from '../../core/records.ts';
import { silentLogger } from '../../log.ts';
import { UnreachableError, type Row } from '../../sql/source.ts';
import { callRow, FakeSource, PACK, tempDir } from '../../tests/fakes.ts';
import { Cursors } from '../cursors.ts';
import { startState, tick, type LoopDeps } from '../loop.ts';
import { Outbox } from '../outbox.ts';
import type { StreamPlan } from '../plan.ts';

const NIGHT = { fromHour: 2, toHour: 5 };
const PLANS: StreamPlan[] = [
  { stream: 'units', queryId: 'units.all', mode: 'full', everyMinutes: 1440, window: NIGHT },
  { stream: 'houses', queryId: 'houses.all', mode: 'full', everyMinutes: 1440, window: NIGHT },
  { stream: 'calls', queryId: 'calls.changed', mode: 'incremental', everyMinutes: 5 },
];
const ROWS: Record<string, () => Row[]> = {
  'units.all': () => [{ external_id: 1, name: 'ЖЭУ-1' }],
  'houses.all': () => [{ external_id: 1, address_text: 'ул. Лесная, д. 7' }],
  'calls.changed': () => [callRow(1)],
};

/** Агент с подменённой базой: answers — что отдаёт каждый запрос. Возвращает, что ушло в ядро. */
function agent(answers: Record<string, () => Row[]> = {}) {
  const dir = tempDir();
  const pushed: Stream[] = [];
  const beats: Heartbeat[] = [];
  let at = new Date('2026-12-11T11:00:00Z');
  const byId = { ...ROWS, ...answers };
  const source = new FakeSource(() => []);
  source.read = async (sql) => ({ rows: byId[sql]!(), truncated: false });
  const core = {
    push: async (stream: Stream, b: Batch) => { pushed.push(stream); return { received: b.items.length, created: 0, updated: 0, unchanged: 0, rejected: [] }; },
    heartbeat: async (h: Heartbeat) => void beats.push(h),
  } as unknown as CoreClient;
  const d: LoopDeps = {
    connector: 'accounting', pack: { ...PACK, queries: PACK.queries.map((q) => ({ ...q, sql: q.id })) }, source, outbox: new Outbox(dir), cursors: new Cursors(dir),
    map: { timeZoneOffset: '+05:00' }, log: silentLogger, now: () => at, core, plans: PLANS, agentVersion: 'test',
  };
  const state = startState();
  /** Круг в указанное время. */
  const round = async (iso: string) => { at = new Date(iso); pushed.length = 0; await tick(d, state); return { pushed: [...pushed], beat: beats.at(-1)! }; };
  return { byId, round };
}

describe('круг агента', () => {
  it('установка: сначала справочники, потом звонки; ночью звонки первыми, а тяжёлые списки по одному за круг', async () => {
    const a = agent();
    expect((await a.round('2026-12-11T11:00:00Z')).pushed).toEqual(['units', 'houses', 'calls']);
    expect((await a.round('2026-12-11T21:30:00Z')).pushed).toEqual(['calls', 'units']);
    expect((await a.round('2026-12-11T21:30:30Z')).pushed).toEqual(['houses']);
    expect((await a.round('2026-12-11T21:35:00Z')).pushed).toEqual(['calls']);
  });

  it('запрос домов падает — звонки читаются, источник для людей на связи, причина передана', async () => {
    const a = agent({ 'houses.all': () => { throw Object.assign(new Error('нет столбца'), { code: 'EREQUEST' }); } });
    const { pushed, beat } = await a.round('2026-12-11T11:00:00Z');
    expect(pushed).toEqual(['units', 'calls']);
    expect(beat).toMatchObject({ sourceReachable: true, lastError: { code: 'EREQUEST' } });
  });

  it('ночью один список падает — остальные всё равно читаются, а его пробуем не чаще раза в десять минут', async () => {
    const a = agent();
    await a.round('2026-12-11T11:00:00Z');
    let tries = 0;
    a.byId['units.all'] = () => { tries += 1; throw new Error('нет столбца'); };
    expect((await a.round('2026-12-11T21:30:00Z')).pushed).toEqual(['calls']);
    expect((await a.round('2026-12-11T21:30:30Z')).pushed).toEqual(['houses']);
    for (const min of ['31', '35', '39']) await a.round(`2026-12-11T21:${min}:00Z`);
    expect(tries).toBe(1);
    await a.round('2026-12-11T21:40:30Z');
    expect(tries).toBe(2);
  });

  it('падает запрос звонков — источник недоступен, пока звонки не прочитаются; остальные чтения этого не отменяют', async () => {
    const a = agent({ 'calls.changed': () => { throw new Error('нет столбца'); } });
    expect((await a.round('2026-12-11T11:00:00Z')).beat.sourceReachable).toBe(false);
    expect((await a.round('2026-12-11T21:30:00Z')).beat.sourceReachable).toBe(false);
    a.byId['calls.changed'] = ROWS['calls.changed']!;
    expect(await a.round('2026-12-11T21:30:30Z')).toMatchObject({ pushed: ['calls', 'houses'], beat: { sourceReachable: true } });
  });

  it('нет связи с базой — остальные запросы не пробуем; связь вернулась — ядро знает сразу', async () => {
    const a = agent();
    await a.round('2026-12-11T11:00:00Z');
    a.byId['calls.changed'] = () => { throw new UnreachableError('ESOCKET'); };
    expect(await a.round('2026-12-11T21:30:00Z')).toMatchObject({ pushed: [], beat: { sourceReachable: false, lastError: { code: 'ESOCKET' } } });
    a.byId['calls.changed'] = ROWS['calls.changed']!;
    expect((await a.round('2026-12-11T21:30:30Z')).beat.sourceReachable).toBe(true);
  });
});
