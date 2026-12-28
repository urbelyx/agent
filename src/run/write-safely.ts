// Запись файла, которая переживает и остановку агента, и выключение питания: сначала текст целиком на диск, потом подмена имени.
import { closeSync, fsyncSync, openSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function flush(path: string, flags: string, text?: string): void {
  const fd = openSync(path, flags);
  try {
    if (text !== undefined) writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Без сброса на диск метка чтения могла уцелеть, а сама пачка звонков — нет: эти звонки больше никто не прочитал бы. */
export function writeSafely(file: string, text: string): void {
  flush(`${file}.tmp`, 'w', text);
  renameSync(`${file}.tmp`, file);
  // Имя файла хранит папка. Windows сбрасывать папку не умеет.
  if (process.platform !== 'win32') flush(dirname(file), 'r');
}
