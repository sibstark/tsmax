export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "SILENT";

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

const priorities: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
  SILENT: 100,
};

class ConsoleLogger implements Logger {
  constructor(private readonly level: LogLevel) {}

  debug(message: string, context?: Record<string, unknown>): void {
    this.write("DEBUG", message, context);
  }
  info(message: string, context?: Record<string, unknown>): void {
    this.write("INFO", message, context);
  }
  warn(message: string, context?: Record<string, unknown>): void {
    this.write("WARN", message, context);
  }
  error(message: string, context?: Record<string, unknown>): void {
    this.write("ERROR", message, context);
  }

  private write(
    level: Exclude<LogLevel, "SILENT">,
    message: string,
    context?: Record<string, unknown>,
  ): void {
    if (priorities[level] < priorities[this.level]) return;
    const suffix = context ? ` ${JSON.stringify(redact(context))}` : "";
    const line = `[tsmax] ${level.toLowerCase()} ${message}${suffix}`;
    if (level === "ERROR") console.error(line);
    else if (level === "WARN") console.warn(line);
    else console.log(line);
  }
}

let activeLogger: Logger = new ConsoleLogger("INFO");

export function configureLogging(level: LogLevel = "INFO", logger?: Logger): Logger {
  activeLogger = logger ?? new ConsoleLogger(level);
  return activeLogger;
}

export function getLogger(): Logger {
  return activeLogger;
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== "object") return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = /token|password|phone|code/i.test(key) ? "[redacted]" : redact(item);
  }
  return result;
}
