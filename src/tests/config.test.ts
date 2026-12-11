import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config.ts';

const base = {
  connector: 'accounting', core: { url: 'https://core.test/', keyFile: 'core.key' }, stateDir: 'state',
  queriesFile: 'queries.json', queriesSha256: 'a'.repeat(64),
  source: { host: 'db.test', database: 'example', user: 'reader', passwordFile: 'db.pass', timeZoneOffset: '+05:00' },
};

describe('настройки', () => {
  it('пути считаются от папки файла настроек, legacyTls по умолчанию выключен', () => {
    const c = parseConfig(base, '/opt/agent');
    expect(c.core).toEqual({ url: 'https://core.test', keyFile: '/opt/agent/core.key' });
    expect(c.source).toMatchObject({ port: 1433, legacyTls: false, passwordFile: '/opt/agent/db.pass' });
  });
  it('без пояса времени не стартует', () => {
    expect(() => parseConfig({ ...base, source: { ...base.source, timeZoneOffset: undefined } }, '/x')).toThrow(/timeZoneOffset/);
  });
  it('без SHA-256 файла запросов не стартует', () => {
    expect(() => parseConfig({ ...base, queriesSha256: 'abc' }, '/x')).toThrow(/queriesSha256/);
  });
});
