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

export class CoreClient {
  private readonly url: string;
  private readonly key: () => string;
  private readonly fetchFn: FetchFn;

  constructor(url: string, key: () => string, fetchFn: FetchFn = fetch) {
    this.url = url;
    this.key = key;
    this.fetchFn = fetchFn;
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
