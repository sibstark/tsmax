export interface Transport<Message extends string | Uint8Array = string | Uint8Array> {
  readonly connected: boolean;
  connect(): Promise<void>;
  close(): Promise<void>;
  send(data: Message): Promise<void>;
  recv(length?: number): Promise<Message>;
}

export class AsyncQueue<T> {
  private readonly values: T[] = [];
  private readonly waiters: Array<{
    resolve(value: T): void;
    reject(reason: unknown): void;
  }> = [];
  private failure: Error | null = null;

  push(value: T): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter.resolve(value);
    else this.values.push(value);
  }

  async shift(): Promise<T> {
    const value = this.values.shift();
    if (value !== undefined) return value;
    if (this.failure) throw this.failure;
    return await new Promise<T>((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  fail(reason: Error): void {
    this.failure = reason;
    for (const waiter of this.waiters.splice(0)) waiter.reject(reason);
  }

  clear(): void {
    this.values.length = 0;
  }

  reset(): void {
    this.clear();
    this.failure = null;
  }
}
