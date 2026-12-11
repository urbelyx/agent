// Метки продолжения по потокам и время последнего чтения. Хранятся рядом с очередью.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Stream } from '../core/records.ts';

export interface StreamMark {
  cursor: string | null;
  lastRunAt: string | null;
}

export class Cursors {
  private readonly file: string;
  private marks: Partial<Record<Stream, StreamMark>>;

  constructor(stateDir: string) {
    this.file = join(stateDir, 'cursors.json');
    this.marks = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
  }

  get(stream: Stream): StreamMark {
    return this.marks[stream] ?? { cursor: null, lastRunAt: null };
  }

  set(stream: Stream, mark: StreamMark): void {
    this.marks[stream] = mark;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.marks, null, 2));
    renameSync(tmp, this.file);
  }
}
