// Связь с ядром: только исходящие запросы агента. Вход — ключом организации (роль agent).
import type { Batch, BatchResult, Heartbeat, Stream, StreamState } from './records.ts';
import { STREAM_PATHS } from './records.ts';

export type FetchFn = typeof fetch;

/** Ошибка, после которой стоит повторить позже (нет связи, ядро перегружено). */
export class RetryableError extends Error {
  /** Ответ ядра; 0 — до него не дошло вовсе. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
/** Ядро отказалось принять (неверные данные, нет права) — повтор не поможет. */
export class RefusedError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Разница часов до минуты ни на что не влияет: заголовок Date идёт с точностью до секунды, а ответ бывает долгим. */
const SAME_CLOCK_MS = 60_000;

export class CoreClient {
  private readonly url: string;
  private readonly key: () => string;
  private readonly fetchFn: FetchFn;
  private readonly clock: () => number;
  /** На сколько часы ядра впереди наших. */
  private ahead = 0;

  constructor(url: string, key: () => string, fetchFn: FetchFn = fetch, clock: () => number = Date.now) {
    this.url = url;
    this.key = key;
    this.fetchFn = fetchFn;
    this.clock = clock;
  }

  /**
   * Время по часам ядра. По времени чтения ядро решает, какие сведения новее и не встали ли звонки: со сбитыми часами агента исправления
   * звонка пропадали бы как устаревшие. До первого ответа ядра — свои часы.
   */
  now(): Date {
    return new Date(this.clock() + this.ahead);
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.url}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.key()}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new RetryableError(0, `нет связи с ядром: ${(err as Error).name}`);
    }
    const ahead = Date.parse(res.headers.get('date') ?? '') - this.clock();
    if (!Number.isNaN(ahead)) this.ahead = Math.abs(ahead) < SAME_CLOCK_MS ? 0 : ahead;
    if (res.status >= 500 || res.status === 429 || res.status === 408) {
      throw new RetryableError(res.status, `ядро ответило ${res.status}`);
    }
    if (res.status >= 400) {
      const err = (await res.json().catch(() => ({}))) as { code?: string };
      throw new RefusedError(res.status, `ядро отказало ${res.status} ${err.code ?? ''}`.trim());
    }
    return res.status === 204 ? null : res.json();
  }

  push(stream: Stream, batch: Batch): Promise<BatchResult> {
    return this.call('POST', STREAM_PATHS[stream], batch) as Promise<BatchResult>;
  }

  heartbeat(h: Heartbeat): Promise<unknown> {
    return this.call('POST', '/integration/heartbeat', h);
  }

  async state(connector: string): Promise<StreamState[]> {
    const res = (await this.call('GET', `/integration/state?connector=${encodeURIComponent(connector)}`)) as {
      streams?: StreamState[];
    };
    return res.streams ?? [];
  }
}
