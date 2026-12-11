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
    expect(await drain(o, client([200, 200], seen), silentLogger)).toEqual({ sent: 2, stoppedBy: 'empty' });
    expect(seen).toEqual([
      'POST http://core.test/integration/units Bearer test-key',
      'POST http://core.test/integration/houses Bearer test-key',
    ]);
    expect(o.size()).toBe(0);
  });
  it('ядро недоступно — пачка остаётся и ждёт', async () => {
    const o = new Outbox(tempDir());
    o.push({ stream: 'units', batch });
    expect(await drain(o, client([503]), silentLogger)).toEqual({ sent: 0, stoppedBy: 'retry' });
    expect(o.size()).toBe(1);
  });
  it('ядро отказало — пачка откладывается, следующая уходит', async () => {
    const o = new Outbox(tempDir());
    o.push({ stream: 'units', batch });
    o.push({ stream: 'houses', batch });
    expect(await drain(o, client([400, 200]), silentLogger)).toEqual({ sent: 1, stoppedBy: 'empty' });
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
