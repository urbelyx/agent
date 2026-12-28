// Пробное чтение на месте: каждый запрос плана один раз, без отправки в ядро и без записи меток.
// Печатает только числа (строк, записей, пропущено, обрезано) — никаких значений из базы.
import { STEK_OPTIONAL_PLAN, STEK_PLAN } from '../connectors/stek/streams.ts';
import { loadConfig, readSecret } from './config.ts';
import { stdoutLogger as log } from './log.ts';
import { toRecords } from './run/collect.ts';
import { findQuery, loadPack } from './sql/queries.ts';
import { MssqlSource } from './sql/mssql.ts';
import type { ParamValue } from './sql/source.ts';

async function main(): Promise<void> {
  const cfg = loadConfig(process.env.URBELYX_AGENT_CONFIG ?? 'agent.config.json');
  const pack = loadPack(cfg.queriesFile, cfg.queriesSha256);
  const source = new MssqlSource(cfg.source, () => readSecret(cfg.source.passwordFile));
  try {
    for (const plan of [...STEK_PLAN, ...STEK_OPTIONAL_PLAN]) {
      const q = findQuery(pack, plan.queryId);
      if (!q) { log('dry_missing', { query: plan.queryId }); continue; }
      const started = Date.now();
      const params: Record<string, ParamValue> = q.params.includes('cursor') ? { cursor: null } : {};
      const { rows, truncated } = await source.read(q.sql, params, q.maxRows);
      const records = toRecords(plan.stream, rows, { timeZoneOffset: cfg.source.timeZoneOffset, readAt: new Date(started).toISOString() }, () => {});
      log('dry_read', { query: q.id, rows: rows.length, records: records.length,
        skipped: rows.length - records.length, truncated, ms: Date.now() - started });
    }
  } finally {
    await source.close();
  }
}

main().catch((err: Error & { code?: string }) => {
  log('dry_failed', { code: String(err.code ?? err.name), message: err.message.slice(0, 200) });
  process.exit(1);
});
