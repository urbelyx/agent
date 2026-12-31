// Отправка очереди в ядро по порядку. Нет связи — остановиться и повторить позже.
import { CoreClient, RefusedError, RetryableError } from '../core/client.ts';
import type { Stream } from '../core/records.ts';
import type { Logger } from '../log.ts';
import type { Outbox, QueueItem } from './outbox.ts';

export interface DrainResult {
  sent: number;
  /** Что и почему осталось в очереди, например «calls_403». */
  problem: string | null;
}

/** Полный список завтра придёт снова, а изменения (звонки, оплаты, показания) — нет: метка чтения уже ушла дальше. */
const repeats = (item: QueueItem) => item.batch.full !== undefined;

/**
 * Порядок строгий внутри потока. Застрял один поток — остальные идут: звонки не должны ждать ночной снимок, на котором ядро падает.
 * Изменения не выбрасываем, даже если ядро отказалось их принять: лежат в очереди, пока причину не устранят.
 */
export async function drain(outbox: Outbox, core: CoreClient, log: Logger, stop?: AbortSignal): Promise<DrainResult> {
  const stuck = new Set<Stream>();
  let problem: string | null = null;
  let sent = 0;
  for (const item of outbox.items()) {
    if (stop?.aborted) break;
    if (stuck.has(item.stream)) continue;
    try {
      const res = await core.push(item.stream, item.batch);
      for (const r of res.rejected) log('record_rejected', { stream: item.stream, key: r.externalId, code: r.code });
      log('batch_sent', { stream: item.stream, received: res.received, created: res.created, updated: res.updated });
      outbox.ack(item);
      sent += 1;
    } catch (err) {
      if (err instanceof RefusedError) {
        log('batch_refused', { stream: item.stream, status: err.status, file: item.file, kept: !repeats(item) });
        if (repeats(item)) {
          outbox.reject(item);
          continue;
        }
      } else if (err instanceof RetryableError) log('send_retry_later', { stream: item.stream, reason: err.message });
      else throw err;
      problem ??= `${item.stream}_${err.status}`;
      if (err.status === 0) break;
      stuck.add(item.stream);
    }
  }
  return { sent, problem };
}
