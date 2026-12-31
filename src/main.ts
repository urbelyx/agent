// Запуск агента: настройки → проверка списка запросов → цикл чтения и отправки.
import { setTimeout as sleep } from 'node:timers/promises';
import { STEK_OPTIONAL_PLAN, STEK_PLAN, STEK_REQUIRED_QUERIES } from '../connectors/stek/streams.ts';
import { loadConfig, readSecret } from './config.ts';
import { CoreClient } from './core/client.ts';
import { stdoutLogger as log } from './log.ts';
import { Cursors } from './run/cursors.ts';
import { startState, tick, type LoopDeps } from './run/loop.ts';
import { Outbox } from './run/outbox.ts';
import { findQuery, loadPack } from './sql/queries.ts';
import { MssqlSource } from './sql/mssql.ts';

const AGENT_VERSION = '0.4.0';
const TICK_MS = 30_000;

async function seedCursors(d: LoopDeps): Promise<void> {
  const streams = await d.core.state(d.connector).catch(() => []);
  for (const s of streams) {
    const local = d.cursors.get(s.stream);
    const incremental = d.plans.some((p) => p.stream === s.stream && p.mode === 'incremental');
    if (incremental && local.cursor === null && s.cursor) d.cursors.set(s.stream, { cursor: s.cursor, lastRunAt: null });
  }
}

function build(): LoopDeps {
  const cfg = loadConfig(process.env.URBELYX_AGENT_CONFIG ?? 'agent.config.json');
  const pack = loadPack(cfg.queriesFile, cfg.queriesSha256);
  const missing = STEK_REQUIRED_QUERIES.filter((id) => !findQuery(pack, id));
  if (missing.length > 0) throw new Error(`в файле запросов нет: ${missing.join(', ')}`);
  const core = new CoreClient(cfg.core.url, () => readSecret(cfg.core.keyFile));
  return {
    connector: cfg.connector,
    pack,
    source: new MssqlSource(cfg.source, () => readSecret(cfg.source.passwordFile)),
    outbox: new Outbox(cfg.stateDir),
    cursors: new Cursors(cfg.stateDir),
    map: { timeZoneOffset: cfg.source.timeZoneOffset },
    log,
    now: () => core.now(),
    core,
    plans: [...STEK_PLAN, ...STEK_OPTIONAL_PLAN.filter((p) => findQuery(pack, p.queryId))],
    agentVersion: AGENT_VERSION,
  };
}

/** Столько при остановке ждём начатого чтения или отправки. Docker через 10 секунд убивает. */
const FINISH_MS = 8000;

/** Просьба остановиться. Начатое не уложилось в срок — выходим: очередь и метки на диске целы, после запуска чтение повторится. */
function stopSignal(d: LoopDeps): AbortSignal {
  const stop = new AbortController();
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sig, () => {
      stop.abort();
      setTimeout(() => {
        d.log('agent_stopped', { unfinished: true });
        process.exit(0);
      }, FINISH_MS).unref();
    });
  }
  return stop.signal;
}

async function main(): Promise<void> {
  const d = build();
  const stop = stopSignal(d);
  log('agent_started', { connector: d.connector, queryVersion: d.pack.version, agentVersion: AGENT_VERSION });
  await seedCursors(d);
  const state = startState();
  while (!stop.aborted) {
    await tick(d, state, stop).catch((err: Error) => log('tick_failed', { code: err.name }));
    await sleep(TICK_MS, undefined, { signal: stop }).catch(() => undefined);
  }
  await d.source.close();
  log('agent_stopped');
  process.exit(0);
}

main().catch((err: Error) => {
  log('agent_failed', { message: err.message.slice(0, 300) });
  process.exit(1);
});
