import {
  Command,
  type InboundFrame,
  type OutboundFrame,
  type Protocol,
} from "../protocol/index.ts";
import { ConnectionError } from "../errors.ts";
import type { Transport } from "../transport/index.ts";
import { PendingRequests } from "./pending.ts";
import type { Reader } from "./readers.ts";

export class ConnectionManager<Raw extends string | Uint8Array> {
  readonly requests = new PendingRequests();
  onEvent: ((frame: InboundFrame) => void | Promise<void>) | null = null;
  onClose: ((error: Error | null) => void) | null = null;
  private sequence = -1;
  private receiveTask: Promise<void> | null = null;
  private abortController: AbortController | null = null;

  constructor(
    readonly reader: Reader<Raw>,
    readonly transport: Transport<Raw>,
    readonly protocol: Protocol<Raw>,
  ) {}

  get isOpen(): boolean {
    return this.transport.connected;
  }

  async open(): Promise<void> {
    if (this.isOpen) return;
    await this.transport.connect();
    this.abortController = new AbortController();
    this.receiveTask = this.receiveLoop(this.abortController.signal);
  }

  async close(): Promise<void> {
    this.abortController?.abort();
    this.abortController = null;
    this.requests.cancelAll();
    await this.transport.close();
    try {
      await this.receiveTask;
    } catch {
      // Closing intentionally interrupts recv().
    }
    this.receiveTask = null;
  }

  async send(frame: OutboundFrame): Promise<void> {
    if (!this.isOpen) throw new ConnectionError("Connection is not open");
    await this.transport.send(this.protocol.encode(frame));
  }

  async request(frame: OutboundFrame, timeoutSeconds?: number): Promise<InboundFrame> {
    const response = this.requests.create(frame.seq, timeoutSeconds);
    try {
      await this.send(frame);
      return await response;
    } catch (error) {
      this.requests.discard(frame.seq);
      throw error;
    }
  }

  async waitClosed(): Promise<void> {
    await this.receiveTask;
  }

  nextSequence(): number {
    this.sequence = (this.sequence + 1) & 0xffff;
    return this.sequence;
  }

  private async receiveLoop(signal: AbortSignal): Promise<void> {
    try {
      while (!signal.aborted) {
        const raw = await this.reader.read();
        const frame = this.protocol.decode(raw);
        if ((frame.cmd === Command.RESPONSE || frame.cmd === Command.ERROR) && frame.seq !== null) {
          this.requests.resolve(frame.seq, frame);
        }
        if (this.onEvent) void Promise.resolve(this.onEvent(frame));
      }
    } catch (error) {
      if (signal.aborted) return;
      const failure = error instanceof Error ? error : new ConnectionError(String(error));
      this.requests.cancelAll(failure);
      this.onClose?.(failure);
      throw failure;
    }
  }
}
