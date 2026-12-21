import { describe, expect, it, vi } from 'vitest';

// Подмена tedious: соединение — EventEmitter, запросы сразу успешны.
const made = vi.hoisted(() => [] as import('node:events').EventEmitter[]);
vi.mock('tedious', async () => {
  const { EventEmitter } = await import('node:events');
  class Connection extends EventEmitter {
    constructor() {
      super();
      made.push(this);
    }
    connect(cb: (err?: Error) => void) { cb(); }
    execSqlBatch(r: { cb: (err?: Error) => void }) { r.cb(); }
    execSql(r: { cb: (err?: Error) => void }) { r.cb(); }
    close() { this.emit('end'); }
    cancel() {}
  }
  class Request {
    cb: (err?: Error) => void;
    constructor(_sql: string, cb: (err?: Error) => void) { this.cb = cb; }
    addParameter() {}
    on() {}
  }
  return { Connection, Request, ISOLATION_LEVEL: { READ_UNCOMMITTED: 1 }, TYPES: { BigInt: 'b', NVarChar: 'n' } };
});

const { MssqlSource } = await import('../mssql.ts');
const cfg = { host: 'h', port: 1, database: 'd', user: 'u', requestTimeoutMs: 1000, legacyTls: false } as never;

describe('чтение SQL Server: обрыв связи', () => {
  it('обрыв открытого соединения не роняет процесс, следующее чтение открывает новое', async () => {
    const src = new MssqlSource(cfg, () => 'p');
    await src.read('SELECT 1', {}, 10);
    expect(made).toHaveLength(1);
    expect(() => made[0]!.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ESOCKET' }))).not.toThrow();
    await src.read('SELECT 1', {}, 10);
    expect(made).toHaveLength(2);
  });
});
