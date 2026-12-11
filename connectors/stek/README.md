# Подключение: учётная система ИРКЦ (от разработчика СТЭК)

Где работает: **на месте**, в сети организации, рядом с базой учётной системы. Только чтение.

## Что закрывает в общем языке ядра
| Поток | Запрос | Как часто | Что уходит в ядро |
|---|---|---|---|
| `units` | `units.all` | раз в сутки, полный список | ЖЭУ |
| `houses` | `houses.all` | раз в сутки, полный список | дома: адрес, ЖЭУ, ФИАС, этажи, подъезды, год |
| `accounts` | `accounts.all` | раз в сутки, полный список | лицевые счета без ФИО и телефонов |
| `debts` | `debts.snapshot` | раз в сутки | снимок долгов по счетам за месяц |
| `calls` | `calls.changed` | каждые 5 минут, только изменения | обращения из журнала звонков → задачи |

## Файл запросов
Лежит на месте, вне репозитория (в нём внутренние имена базы). Формат:
```json
{ "version": "2026-12-11.1",
  "queries": [ { "id": "units.all", "stream": "units", "params": [], "maxRows": 1000,
                 "sql": "SELECT TOP (@max_rows) ... AS external_id, ... AS name, ... AS active FROM ..." } ] }
```
- Только один `SELECT`/`WITH` с `TOP`; запись, процедуры, `INTO`, `SET`, `DECLARE` — отказ при запуске.
- Столбцы называются именами общего языка (см. `src/records/map.ts`): `external_id`, `name`, `address_text`, `topic_code`, `state` и т. д.
- `calls.changed` принимает `@cursor` (пусто при первом запуске), отдаёт столбец `cursor` и сортирует по нему.
- `debts.snapshot` отдаёт столбец `period` (один месяц на снимок).
- Состояние обращения переводится в общий код внутри запроса: `open`, `transferred`, `dispatcher_closed`, `finished`, `cancelled`.
- Файл меняется только с новой `version` и новой SHA-256 в настройках, иначе агент не стартует.

## Настройки (без значений)
`connector`, `core.url`, `core.keyFile`, `stateDir`, `queriesFile`, `queriesSha256`,
`source.host`, `source.port`, `source.database`, `source.user`, `source.passwordFile`,
`source.legacyTls` (старый TLS 1.0 только для этого соединения; сервер не меняется), `source.timeZoneOffset`.
