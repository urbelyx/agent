import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACK, tempDir } from '../../tests/fakes.ts';
import { loadPack, sha256, validatePack } from '../queries.ts';

describe('файл запросов', () => {
  it('принимает правильный файл с верной SHA-256', () => {
    const file = join(tempDir(), 'q.json');
    const text = JSON.stringify(PACK);
    writeFileSync(file, text);
    expect(loadPack(file, sha256(text)).version).toBe('test.1');
  });
  it('не принимает изменённый файл', () => {
    const file = join(tempDir(), 'q.json');
    writeFileSync(file, JSON.stringify(PACK));
    expect(() => loadPack(file, '0'.repeat(64))).toThrow(/изменён/);
  });
  it('собирает все нарушения запросов', () => {
    const bad = { version: '1', queries: [{ id: 'x.y', stream: 'units', params: [], maxRows: 5, sql: 'DELETE FROM t' }] };
    expect(() => validatePack(bad)).toThrow(/DELETE|SELECT/);
  });
  it('повтор id и неизвестный поток — ошибка', () => {
    const q = PACK.queries[0]!;
    const bad = { version: '1', queries: [q, { ...q }, { ...q, id: 'z.z', stream: 'people' }] };
    expect(() => validatePack(bad)).toThrow(/повтор id.*неизвестный поток|неизвестный поток.*повтор/);
  });
});
