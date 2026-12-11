// Главный цикл: по плану читает потоки, отправляет очередь, сообщает ядру, что жив.
import type { CoreClient } from '../core/client.ts';
import type { StreamPlan } from './plan.ts';
import { readStream, type StreamDeps } from './read-stream.ts';
import { drain } from './sender.ts';

export interface LoopDeps extends StreamDeps {
  core: CoreClient;
  plans: StreamPlan[];
  agentVersion: string;
}

export interface TickState {
  sourceReachable: boolean;
  lastError: { code: string; at: string } | null;
}

function due(plan: StreamPlan, d: LoopDeps): boolean {
  const last = d.cursors.get(plan.stream).lastRunAt;
  if (!last) return true;
  return d.now().getTime() - new Date(last).getTime() >= plan.everyMinutes * 60_000;
}

function errorCode(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown };
  return String(e.code ?? e.name ?? 'error').slice(0, 64);
}

async function readDue(d: LoopDeps, state: TickState): Promise<void> {
  for (const plan of d.plans) {
    if (!due(plan, d)) continue;
    try {
      await readStream(plan, d);
      state.sourceReachable = true;
    } catch (err) {
      state.sourceReachable = false;
      state.lastError = { code: errorCode(err), at: d.now().toISOString() };
      d.log('stream_failed', { stream: plan.stream, code: state.lastError.code });
      return;
    }
  }
}

/** Один шаг цикла. Ошибка чтения не превращается в «данных нет»: метка не сдвигается, повтор на следующем шаге. */
export async function tick(d: LoopDeps, state: TickState): Promise<void> {
  await readDue(d, state);
  const res = await drain(d.outbox, d.core, d.log);
  try {
    await d.core.heartbeat({
      connector: d.connector,
      agentVersion: d.agentVersion,
      queryVersion: d.pack.version,
      sourceReachable: state.sourceReachable,
      queueLength: d.outbox.size(),
      lastError: state.lastError,
    });
  } catch (err) {
    d.log('heartbeat_failed', { code: errorCode(err), sent: res.sent });
  }
}
