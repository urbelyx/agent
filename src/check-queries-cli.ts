// Проверка файла запросов без подключения к базе: node dist/src/check-queries-cli.js <файл>
// Печатает SHA-256 для настроек и найденные нарушения.
import { readFileSync } from 'node:fs';
import { STEK_REQUIRED_QUERIES } from '../connectors/stek/streams.ts';
import { sha256, validatePack, findQuery, QueryPackError } from './sql/queries.ts';

const file = process.argv[2];
if (!file) {
  process.stderr.write('нужен путь к файлу запросов\n');
  process.exit(2);
}
const text = readFileSync(file, 'utf8');
try {
  const pack = validatePack(JSON.parse(text));
  const missing = STEK_REQUIRED_QUERIES.filter((id) => !findQuery(pack, id));
  if (missing.length > 0) throw new QueryPackError(`нет запросов: ${missing.join(', ')}`);
  process.stdout.write(`ok: версия ${pack.version}, запросов ${pack.queries.length}\nqueriesSha256: ${sha256(text)}\n`);
} catch (err) {
  process.stderr.write(`ошибка: ${(err as Error).message}\n`);
  process.exit(1);
}
