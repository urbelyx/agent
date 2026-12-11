// План чтения учётной системы ИРКЦ (от разработчика СТЭК). Только какие потоки и как часто.
// Сами запросы — в файле на месте (queriesFile), не в репозитории.
import type { StreamPlan } from '../../src/run/plan.ts';

export const STEK_PLAN: StreamPlan[] = [
  { stream: 'units', queryId: 'units.all', mode: 'full', everyMinutes: 24 * 60 },
  { stream: 'houses', queryId: 'houses.all', mode: 'full', everyMinutes: 24 * 60 },
  { stream: 'accounts', queryId: 'accounts.all', mode: 'full', everyMinutes: 24 * 60 },
  { stream: 'debts', queryId: 'debts.snapshot', mode: 'snapshot', everyMinutes: 24 * 60 },
  { stream: 'calls', queryId: 'calls.changed', mode: 'incremental', everyMinutes: 5 },
];

/** Запросы, без которых план не работает. Проверяется при запуске. */
export const STEK_REQUIRED_QUERIES = STEK_PLAN.map((p) => p.queryId);
