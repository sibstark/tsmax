export class TsMaxError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class UploadError extends TsMaxError {}
export class ConnectionError extends TsMaxError {}
export class TimeoutError extends TsMaxError {}

export class ApiError extends TsMaxError {
  readonly payload: Record<string, unknown>;

  constructor(
    readonly opcode: number,
    options: {
      error?: string | null;
      title?: string | null;
      message?: string | null;
      localizedMessage?: string | null;
      payload?: Record<string, unknown> | null;
    } = {},
  ) {
    const parts: string[] = [];
    if (options.localizedMessage) parts.push(options.localizedMessage);
    if (options.message && options.message !== options.localizedMessage)
      parts.push(options.message);
    if (options.title) parts.push(`(${options.title})`);
    if (options.error) parts.push(`[${options.error}]`);
    super(parts.join(" ") || "API request failed");
    this.payload = options.payload ?? {};
    this.error = options.error ?? null;
    this.title = options.title ?? null;
    this.localizedMessage = options.localizedMessage ?? null;
  }

  readonly error: string | null;
  readonly title: string | null;
  readonly localizedMessage: string | null;
}
