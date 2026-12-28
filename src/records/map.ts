// Строка внешней базы → запись общего языка. Запрос обязан назвать столбцы именами ниже
// (например, `SELECT ... AS external_id`): так код агента не знает внутренних имён чужой базы.
import type { Account, AnyRecord, Call, CallState, Debt, House, Stream, Unit } from '../core/records.ts';
import type { Row } from '../sql/source.ts';
import { meter, payment, reading, receipt } from './billing.ts';
import { bool, int, localDate, localDateTime, money, reqStr, RowError, str, uuid } from './values.ts';

export interface MapOptions {
  timeZoneOffset: string;
  /** Когда прочитали внешнюю систему. */
  readAt: string;
}

const CALL_STATES: CallState[] = ['open', 'transferred', 'dispatcher_closed', 'finished', 'cancelled'];

function unit(r: Row): Unit {
  return { externalId: reqStr(r.external_id, 64, 'external_id'), name: reqStr(r.name, 200, 'name'), active: bool(r.active, true) };
}

function house(r: Row): House {
  return {
    externalId: reqStr(r.external_id, 64, 'external_id'),
    unitExternalId: str(r.unit_external_id, 64),
    address: {
      text: reqStr(r.address_text, 300, 'address_text'),
      settlement: str(r.settlement, 100),
      street: str(r.street, 150),
      number: str(r.house_number, 20),
    },
    fiasId: uuid(r.fias_id),
    floors: int(r.floors, 1, 200),
    entrances: int(r.entrances, 1, 100),
    builtYear: int(r.built_year, 1800, 2100),
    active: bool(r.active, true),
  };
}

function account(r: Row): Account {
  return {
    externalId: reqStr(r.external_id, 64, 'external_id'),
    number: reqStr(r.number, 32, 'number'),
    houseExternalId: reqStr(r.house_external_id, 64, 'house_external_id'),
    premise: str(r.premise, 50),
    entrance: str(r.entrance, 20),
    floor: str(r.floor, 10),
    openedOn: localDate(r.opened_on),
    closedOn: localDate(r.closed_on),
    active: bool(r.active, true),
  };
}

function debt(r: Row): Debt {
  return {
    accountExternalId: reqStr(r.account_external_id, 64, 'account_external_id'),
    amount: money(r.amount, 'amount'),
    overdueMonths: int(r.overdue_months, 0, 600),
    ...('power_off_since' in r ? { powerOffSince: localDate(r.power_off_since) } : {}),
  };
}

/**
 * Звонок не отбрасываем ни при каких пропусках: без темы, без адреса или с незнакомым состоянием его разберёт диспетчер, а потерянный
 * не разберёт никто. Строка без номера — это уже сломанный запрос, и чтение останавливается.
 */
function call(r: Row, o: MapOptions): Call {
  const externalId = str(r.external_id, 64);
  if (!externalId) throw new Error('запрос звонков отдал строку без external_id');
  const state = str(r.state, 32);
  const known = CALL_STATES.find((s) => s === state);
  return {
    externalId,
    receivedAt: localDateTime(r.received_at, o.timeZoneOffset) ?? o.readAt,
    topicCode: str(r.topic_code, 64) ?? 'Тема не указана',
    topicText: str(r.topic_text, 200),
    text: str(r.text, 2000),
    address: {
      text: str(r.address_text, 300) ?? 'Адрес не указан',
      houseExternalId: str(r.house_external_id, 64),
      accountExternalId: str(r.account_external_id, 64),
      premise: str(r.premise, 50),
      entrance: str(r.entrance, 20),
    },
    applicantPhone: str(r.applicant_phone, 32),
    routedTo: str(r.routed_to, 64),
    externalDueAt: localDateTime(r.external_due_at, o.timeZoneOffset),
    state: known ?? 'open',
    externalStateCode: str(r.external_state_code, 64) ?? (known ? null : state),
    stateChangedAt: localDateTime(r.state_changed_at, o.timeZoneOffset),
  };
}

export function mapRow(stream: Stream, r: Row, o: MapOptions): AnyRecord {
  switch (stream) {
    case 'units': return unit(r);
    case 'houses': return house(r);
    case 'accounts': return account(r);
    case 'debts': return debt(r);
    case 'calls': return call(r, o);
    case 'payments': return payment(r);
    case 'receipts': return receipt(r);
    case 'meters': return meter(r);
    case 'readings': return reading(r);
    // Контакты собираются из нескольких строк — collect.toRecords.
    case 'contacts': throw new RowError('контакты собираются целиком');
  }
}

/** Ключ записи для журнала: только служебный номер, без персональных данных. */
export function keyOf(r: Row): string {
  return str(r.external_id ?? r.account_external_id, 64) ?? '?';
}
