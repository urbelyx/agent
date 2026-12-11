// Журнал агента: строка JSON на событие. Только коды, числа и ключи — без паролей и персональных данных.
export type LogFields = Record<string, string | number | boolean | null>;

export type Logger = (event: string, fields?: LogFields) => void;

export const stdoutLogger: Logger = (event, fields = {}) => {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`);
};

export const silentLogger: Logger = () => {};
