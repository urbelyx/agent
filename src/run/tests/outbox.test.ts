// Очередь и метки на диске: перезапуск и обрыв посреди записи ничего не теряют и порядка не меняют.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Stream } from '../../core/records.ts';
import { tempDir } from '../../tests/fakes.ts';
import { Cursors } from '../cursors.ts';
import { Outbox } from '../outbox.ts';

const pack = (stream: Stream) => ({ stream, batch: { connector: 'accounting', readAt: '2026-12-11T05:00:00Z', items: [] } });

describe('очередь на диске', () => {
  it('после перезапуска порядок прежний, недописанный файл в очередь не попадает', () => {
    const dir = tempDir();
    const before = new Outbox(dir);
    before.push(pack('units'));
    before.push(pack('calls'));
    writeFileSync(join(dir, 'outbox', '000000000003.json.tmp'), '{"stream":"ca');
    const after = new Outbox(dir);
    after.push(pack('houses'));
    expect([...after.items()].map((i) => i.stream)).toEqual(['units', 'calls', 'houses']);
    expect(readdirSync(join(dir, 'outbox')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('метка чтения переживает перезапуск', () => {
    const dir = tempDir();
    new Cursors(dir).set('calls', { cursor: '42', lastRunAt: '2026-12-11T05:00:00Z' });
    expect(new Cursors(dir).get('calls')).toEqual({ cursor: '42', lastRunAt: '2026-12-11T05:00:00Z' });
    expect(new Cursors(dir).get('payments')).toEqual({ cursor: null, lastRunAt: null });
  });
});
