// Строки расчётов → записи общего языка: оплаты, квитанции, приборы, показания, контакты.
// Контакты приходят строкой на каждый телефон: здесь они собираются в одну запись на счёт.
import type { Contact, ContactPhone, Meter, Payment, Reading, Receipt } from '../core/records.ts';
import type { Row } from '../sql/source.ts';
import { bool, int, localDate, money, period, reqStr, RowError, str } from './values.ts';

const optPeriod = (v: unknown) => (v === null || v === undefined ? null : period(v));
const optMoney = (v: unknown, f: string) => (v === null || v === undefined ? null : money(v, f));

/** Показание/расход: до 4 знаков после запятой, без лишних нулей в хвосте не нуждается — ядро хранит numeric. */
function decimal(v: unknown, field: string, signed: boolean): string {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || Math.abs(n) >= 1e12 || (!signed && n < 0)) throw new RowError(`не число: ${field}`);
  return n.toFixed(4).replace(/\.?0+$/, '') || '0';
}

export function payment(r: Row): Payment {
  const paidOn = localDate(r.paid_on);
  if (!paidOn) throw new RowError('пусто: paid_on');
  return {
    externalId: reqStr(r.external_id, 64, 'external_id'),
    accountExternalId: reqStr(r.account_external_id, 64, 'account_external_id'),
    paidOn,
    amount: money(r.amount, 'amount'),
    period: optPeriod(r.period),
    channel: str(r.channel, 100),
  };
}

export function receipt(r: Row): Receipt {
  return {
    accountExternalId: reqStr(r.account_external_id, 64, 'account_external_id'),
    openingBalance: optMoney(r.opening_balance, 'opening_balance'),
    charged: optMoney(r.charged, 'charged'),
    paid: optMoney(r.paid, 'paid'),
    toPay: money(r.to_pay, 'to_pay'),
    closingBalance: optMoney(r.closing_balance, 'closing_balance'),
  };
}

export function meter(r: Row): Meter {
  return {
    externalId: reqStr(r.external_id, 64, 'external_id'),
    accountExternalId: reqStr(r.account_external_id, 64, 'account_external_id'),
    service: str(r.service, 100) ?? 'Прибор учёта',
    serialNumber: str(r.serial_number, 50),
    digits: int(r.digits, 1, 12),
    installedOn: localDate(r.installed_on),
    verifiedOn: localDate(r.verified_on),
    nextVerificationOn: localDate(r.next_verification_on),
    tariffs: int(r.tariffs, 1, 3),
    active: bool(r.active, true),
  };
}

export function reading(r: Row): Reading {
  const readOn = localDate(r.read_on);
  if (!readOn) throw new RowError('пусто: read_on');
  return {
    externalId: reqStr(r.external_id, 64, 'external_id'),
    meterExternalId: reqStr(r.meter_external_id, 64, 'meter_external_id'),
    accountExternalId: reqStr(r.account_external_id, 64, 'account_external_id'),
    readOn,
    period: optPeriod(r.period),
    value: decimal(r.value, 'value', false),
    consumption: r.consumption === null || r.consumption === undefined ? null : decimal(r.consumption, 'consumption', true),
    inputType: str(r.input_type, 16),
    tariff: int(r.tariff, 0, 2),
  };
}

const KINDS: Record<string, ContactPhone['kind']> = { mobile: 'mobile', landline: 'landline' };

function phone(r: Row): ContactPhone | null {
  const digits = String(r.phone ?? '').replace(/\D/g, '');
  if (digits.length < 5 || digits.length > 15) return null;
  return { number: digits, kind: KINDS[String(r.phone_kind ?? '')] ?? 'other', actualizedOn: localDate(r.actualized_on) };
}

/** Строки «счёт + телефон» → по записи на счёт, до 10 разных номеров. */
export function contacts(rows: Row[], skip: (row: Row, reason: string) => void): Contact[] {
  const out = new Map<string, Contact>();
  for (const r of rows) {
    const key = str(r.account_external_id, 64);
    if (!key) {
      skip(r, 'пусто: account_external_id');
      continue;
    }
    const c = out.get(key) ?? { accountExternalId: key, payerName: str(r.payer_name, 100), payerDeceased: bool(r.payer_deceased, false), phones: [] };
    const p = phone(r);
    if (p && c.phones.length < 10 && !c.phones.some((x) => x.number === p.number)) c.phones.push(p);
    out.set(key, c);
  }
  return [...out.values()];
}
