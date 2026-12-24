import { describe, expect, it } from 'vitest';
import { CoreClient } from '../client.ts';

const HERE = Date.parse('2026-12-11T05:00:00Z');

/** Ядро отвечает с такими заголовками Date по очереди; null — заголовка нет. */
function client(dates: (string | null)[]) {
  const fetchFn = (async () => {
    const date = dates.shift();
    return new Response('{}', { headers: date ? { date: new Date(date).toUTCString() } : {} });
  }) as unknown as typeof fetch;
  return new CoreClient('http://core.test', () => 'test-key', fetchFn, () => HERE);
}
const now = (c: CoreClient) => c.now().toISOString().slice(0, 19);

describe('время по часам ядра', () => {
  it('часы агента отстали или ушли вперёд — после ответа ядра живём по его часам', async () => {
    const c = client(['2026-12-11T08:00:00Z', null, '2026-12-11T04:00:00Z']);
    expect(now(c)).toBe('2026-12-11T05:00:00');
    await c.state('accounting');
    expect(now(c)).toBe('2026-12-11T08:00:00');
    await c.state('accounting');
    expect(now(c), 'ответ без времени прежней поправки не снимает').toBe('2026-12-11T08:00:00');
    await c.state('accounting');
    expect(now(c)).toBe('2026-12-11T04:00:00');
  });

  it('разница меньше минуты — это дорога и округление, часы не трогаем', async () => {
    const c = client(['2026-12-11T04:59:20Z']);
    await c.state('accounting');
    expect(now(c)).toBe('2026-12-11T05:00:00');
  });
});
