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

/** Запросы, без которых план не работает. Проверяется при запуске. */
export const STEK_REQUIRED_QUERIES = STEK_PLAN.map((p) => p.queryId);
