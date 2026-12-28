import { describe, expect, it } from 'vitest';
import { silentLogger } from '../../log.ts';
import { callRow, FakeSource, PACK, tempDir } from '../../tests/fakes.ts';
import type { Row } from '../../sql/source.ts';
import { Cursors } from '../cursors.ts';
import { Outbox } from '../outbox.ts';
import type { StreamPlan } from '../plan.ts';
import { readStream, type StreamDeps } from '../read-stream.ts';

function deps(rows: (p: Record<string, unknown>) => Row[]): StreamDeps & { outbox: Outbox; source: FakeSource } {
  const dir = tempDir();
  return {
    connector: 'accounting', pack: PACK, source: new FakeSource(rows), outbox: new Outbox(dir),
    cursors: new Cursors(dir), map: { timeZoneOffset: '+05:00' }, log: silentLogger,
    now: () => new Date('2026-12-11T05:00:00Z'),
  };
}

const drainAll = (o: Outbox) => {
  const out = [];
  for (let it = o.peek(); it; it = o.peek()) { out.push(it.batch); o.ack(it); }
  return out;
};

const plan = (stream: StreamPlan['stream'], queryId: string, mode: StreamPlan['mode']): StreamPlan =>
  ({ stream, queryId, mode, everyMinutes: 5 });

const acc = (id: number) => ({ external_id: id, number: `N${id}`, house_external_id: 1 });

describe('чтение потока', () => {
  it('полный список: одна метка на все части, конец у последней', async () => {
    const d = deps(() => [acc(1), acc(2), acc(3)]);
    await readStream(plan('accounts', 'accounts.all', 'full'), d);
    const [b] = drainAll(d.outbox);
    expect(b).toMatchObject({ connector: 'accounting', queryVersion: 'test.1', full: true, fullEnd: true });
    expect(b!.items).toHaveLength(3);
  });
  it('обрезанный полный список не выдаётся за полный', async () => {
    const d = deps(() => [acc(1), acc(2), acc(3), acc(4)]);
    await readStream(plan('accounts', 'accounts.all', 'full'), d);
    const [b] = drainAll(d.outbox);
    expect(b).toMatchObject({ full: false, fullEnd: false });
  });
  it('пустой полный список не отправляется (иначе ядро погасило бы всё)', async () => {
    const d = deps(() => []);
    expect(await readStream(plan('units', 'units.all', 'full'), d)).toBe(0);
    expect(d.outbox.size()).toBe(0);
  });
  it('снимок долгов: месяц и признак полноты', async () => {
    const period = new Date('2026-11-01T00:00:00Z');
    const d = deps(() => [{ account_external_id: 1, amount: 10, period }]);
    await readStream(plan('debts', 'debts.snapshot', 'snapshot'), d);
    expect(drainAll(d.outbox)[0]).toMatchObject({ period: '2026-11', complete: true, full: true, fullEnd: true });
  });
  it('изменения: метка двигается и передаётся в следующий запрос', async () => {
    const d = deps((p) => (p.cursor === null ? [callRow(5), callRow(6), callRow(7)] : [callRow(8)]));
    await readStream(plan('calls', 'calls.changed', 'incremental'), d);
    expect(d.cursors.get('calls').cursor).toBe('6');
    await readStream(plan('calls', 'calls.changed', 'incremental'), d);
    expect(d.source.calls[1]!.params.cursor).toBe(6);
    expect(d.cursors.get('calls').cursor).toBe('8');
    expect(drainAll(d.outbox).map((b) => b.cursor)).toEqual(['6', '8']);
  });
  it('новых звонков нет — ядру всё равно уходит отметка о чтении', async () => {
    const d = deps((p) => (p.cursor === null ? [callRow(5)] : []));
    await readStream(plan('calls', 'calls.changed', 'incremental'), d);
    expect(await readStream(plan('calls', 'calls.changed', 'incremental'), d)).toBe(1);
    expect(drainAll(d.outbox).at(-1)).toEqual({ connector: 'accounting', queryVersion: 'test.1', readAt: '2026-12-11T05:00:00.000Z', cursor: '5', items: [] });
  });
  it('ошибка чтения не сдвигает метку', async () => {
    const d = deps(() => { throw new Error('нет связи'); });
    await expect(readStream(plan('calls', 'calls.changed', 'incremental'), d)).rejects.toThrow();
    expect(d.cursors.get('calls')).toEqual({ cursor: null, lastRunAt: null });
  });
});
