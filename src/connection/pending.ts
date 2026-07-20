import type { InboundFrame } from "../protocol/index.ts";
import { ConnectionError, TimeoutError } from "../errors.ts";

interface PendingRequest {
  resolve(frame: InboundFrame): void;
  reject(reason: unknown): void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class PendingRequests {
  private readonly requests = new Map<number, PendingRequest>();

  create(sequence: number, timeoutSeconds?: number): Promise<InboundFrame> {
    if (this.requests.has(sequence)) throw new Error(`Duplicate request sequence: ${sequence}`);
    return new Promise<InboundFrame>((resolve, reject) => {
      const request: PendingRequest = { resolve, reject, timer: null };
      if (timeoutSeconds !== undefined) {
        request.timer = setTimeout(() => {
          this.requests.delete(sequence);
          reject(new TimeoutError(`Request ${sequence} timed out`));
        }, timeoutSeconds * 1000);
      }
      this.requests.set(sequence, request);
    });
  }

  resolve(sequence: number, frame: InboundFrame): boolean {
    const request = this.requests.get(sequence);
    if (!request) return false;
    this.requests.delete(sequence);
    if (request.timer) clearTimeout(request.timer);
    request.resolve(frame);
    return true;
  }

  discard(sequence: number): void {
    const request = this.requests.get(sequence);
    if (request?.timer) clearTimeout(request.timer);
    this.requests.delete(sequence);
  }

  cancelAll(reason: Error = new ConnectionError("Connection closed")): void {
    for (const request of this.requests.values()) {
      if (request.timer) clearTimeout(request.timer);
      request.reject(reason);
    }
    this.requests.clear();
  }
}
