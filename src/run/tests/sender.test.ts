import { describe, expect, it } from 'vitest';
import { CoreClient } from '../../core/client.ts';
import { silentLogger } from '../../log.ts';
import { tempDir } from '../../tests/fakes.ts';
import { Outbox } from '../outbox.ts';
import { drain } from '../sender.ts';

const batch = { connector: 'accounting', readAt: '2026-12-11T05:00:00Z', items: [] };
const ok = { received: 0, created: 0, updated: 0, unchanged: 0, rejected: [] };

function client(statuses: number[], seen: string[] = []) {
  const fetchFn = (async (url: string, init: RequestInit) => {
    seen.push(`${init.method} ${url} ${(init.headers as Record<string, string>).authorization}`);
    const status = statuses.shift() ?? 200;
    if (status === 0) throw new TypeError('fetch failed');
    return new Response(status === 204 ? null : JSON.stringify(status < 300 ? ok : { code: 'invalid' }), { status });
  }) as unknown as typeof fetch;
  return new CoreClient('http://core.test', () => 'test-key', fetchFn);
}

describe('отправка очереди', () => {
  it('отправляет по порядку и чистит очередь', async () => {
    const o = new Outbox(tempDir());
    o.push({ stream: 'units', batch });
    o.push({ stream: 'houses', batch });
    const seen: string[] = [];
    expect(await drain(o, client([200, 200], seen), silentLogger)).toEqual({ sent: 2, problem: null });
    expect(seen).toEqual([
      'POST http://core.test/integration/units Bearer test-key',
      'POST http://core.test/integration/houses Bearer test-key',
    ]);
    expect(o.size()).toBe(0);
  });
  it('до ядра не достучались — всё остаётся и ждёт, остальные потоки не пробуем', async () => {
    const o = new Outbox(tempDir());
    o.push({ stream: 'units', batch });
    o.push({ stream: 'calls', batch });
    const seen: string[] = [];
    expect(await drain(o, client([0], seen), silentLogger)).toEqual({ sent: 0, problem: 'units_0' });
    expect([o.size(), seen.length]).toEqual([2, 1]);
  });
  it('ядро падает на одном потоке — он ждёт по порядку, остальные идут', async () => {
    const o = new Outbox(tempDir());
    for (const stream of ['debts', 'calls', 'debts', 'calls'] as const) o.push({ stream, batch });
    const seen: string[] = [];
    expect(await drain(o, client([500, 200, 200], seen), silentLogger)).toEqual({ sent: 2, problem: 'debts_500' });
    expect(seen.map((s) => s.split(' ')[1]!.split('/').at(-1))).toEqual(['debt-snapshots', 'calls', 'calls']);
    expect([...o.items()].map((i) => i.stream)).toEqual(['debts', 'debts']);
  });
  it('ядро отказало: полный список откладывается (завтра придёт снова), звонки остаются в очереди', async () => {
    const o = new Outbox(tempDir());
    o.push({ stream: 'units', batch: { ...batch, full: true } });
    o.push({ stream: 'calls', batch });
    expect(await drain(o, client([400, 403]), silentLogger)).toEqual({ sent: 0, problem: 'calls_403' });
    expect([...o.items()].map((i) => i.stream)).toEqual(['calls']);
    expect(await drain(o, client([200]), silentLogger)).toEqual({ sent: 1, problem: null });
    expect(o.size()).toBe(0);
  });
  it('очередь переживает перезапуск', () => {
    const dir = tempDir();
    new Outbox(dir).push({ stream: 'units', batch });
    const again = new Outbox(dir);
    again.push({ stream: 'houses', batch });
    expect(again.peek()?.stream).toBe('units');
    expect(again.size()).toBe(2);
  });
});
