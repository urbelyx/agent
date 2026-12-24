import { describe, expect, it } from 'vitest';
import { callRow } from '../../tests/fakes.ts';
import { mapRow } from '../map.ts';
import { RowError } from '../values.ts';

const o = { timeZoneOffset: '+05:00', readAt: '2026-12-01T04:35:00.000Z' };

describe('строка → запись общего языка', () => {
  it('дом: числа и ключи строками, неверные значения → пусто', () => {
    const h = mapRow('houses', {
      external_id: 1202, unit_external_id: 7, address_text: '  ул. Лесная,   д. 7 ', house_number: '7',
      floors: 5, entrances: 0, built_year: 1975, fias_id: 'не код', active: 1,
    }, o);
    expect(h).toMatchObject({
      externalId: '1202', unitExternalId: '7', address: { text: 'ул. Лесная, д. 7', number: '7', street: null },
      floors: 5, entrances: null, builtYear: 1975, fiasId: null, active: true,
    });
  });
  it('счёт: дата без времени', () => {
    const a = mapRow('accounts', { external_id: 5, number: '000123', house_external_id: 1202,
      opened_on: new Date('2020-03-01T00:00:00Z'), closed_on: null, active: 0 }, o);
    expect(a).toMatchObject({ number: '000123', houseExternalId: '1202', openedOn: '2020-03-01', closedOn: null, active: false });
  });
  it('долг: сумма строкой с копейками', () => {
    expect(mapRow('debts', { account_external_id: 5, amount: 1234.5 }, o)).toEqual({
      accountExternalId: '5', amount: '1234.50', overdueMonths: null,
    });
    expect(() => mapRow('debts', { account_external_id: 5, amount: 'много' }, o)).toThrow(RowError);
    expect(mapRow('debts', { account_external_id: 6, amount: 10, overdue_months: 4, power_off_since: '2026-09-15' }, o)).toEqual({
      accountExternalId: '6', amount: '10.00', overdueMonths: 4, powerOffSince: '2026-09-15',
    });
  });
  it('обращение: местное время получает пояс организации', () => {
    const c = mapRow('calls', callRow(10, { external_due_at: new Date('2026-12-04T09:30:00Z') }), o);
    expect(c).toMatchObject({
      externalId: '10', receivedAt: '2026-12-01T09:30:00+05:00', externalDueAt: '2026-12-04T09:30:00+05:00',
      topicCode: 'ТЕЧЬ', state: 'open', applicantPhone: null,
    });
  });
  it('звонок не теряется ни при каких пропусках: его разберёт диспетчер', () => {
    const c = mapRow('calls', callRow(11, { topic_code: null, address_text: ' ', received_at: null, state: 'Завершено' }), o);
    expect(c).toMatchObject({
      externalId: '11', topicCode: 'Тема не указана', address: { text: 'Адрес не указан' }, receivedAt: o.readAt, state: 'open', externalStateCode: 'Завершено',
    });
    const long = mapRow('calls', callRow(12, { topic_code: 'т'.repeat(80), address_text: 'а'.repeat(400) }), o) as { topicCode: string; address: { text: string } };
    expect([long.topicCode.length, long.address.text.length]).toEqual([64, 300]);
    expect(mapRow('calls', callRow(14, { text: 'Пахнет\u0000газом' }), o)).toMatchObject({ text: 'Пахнет газом' });
  });
  it('строка звонка без номера — сломанный запрос: чтение останавливается, а не пропускает её молча', () => {
    const broken = () => mapRow('calls', callRow(13, { external_id: null }), o);
    expect(broken).toThrow(/external_id/);
    expect(broken).not.toThrow(RowError);
  });
  it('пустой ключ отклоняется', () => {
    expect(() => mapRow('units', { external_id: null, name: 'ЖЭУ-1' }, o)).toThrow(/external_id/);
  });
});
