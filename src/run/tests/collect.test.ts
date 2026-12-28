import { describe, expect, it } from 'vitest';
import { silentLogger } from '../../log.ts';
import { chunks, maxCursor, snapshotPeriod, toRecords } from '../collect.ts';

describe('разбор строк', () => {
  it('повтор ключа — остаётся последняя версия, неверные строки пропущены', () => {
    const recs = toRecords('units', [
      { external_id: 1, name: 'Старое' }, { external_id: 2, name: null }, { external_id: 1, name: 'Новое' },
    ], { timeZoneOffset: '+05:00', readAt: '2026-12-11T05:00:00Z' }, silentLogger);
    expect(recs).toEqual([{ externalId: '1', name: 'Новое', active: true }]);
  });
  it('метка: числа сравниваются как числа', () => {
    expect(maxCursor([{ cursor: 9 }, { cursor: 10 }], '8', false)).toBe('10');
    expect(maxCursor([], '8', false)).toBe('8');
  });
  it('метка: при обрезанном чтении порядок обязателен', () => {
    expect(() => maxCursor([{ cursor: 10 }, { cursor: 9 }], null, true)).toThrow(/отсортированы/);
  });
  it('снимок долгов — один месяц', () => {
    const d = new Date('2026-11-01T00:00:00Z');
    expect(snapshotPeriod([{ period: d }, { period: d }])).toBe('2026-11');
    expect(() => snapshotPeriod([{ period: d }, { period: new Date('2026-10-01T00:00:00Z') }])).toThrow();
  });
  it('пачки по размеру', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
