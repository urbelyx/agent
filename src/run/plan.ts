// Что и как часто читает подключение. Сам план — в connectors/<вид>/streams.ts.
import type { Stream } from '../core/records.ts';

/**
 * full — полный список потока (ядро пометит неактивными тех, кого в нём нет);
 * snapshot — снимок на месяц (долги), столбец period обязателен;
 * incremental — только изменения после метки; запрос отдаёт столбец cursor и сортирует по нему.
 */
export type StreamMode = 'full' | 'snapshot' | 'incremental';

export interface StreamPlan {
  stream: Stream;
  queryId: string;
  mode: StreamMode;
  everyMinutes: number;
  /** Ночное окно по местному времени [с, до) в часах: тяжёлые суточные чтения не в рабочее время. */
  window?: { fromHour: number; toHour: number };
}

export const BATCH_SIZE = 500;
