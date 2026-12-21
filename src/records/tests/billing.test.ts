// Расчёты по счетам на выдуманных строках: оплаты, квитанции, приборы, показания, контакты.
import { describe, expect, it } from 'vitest';
import { silentLogger } from '../../log.ts';
import { Cursors } from '../../run/cursors.ts';
import { Outbox } from '../../run/outbox.ts';
import { readStream } from '../../run/read-stream.ts';
import { FakeSource, PACK, tempDir } from '../../tests/fakes.ts';
import type { Row } from '../../sql/source.ts';
import { contacts, meter, payment, reading, receipt } from '../billing.ts';
import { RowError } from '../values.ts';

const nov = new Date('2026-11-01T00:00:00Z');

describe('строки расчётов', () => {
  it('оплата: дата, сумма строкой, месяц, канал; отрицательная сумма допустима', () => {
    expect(payment({ external_id: 10, account_external_id: 5, paid_on: new Date('2026-11-05T00:00:00Z'), amount: 1500.1, period: nov, channel: ' Банк ' }))
      .toEqual({ externalId: '10', accountExternalId: '5', paidOn: '2026-11-05', amount: '1500.10', period: '2026-11', channel: 'Банк' });
    expect(payment({ external_id: 11, account_external_id: 5, paid_on: nov, amount: -35 }).amount).toBe('-35.00');
    expect(() => payment({ external_id: 12, account_external_id: 5, paid_on: null, amount: 1 })).toThrow(RowError);
  });

  it('квитанция: необязательные суммы и «к оплате»', () => {
    expect(receipt({ account_external_id: 5, opening_balance: 100, charged: 2100.5, paid: 1500, to_pay: 700.5, closing_balance: null }))
      .toEqual({ accountExternalId: '5', openingBalance: '100.00', charged: '2100.50', paid: '1500.00', toPay: '700.50', closingBalance: null });
  });

  it('прибор: даты, зоны, разрядность вне пределов — пусто', () => {
    expect(meter({ external_id: 7, account_external_id: 5, service: 'Х/вода', digits: 0, next_verification_on: new Date('2027-01-01T00:00:00Z'), tariffs: 2, active: 1 }))
      .toMatchObject({ externalId: '7', service: 'Х/вода', digits: null, nextVerificationOn: '2027-01-01', tariffs: 2, active: true });
  });

  it('показание: до 4 знаков, отрицательное показание — отказ, отрицательный расход — можно', () => {
    const r = reading({ external_id: 1, meter_external_id: 7, account_external_id: 5, read_on: nov, period: nov, value: 125.25, consumption: -4.75, input_type: 8, tariff: 1 });
    expect(r).toEqual({ externalId: '1', meterExternalId: '7', accountExternalId: '5', readOn: '2026-11-01', period: '2026-11', value: '125.25', consumption: '-4.75', inputType: '8', tariff: 1 });
    expect(reading({ external_id: 2, meter_external_id: 7, account_external_id: 5, read_on: nov, value: 100 }).value).toBe('100');
    expect(() => reading({ external_id: 3, meter_external_id: 7, account_external_id: 5, read_on: nov, value: -1 })).toThrow(RowError);
  });

  it('контакты: строки по телефону собираются в счёт, повторы и мусор отбрасываются, вид unknown → other', () => {
    const skipped: string[] = [];
    const rows: Row[] = [
      { account_external_id: 5, payer_name: 'Тестов Т.Т.', phone: '79000000001', phone_kind: 'mobile', payer_deceased: 0 },
      { account_external_id: 5, payer_name: 'Тестов Т.Т.', phone: '79000000001', phone_kind: 'mobile', payer_deceased: 0 },
      { account_external_id: 5, payer_name: 'Тестов Т.Т.', phone: '79000000002', phone_kind: 'unknown', payer_deceased: 0 },
      { account_external_id: 6, payer_name: 'Пробная П.П.', phone: '12', phone_kind: 'mobile', payer_deceased: 1 },
      { account_external_id: null, phone: '79000000003' },
    ];
    expect(contacts(rows, (_r, reason) => skipped.push(reason))).toEqual([
      { accountExternalId: '5', payerName: 'Тестов Т.Т.', payerDeceased: false, phones: [
        { number: '79000000001', kind: 'mobile', actualizedOn: null }, { number: '79000000002', kind: 'other', actualizedOn: null }] },
      { accountExternalId: '6', payerName: 'Пробная П.П.', payerDeceased: true, phones: [] },
    ]);
    expect(skipped).toEqual(['пусто: account_external_id']);
  });
});

describe('чтение потоков расчётов', () => {
  const deps = (rows: Row[]) => {
    const dir = tempDir();
    return {
      connector: 'accounting', pack: PACK, source: new FakeSource(() => rows), outbox: new Outbox(dir), cursors: new Cursors(dir),
      map: { timeZoneOffset: '+05:00' }, log: silentLogger, now: () => new Date('2026-12-11T05:00:00Z'),
    };
  };

  it('квитанции — снимок месяца с period и complete', async () => {
    const d = deps([{ account_external_id: 5, period: nov, to_pay: 10 }, { account_external_id: 6, period: nov, to_pay: 20 }]);
    await readStream({ stream: 'receipts', queryId: 'receipts.last_month', mode: 'snapshot', everyMinutes: 5 }, d);
    expect(d.outbox.peek()?.batch).toMatchObject({ period: '2026-11', complete: true, full: true, fullEnd: true, items: [{ toPay: '10.00' }, { toPay: '20.00' }] });
    expect(d.outbox.peek()?.stream).toBe('receipts');
  });

  it('контакты — полный список, одна запись на счёт', async () => {
    const d = deps([{ account_external_id: 5, phone: '79000000001', phone_kind: 'mobile' }, { account_external_id: 5, phone: '79000000002', phone_kind: 'mobile' }]);
    await readStream({ stream: 'contacts', queryId: 'contacts.all', mode: 'full', everyMinutes: 5 }, d);
    const b = d.outbox.peek()!.batch;
    expect(b.items).toHaveLength(1);
    expect(b).toMatchObject({ full: true, fullEnd: true });
  });

  it('показания — по курсору', async () => {
    const d = deps([1, 2].map((i) => ({ external_id: i, cursor: i, meter_external_id: 7, account_external_id: 5, read_on: nov, value: i })));
    await readStream({ stream: 'readings', queryId: 'readings.changed', mode: 'incremental', everyMinutes: 5 }, d);
    expect(d.outbox.peek()?.batch.cursor).toBe('2');
  });
});
