// Источник строк: внешняя база (на месте) или записанные выдуманные примеры (в проверках).
export type Row = Record<string, unknown>;

export type ParamValue = string | number | null;

export interface ReadResult {
  rows: Row[];
  /** Строк было больше предела — данные обрезаны, а не «больше нет». */
  truncated: boolean;
}

/** До внешней системы не достучались: остальные запросы сейчас тоже не пройдут. */
export class UnreachableError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`нет связи с внешней системой: ${code}`);
    this.code = code;
  }
}

export interface Source {
  read(sql: string, params: Record<string, ParamValue>, maxRows: number): Promise<ReadResult>;
  close(): Promise<void>;
}
