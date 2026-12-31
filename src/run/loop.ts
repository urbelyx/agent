// Главный цикл: по плану читает потоки, отправляет очередь, сообщает ядру, что жив.
import type { CoreClient } from '../core/client.ts';
import type { Stream } from '../core/records.ts';
import { UnreachableError } from '../sql/source.ts';
import type { StreamPlan } from './plan.ts';
import { readStream, type StreamDeps } from './read-stream.ts';
import { isDue } from './schedule.ts';
import { drain } from './sender.ts';

export interface LoopDeps extends StreamDeps {
  core: CoreClient;
  plans: StreamPlan[];
  agentVersion: string;
}

export interface TickState {
  /** Есть ли связь с внешней системой и читаются ли звонки: по последней попытке. */
  online: boolean;
  callsRead: boolean;
  lastError: { code: string; at: string } | null;
  /** Когда поток последний раз не прочитался. */
  failedAt: Partial<Record<Stream, number>>;
}

export const startState = (): TickState => ({ online: true, callsRead: true, lastError: null, failedAt: {} });

const REST_MS = 10 * 60_000;
const never = (plan: StreamPlan, d: LoopDeps) => d.cursors.get(plan.stream).lastRunAt === null;

/** Тяжёлый список, который только что не прочитался, отдыхает: чужую базу не мучаем, а остальные списки успевают за ночь. */
function resting(plan: StreamPlan, d: LoopDeps, state: TickState): boolean {
  const failed = state.failedAt[plan.stream];
  return plan.window !== undefined && failed !== undefined && Math.abs(d.now().getTime() - failed) < REST_MS;
}

/**
 * Что читать в этом круге. Ни разу не читанное — первым и как в плане: при установке дома нужны раньше звонков.
 * Дальше сначала частое, а ночные списки по одному за круг: звонки не ждут, пока прочитается и уйдёт вся ночная выгрузка.
 */
function due(d: LoopDeps, state: TickState): StreamPlan[] {
  const now = d.plans.filter((p) => !resting(p, d, state) && isDue(p, d.cursors.get(p.stream).lastRunAt, d.now(), d.map.timeZoneOffset));
  const often = now.filter((p) => !never(p, d) && !p.window);
  const nightly = now.filter((p) => !never(p, d) && p.window);
  return [...now.filter((p) => never(p, d)), ...often, ...nightly.slice(0, 1)];
}

function errorCode(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown };
  return String(e.code ?? e.name ?? 'error').slice(0, 64);
}

/** Сбой одного запроса остальным не мешает; нет связи — остальные и не пробуем. */
async function readDue(d: LoopDeps, state: TickState, stop?: AbortSignal): Promise<void> {
  for (const plan of due(d, state)) {
    if (stop?.aborted) return;
    try {
      await readStream(plan, d);
      state.online = true;
      if (plan.stream === 'calls') state.callsRead = true;
    } catch (err) {
      state.online = !(err instanceof UnreachableError);
      state.failedAt[plan.stream] = d.now().getTime();
      if (plan.stream === 'calls') state.callsRead = false;
      state.lastError = { code: errorCode(err), at: d.now().toISOString() };
      d.log('stream_failed', { stream: plan.stream, code: state.lastError.code });
      if (!state.online) return;
    }
  }
}

/**
 * Один шаг цикла. Ошибка чтения не превращается в «данных нет»: метка не сдвигается, повтор на следующем шаге.
 * Остановка — между чтениями и между пачками: прочитанное лежит в очереди на диске и уйдёт после запуска.
 */
export async function tick(d: LoopDeps, state: TickState, stop?: AbortSignal): Promise<void> {
  await readDue(d, state, stop);
  const res = await drain(d.outbox, d.core, d.log, stop);
  if (stop?.aborted) return;
  if (res.problem) state.lastError = { code: res.problem, at: d.now().toISOString() };
  try {
    await d.core.heartbeat({
      connector: d.connector,
      agentVersion: d.agentVersion,
      queryVersion: d.pack.version,
      // Для людей важны звонки: не читаются они — источник недоступен, даже если остальное читается.
      sourceReachable: state.online && state.callsRead,
      queueLength: d.outbox.size(),
      lastError: state.lastError,
    });
  } catch (err) {
    d.log('heartbeat_failed', { code: errorCode(err), sent: res.sent });
  }
}
