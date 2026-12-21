// План чтения учётной системы ИРКЦ (от разработчика СТЭК). Только какие потоки и как часто.
// Сами запросы — в файле на месте (queriesFile), не в репозитории.
import type { StreamPlan } from '../../src/run/plan.ts';

const NIGHT = { fromHour: 2, toHour: 5 };

export const STEK_PLAN: StreamPlan[] = [
  { stream: 'units', queryId: 'units.all', mode: 'full', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'houses', queryId: 'houses.all', mode: 'full', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'accounts', queryId: 'accounts.all', mode: 'full', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'debts', queryId: 'debts.snapshot', mode: 'snapshot', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'calls', queryId: 'calls.changed', mode: 'incremental', everyMinutes: 5 },
];

/**
 * Расчёты по лицевым счетам (договор 0.29.0). Читаются, только если запрос есть в файле на месте:
 * старый файл запросов без них агент принимает как раньше.
 */
export const STEK_OPTIONAL_PLAN: StreamPlan[] = [
  { stream: 'meters', queryId: 'meters.all', mode: 'full', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'contacts', queryId: 'contacts.all', mode: 'full', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'receipts', queryId: 'receipts.last_month', mode: 'snapshot', everyMinutes: 24 * 60, window: NIGHT },
  { stream: 'payments', queryId: 'payments.changed', mode: 'incremental', everyMinutes: 15 },
  { stream: 'readings', queryId: 'readings.changed', mode: 'incremental', everyMinutes: 15 },
];

/** Запросы, без которых план не работает. Проверяется при запуске. */
export const STEK_REQUIRED_QUERIES = STEK_PLAN.map((p) => p.queryId);
