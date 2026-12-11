// Очередь пачек на диске. Пачка сначала записывается сюда, потом уходит в ядро: обрыв связи
// или перезапуск агента ничего не теряют, порядок отправки сохраняется.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Batch, Stream } from '../core/records.ts';

export interface QueuedBatch {
  stream: Stream;
  batch: Batch;
}

export interface QueueItem extends QueuedBatch {
  file: string;
}

export class Outbox {
  private readonly dir: string;
  private readonly rejectedDir: string;
  private seq = 0;

  constructor(stateDir: string) {
    this.dir = join(stateDir, 'outbox');
    this.rejectedDir = join(stateDir, 'rejected');
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(this.rejectedDir, { recursive: true });
    const last = this.files().at(-1);
    this.seq = last ? Number(last.slice(0, 12)) : 0;
  }

  private files(): string[] {
    return readdirSync(this.dir).filter((f) => /^\d{12}\.json$/.test(f)).sort();
  }

  push(item: QueuedBatch): void {
    this.seq += 1;
    const name = `${String(this.seq).padStart(12, '0')}.json`;
    const tmp = join(this.dir, `${name}.tmp`);
    writeFileSync(tmp, JSON.stringify(item));
    renameSync(tmp, join(this.dir, name));
  }

  peek(): QueueItem | null {
    const file = this.files()[0];
    if (!file) return null;
    const item = JSON.parse(readFileSync(join(this.dir, file), 'utf8')) as QueuedBatch;
    return { ...item, file };
  }

  ack(item: QueueItem): void {
    rmSync(join(this.dir, item.file), { force: true });
  }

  /** Ядро отказалось принять пачку целиком: откладываем для разбора, очередь идёт дальше. */
  reject(item: QueueItem): void {
    renameSync(join(this.dir, item.file), join(this.rejectedDir, item.file));
  }

  size(): number {
    return this.files().length;
  }
}
