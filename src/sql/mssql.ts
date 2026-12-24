// Чтение базы SQL Server внешней системы. Только SELECT из списка разрешённых, одно соединение.
// Сеанс: «грязное» чтение без блокировок и ожидание блокировки не дольше 3 с — чтобы не мешать работе
// самой системы. Старый TLS 1.0 включается только для этого соединения и только флагом legacyTls.
import { Connection, ISOLATION_LEVEL, Request, TYPES } from 'tedious';
import type { SourceConfig } from '../config.ts';
import { UnreachableError, type ParamValue, type ReadResult, type Row, type Source } from './source.ts';

const SESSION_SETUP = 'SET LOCK_TIMEOUT 3000';

function tlsOptions(cfg: SourceConfig): Record<string, unknown> {
  if (!cfg.legacyTls) return { encrypt: true, trustServerCertificate: false };
  return {
    encrypt: true,
    trustServerCertificate: true,
    cryptoCredentialsDetails: { minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0' },
  };
}

/**
 * Обрыв связи у открытого соединения (ECONNRESET и т. п.) tedious сообщает событием 'error'.
 * Без обработчика Node завершает процесс — агент падал и ночное чтение срывалось до следующих суток.
 * Теперь соединение просто забывается, следующее чтение откроет новое.
 */
function connect(cfg: SourceConfig, password: string, onLost: () => void): Promise<Connection> {
  const connection = new Connection({
    server: cfg.host,
    authentication: { type: 'default', options: { userName: cfg.user, password } },
    options: {
      port: cfg.port,
      database: cfg.database,
      readOnlyIntent: true,
      connectionIsolationLevel: ISOLATION_LEVEL.READ_UNCOMMITTED,
      requestTimeout: cfg.requestTimeoutMs,
      connectTimeout: 15_000,
      useColumnNames: true,
      ...tlsOptions(cfg),
    },
  });
  connection.on('error', onLost);
  connection.on('end', onLost);
  return new Promise((resolve, reject) => {
    connection.connect((err) => (err ? reject(err) : resolve(connection)));
  });
}

function batch(connection: Connection, sql: string): Promise<void> {
  return new Promise((resolve, reject) => {
    connection.execSqlBatch(new Request(sql, (err) => (err ? reject(err) : resolve())));
  });
}

function addParams(request: Request, params: Record<string, ParamValue>): void {
  for (const [name, value] of Object.entries(params)) {
    if (typeof value === 'number' && Number.isInteger(value)) request.addParameter(name, TYPES.BigInt, value);
    else request.addParameter(name, TYPES.NVarChar, value === null ? null : String(value));
  }
}

function run(connection: Connection, sql: string, params: Record<string, ParamValue>, maxRows: number) {
  return new Promise<ReadResult>((resolve, reject) => {
    const rows: Row[] = [];
    let truncated = false;
    const request = new Request(sql, (err) => (err && !truncated ? reject(err) : resolve({ rows, truncated })));
    addParams(request, { ...params, max_rows: maxRows + 1 });
    request.on('row', (columns: Record<string, { value: unknown }>) => {
      if (rows.length >= maxRows) {
        if (!truncated) connection.cancel();
        truncated = true;
        return;
      }
      const row: Row = {};
      for (const [name, col] of Object.entries(columns)) row[name] = col.value;
      rows.push(row);
    });
    connection.execSql(request);
  });
}

export class MssqlSource implements Source {
  private connection: Connection | null = null;
  private readonly cfg: SourceConfig;
  private readonly password: () => string;

  constructor(cfg: SourceConfig, password: () => string) {
    this.cfg = cfg;
    this.password = password;
  }

  private async open(): Promise<Connection> {
    if (this.connection) return this.connection;
    let connection: Connection | null = null;
    const lost = () => {
      if (connection && this.connection === connection) this.connection = null;
    };
    connection = await connect(this.cfg, this.password(), lost).catch((err: { code?: unknown }) => {
      throw new UnreachableError(String(err.code ?? 'ESOCKET'));
    });
    await batch(connection, SESSION_SETUP);
    this.connection = connection;
    return connection;
  }

  async read(sql: string, params: Record<string, ParamValue>, maxRows: number): Promise<ReadResult> {
    const connection = await this.open();
    try {
      return await run(connection, sql, params, maxRows);
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  async close(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    connection?.close();
  }
}
