// Записи общего языка ядра (договор api 0.6.0, раздел integration). Держать в шаг с договором.
export type Stream = 'units' | 'houses' | 'accounts' | 'debts' | 'calls';

export type Nullable<T> = T | null;

export interface Unit {
  externalId: string;
  name: string;
  active: boolean;
}

export interface House {
  externalId: string;
  unitExternalId: Nullable<string>;
  address: { text: string; settlement: Nullable<string>; street: Nullable<string>; number: Nullable<string> };
  fiasId: Nullable<string>;
  floors: Nullable<number>;
  entrances: Nullable<number>;
  builtYear: Nullable<number>;
  active: boolean;
}

export interface Account {
  externalId: string;
  number: string;
  houseExternalId: string;
  premise: Nullable<string>;
  entrance: Nullable<string>;
  floor: Nullable<string>;
  openedOn: Nullable<string>;
  closedOn: Nullable<string>;
  active: boolean;
}

export interface Debt {
  accountExternalId: string;
  amount: string;
  overdueMonths: Nullable<number>;
  /** С какого дня у помещения отключена электроэнергия (за долг); столбец запроса power_off_since, необязательный. */
  powerOffSince?: Nullable<string>;
}

export type CallState = 'open' | 'transferred' | 'dispatcher_closed' | 'finished' | 'cancelled';

export interface Call {
  externalId: string;
  receivedAt: string;
  topicCode: string;
  topicText: Nullable<string>;
  text: Nullable<string>;
  address: {
    text: string;
    houseExternalId: Nullable<string>;
    accountExternalId: Nullable<string>;
    premise: Nullable<string>;
    entrance: Nullable<string>;
  };
  applicantPhone: Nullable<string>;
  routedTo: Nullable<string>;
  externalDueAt: Nullable<string>;
  state: CallState;
  externalStateCode: Nullable<string>;
  stateChangedAt: Nullable<string>;
}

export type AnyRecord = Unit | House | Account | Debt | Call;

export interface BatchMeta {
  connector: string;
  readAt: string;
  queryVersion?: string;
  cursor?: string | null;
  full?: boolean;
  fullEnd?: boolean;
}

export interface Batch extends BatchMeta {
  items: AnyRecord[];
  period?: string;
  complete?: boolean;
}

export interface BatchResult {
  received: number;
  created: number;
  updated: number;
  unchanged: number;
  deactivated?: number;
  rejected: { externalId: string; code: string; message?: string }[];
}

export interface Heartbeat {
  connector: string;
  agentVersion: string;
  queryVersion?: string;
  sourceReachable: boolean;
  queueLength: number;
  lastError: { code: string; at: string } | null;
}

export interface StreamState {
  stream: Stream;
  cursor?: string | null;
  lastReadAt?: string | null;
  lastFullAt?: string | null;
}

export const STREAM_PATHS: Record<Stream, string> = {
  units: '/integration/units',
  houses: '/integration/houses',
  accounts: '/integration/accounts',
  debts: '/integration/debt-snapshots',
  calls: '/integration/calls',
};
