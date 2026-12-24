// Когда пора читать поток. Первый раз — сразу после установки; дальше — по интервалу,
// а поток с ночным окном — только внутри окна по местному времени организации.
import type { StreamPlan } from './plan.ts';

function offsetMinutes(offset: string): number {
  const sign = offset.startsWith('-') ? -1 : 1;
  const [h, m] = offset.slice(1).split(':').map(Number);
  return sign * ((h ?? 0) * 60 + (m ?? 0));
}

export function localHour(now: Date, offset: string): number {
  return new Date(now.getTime() + offsetMinutes(offset) * 60_000).getUTCHours();
}

function inWindow(hour: number, w: { fromHour: number; toHour: number }): boolean {
  return w.fromHour <= w.toHour ? hour >= w.fromHour && hour < w.toHour : hour >= w.fromHour || hour < w.toHour;
}

export function isDue(plan: StreamPlan, lastRunAt: string | null, now: Date, offset: string): boolean {
  if (!lastRunAt) return true;
  const passed = now.getTime() - new Date(lastRunAt).getTime();
  // Прошлое чтение «в будущем» — часы перевели назад. Ждать, пока они догонят, нельзя: звонки стояли бы часами.
  if (!plan.window) return passed < 0 || passed >= plan.everyMinutes * 60_000;
  const span = (plan.window.toHour - plan.window.fromHour + 24) % 24 || 24;
  // Один раз за окно: после чтения в эту ночь следующее — не раньше, чем окно закончится.
  return inWindow(localHour(now, offset), plan.window) && (passed < 0 || passed >= span * 3_600_000);
}
