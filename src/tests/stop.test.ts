// Остановка агента (обновление): пауза прерывается, начатое чтение не теряется, зависшая база выхода не держит. Данные выдуманные.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import type { CoreClient } from '../core/client.ts';
import type { Batch, Stream } from '../core/records.ts';
import { silentLogger } from '../log.ts';
import { Cursors } from '../run/cursors.ts';
import { startState, tick, type LoopDeps } from '../run/loop.ts';
import { Outbox } from '../run/outbox.ts';
import { sha256 } from '../sql/queries.ts';
import { callRow, FakeSource, PACK, tempDir } from './fakes.ts';

const MAIN = fileURLToPath(new URL('../main.ts', import.meta.url));

/** Агент отдельным процессом: ядра нет, база — порт на этой машине. */
async function agent(port: number) {
  const dir = tempDir();
  const pack = JSON.stringify(PACK);
  const files = { 'queries.json': pack, pass: 'x', key: 'x', 'agent.config.json': JSON.stringify({
    connector: 'accounting', core: { url: 'http://127.0.0.1:1', keyFile: 'key' }, stateDir: 'state', queriesFile: 'queries.json', queriesSha256: sha256(pack),
    source: { host: '127.0.0.1', port, database: 'd', user: 'u', passwordFile: 'pass', timeZoneOffset: '+05:00' },
  }) };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', MAIN], { env: { PATH: process.env.PATH, URBELYX_AGENT_CONFIG: join(dir, 'agent.config.json') } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  const until = async (word: string) => {
    while (!out.includes(word)) {
      if (p.exitCode !== null) throw new Error(out);
      await sleep(20);
    }
  };
  const stop = async () => {
    const from = Date.now();
    p.kill('SIGTERM');
    const [code] = await once(p, 'exit');
    return { code, ms: Date.now() - from, out };
  };
  return { until, stop };
}

it('между кругами агент останавливается сразу, а не через полминуты', async () => {
  const a = await agent(1);
  await a.until('heartbeat_failed');
  const { code, ms, out } = await a.stop();
  expect([code, out.includes('agent_stopped')]).toEqual([0, true]);
  expect(ms).toBeLessThan(2000);
}, 15_000);

it('база учётной системы молчит: агент выходит сам раньше, чем его убьют', async () => {
  const silent = createServer(() => undefined).listen(0, '127.0.0.1');
  await once(silent, 'listening');
  const connected = once(silent, 'connection');
  const a = await agent((silent.address() as AddressInfo).port);
  await connected;
  const { code, ms, out } = await a.stop();
  silent.close();
  expect([code, out.includes('"unfinished":true')]).toEqual([0, true]);
  expect(ms).toBeLessThan(10_000);
}, 20_000);

it('остановка посреди чтения: прочитанное лежит в очереди и уходит после запуска один раз, непрочитанное читается потом', async () => {
  const dir = tempDir();
  const pushed: Stream[] = [];
  let stop = new AbortController();
  const source = new FakeSource(() => []);
  source.read = async (sql) => {
    if (sql === 'calls.changed') stop.abort();
    return { rows: sql === 'calls.changed' ? [callRow(1)] : [{ external_id: 1, name: 'ЖЭУ-1' }], truncated: false };
  };
  const core = {
    push: async (stream: Stream, b: Batch) => { pushed.push(stream); return { received: b.items.length, created: 0, updated: 0, unchanged: 0, rejected: [] }; },
    heartbeat: async () => undefined,
  } as unknown as CoreClient;
  /** Каждый запуск видит только то, что лежит на диске. */
  const life = (): LoopDeps => ({
    connector: 'accounting', pack: { ...PACK, queries: PACK.queries.map((q) => ({ ...q, sql: q.id })) }, source, outbox: new Outbox(dir), cursors: new Cursors(dir),
    map: { timeZoneOffset: '+05:00' }, log: silentLogger, now: () => new Date('2026-12-11T11:00:00Z'), core, agentVersion: 'test',
    plans: [{ stream: 'calls', queryId: 'calls.changed', mode: 'incremental', everyMinutes: 5 }, { stream: 'units', queryId: 'units.all', mode: 'full', everyMinutes: 1440 }],
  });
  const first = life();
  await tick(first, startState(), stop.signal);
  expect([pushed, first.outbox.size()]).toEqual([[], 1]);
  stop = new AbortController();
  await tick(life(), startState(), stop.signal);
  expect(pushed).toEqual(['calls', 'units']);
});
