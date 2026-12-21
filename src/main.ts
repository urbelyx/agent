// Запуск агента: настройки → проверка списка запросов → цикл чтения и отправки.
import { setTimeout as sleep } from 'node:timers/promises';
import { STEK_OPTIONAL_PLAN, STEK_PLAN, STEK_REQUIRED_QUERIES } from '../connectors/stek/streams.ts';
import { loadConfig, readSecret } from './config.ts';
import { CoreClient } from './core/client.ts';
import { stdoutLogger as log } from './log.ts';
import { Cursors } from './run/cursors.ts';
import { tick, type LoopDeps, type TickState } from './run/loop.ts';
import { Outbox } from './run/outbox.ts';
import { findQuery, loadPack } from './sql/queries.ts';
import { MssqlSource } from './sql/mssql.ts';

const AGENT_VERSION = '0.3.0';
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
  return {
    connector: cfg.connector,
    pack,
    source: new MssqlSource(cfg.source, () => readSecret(cfg.source.passwordFile)),
    outbox: new Outbox(cfg.stateDir),
    cursors: new Cursors(cfg.stateDir),
    map: { timeZoneOffset: cfg.source.timeZoneOffset },
    log,
    now: () => new Date(),
    core: new CoreClient(cfg.core.url, () => readSecret(cfg.core.keyFile)),
    plans: [...STEK_PLAN, ...STEK_OPTIONAL_PLAN.filter((p) => findQuery(pack, p.queryId))],
    agentVersion: AGENT_VERSION,
  };
}

async function main(): Promise<void> {
  const d = build();
  log('agent_started', { connector: d.connector, queryVersion: d.pack.version, agentVersion: AGENT_VERSION });
  await seedCursors(d);
  const state: TickState = { sourceReachable: true, lastError: null };
  let stop = false;
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stop = true; });
  while (!stop) {
    await tick(d, state).catch((err: Error) => log('tick_failed', { code: err.name }));
    await sleep(TICK_MS);
  }
  await d.source.close();
  log('agent_stopped');
}

main().catch((err: Error) => {
  log('agent_failed', { message: err.message.slice(0, 300) });
  process.exit(1);
});
