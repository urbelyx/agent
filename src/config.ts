// Настройки агента. Файл лежит на месте у организации, вне репозитория; путь — в URBELYX_AGENT_CONFIG.
// Пароли и ключ — отдельными файлами (passwordFile, keyFile), в самом файле настроек их нет.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export interface SourceConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  passwordFile: string;
  /** Старый TLS 1.0 внешней системы: включается только для этого соединения, сервер не меняется. */
  legacyTls: boolean;
  /** Сколько ждать один запрос, мс. */
  requestTimeoutMs: number;
  /** Пояс времени, в котором внешняя система хранит время без пояса, например «+05:00». */
  timeZoneOffset: string;
}

export interface AgentConfig {
  connector: string;
  core: { url: string; keyFile: string };
  stateDir: string;
  queriesFile: string;
  /** SHA-256 файла запросов: без совпадения агент не стартует (список меняется только с новой версией). */
  queriesSha256: string;
  source: SourceConfig;
}

export class ConfigError extends Error {}

function need<T>(value: T | undefined | null, name: string): T {
  if (value === undefined || value === null || value === '') throw new ConfigError(`нет настройки ${name}`);
  return value;
}

function zone(value: string): string {
  if (!/^[+-]\d{2}:\d{2}$/.test(value)) throw new ConfigError('source.timeZoneOffset: вида +05:00');
  return value;
}

function parseSource(raw: Record<string, unknown>, base: string): SourceConfig {
  return {
    host: need(raw.host as string, 'source.host'),
    port: Number(raw.port ?? 1433),
    database: need(raw.database as string, 'source.database'),
    user: need(raw.user as string, 'source.user'),
    passwordFile: resolve(base, need(raw.passwordFile as string, 'source.passwordFile')),
    legacyTls: raw.legacyTls === true,
    requestTimeoutMs: Number(raw.requestTimeoutMs ?? 30_000),
    timeZoneOffset: zone(need(raw.timeZoneOffset as string, 'source.timeZoneOffset')),
  };
}

export function parseConfig(raw: Record<string, unknown>, base: string): AgentConfig {
  const core = (raw.core ?? {}) as Record<string, unknown>;
  const connector = need(raw.connector as string, 'connector');
  if (!/^[a-z][a-z0-9_-]{1,31}$/.test(connector)) throw new ConfigError('connector: латиница, цифры, - и _');
  const url = need(core.url as string, 'core.url');
  if (!/^https?:\/\//.test(url)) throw new ConfigError('core.url: нужен адрес http(s)');
  const sha = need(raw.queriesSha256 as string, 'queriesSha256').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new ConfigError('queriesSha256: 64 шестнадцатеричных знака');
  return {
    connector,
    core: { url: url.replace(/\/+$/, ''), keyFile: resolve(base, need(core.keyFile as string, 'core.keyFile')) },
    stateDir: resolve(base, need(raw.stateDir as string, 'stateDir')),
    queriesFile: resolve(base, need(raw.queriesFile as string, 'queriesFile')),
    queriesSha256: sha,
    source: parseSource((raw.source ?? {}) as Record<string, unknown>, base),
  };
}

export function loadConfig(path: string): AgentConfig {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  return parseConfig(raw, dirname(resolve(path)));
}

/** Секрет из файла: одна строка без пробелов по краям. Значение не попадает в журнал. */
export function readSecret(path: string): string {
  const value = readFileSync(path, 'utf8').trim();
  if (!value) throw new ConfigError('файл секрета пуст');
  return value;
}
