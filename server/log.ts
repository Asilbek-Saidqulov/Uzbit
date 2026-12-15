/** One JSON object per line on stdout: easy to read in a terminal, easy to ship to any log service. */
export type Level = 'debug' | 'info' | 'warn' | 'error';
export type Logger = (level: Level, event: string, fields?: Record<string, unknown>) => void;

export const consoleLogger: Logger = (level, event, fields = {}) => {
  const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...fields });
  (level === 'error' || level === 'warn' ? console.error : console.log)(line);
};

export const silentLogger: Logger = () => {};
