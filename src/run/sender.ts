// Отправка очереди в ядро по порядку. Нет связи — остановиться и повторить позже.
import { CoreClient, RefusedError, RetryableError } from '../core/client.ts';
import type { Logger } from '../log.ts';
import type { Outbox } from './outbox.ts';

export interface DrainResult {
  sent: number;
  stoppedBy: 'empty' | 'retry';
}

export async function drain(outbox: Outbox, core: CoreClient, log: Logger, limit = 1000): Promise<DrainResult> {
  let sent = 0;
  for (let i = 0; i < limit; i += 1) {
    const item = outbox.peek();
    if (!item) return { sent, stoppedBy: 'empty' };
    try {
      const res = await core.push(item.stream, item.batch);
      for (const r of res.rejected) log('record_rejected', { stream: item.stream, key: r.externalId, code: r.code });
      log('batch_sent', { stream: item.stream, received: res.received, created: res.created, updated: res.updated });
      outbox.ack(item);
      sent += 1;
    } catch (err) {
      if (err instanceof RetryableError) {
        log('send_retry_later', { stream: item.stream, reason: err.message });
        return { sent, stoppedBy: 'retry' };
      }
      if (err instanceof RefusedError) {
        log('batch_refused', { stream: item.stream, status: err.status, file: item.file });
        outbox.reject(item);
        continue;
      }
      throw err;
    }
  }
  return { sent, stoppedBy: 'empty' };
}
