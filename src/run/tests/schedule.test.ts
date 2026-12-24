import { describe, expect, it } from 'vitest';
import type { StreamPlan } from '../plan.ts';
import { isDue, localHour } from '../schedule.ts';

const daily: StreamPlan = { stream: 'debts', queryId: 'q', mode: 'snapshot', everyMinutes: 1440, window: { fromHour: 2, toHour: 5 } };
const fast: StreamPlan = { stream: 'calls', queryId: 'q', mode: 'incremental', everyMinutes: 5 };
const at = (iso: string) => new Date(iso);
const off = '+05:00';

describe('расписание', () => {
  it('местный час', () => {
    expect(localHour(at('2026-12-11T21:30:00Z'), off)).toBe(2);
  });
  it('первый раз — сразу, даже днём', () => {
    expect(isDue(daily, null, at('2026-12-11T11:00:00Z'), off)).toBe(true);
  });
  it('суточное днём не читается, ночью — читается', () => {
    const last = '2026-12-11T11:00:00Z';
    expect(isDue(daily, last, at('2026-12-11T15:00:00Z'), off)).toBe(false);
    expect(isDue(daily, last, at('2026-12-11T21:30:00Z'), off)).toBe(true);
  });
  it('внутри одной ночи — один раз', () => {
    expect(isDue(daily, '2026-12-11T21:01:00Z', at('2026-12-11T23:30:00Z'), off)).toBe(false);
  });
  it('часы перевели назад — читаем, а не ждём, пока они догонят', () => {
    expect(isDue(fast, '2026-12-11T10:00:00Z', at('2026-12-11T07:00:00Z'), off)).toBe(true);
    expect(isDue(daily, '2026-12-12T01:00:00Z', at('2026-12-11T21:30:00Z'), off)).toBe(true);
  });
  it('частый поток — по интервалу', () => {
    expect(isDue(fast, '2026-12-11T10:00:00Z', at('2026-12-11T10:04:00Z'), off)).toBe(false);
    expect(isDue(fast, '2026-12-11T10:00:00Z', at('2026-12-11T10:05:00Z'), off)).toBe(true);
  });
});
