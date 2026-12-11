import { describe, expect, it } from 'vitest';
import { checkReadOnly } from '../guard.ts';

const ok = (sql: string, params: string[] = []) => checkReadOnly(sql, params);

describe('проверка запроса на «только чтение»', () => {
  it('пропускает SELECT с TOP', () => {
    expect(ok('SELECT TOP (@max_rows) [Номер] AS external_id FROM [Дома]').ok).toBe(true);
  });
  it('пропускает WITH и объявленный параметр', () => {
    expect(ok('WITH x AS (SELECT 1 AS a) SELECT TOP 10 a FROM x WHERE a > @cursor', ['cursor']).ok).toBe(true);
  });
  it('слова внутри [имён], строк и комментариев не мешают', () => {
    expect(ok("SELECT TOP 5 [Update], 'delete' AS t FROM [Set] -- drop\n").ok).toBe(true);
  });
  it.each([
    ['UPDATE t SET a = 1', 'SELECT'],
    ['SELECT TOP 1 a INTO new_t FROM t', 'INTO'],
    ['SELECT TOP 1 a FROM t; DELETE FROM t', 'несколько команд'],
    ['EXEC sp_who', 'SELECT'],
    ['SELECT TOP 1 a FROM t WHERE 1 = (SELECT 1) EXEC x', 'EXEC'],
    ['SELECT a FROM t', 'TOP'],
    ['SELECT TOP 1 * FROM OPENROWSET(x)', 'OPENROWSET'],
    ['SELECT TOP 1 a FROM t WHERE b = @who', '@who'],
    ['SELECT TOP 1 xp_cmdshell FROM t', 'xp_cmdshell'],
  ])('отказ: %s', (sql, word) => {
    const r = ok(sql);
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toContain(word);
  });
});
