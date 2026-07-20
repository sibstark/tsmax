import type { InboundFrame } from "../protocol/index.ts";
import { asArray, asRecord } from "../types/index.ts";

export function payload(frame: InboundFrame): Record<string, unknown> {
  return frame.payload ?? {};
}

export function payloadItem(frame: InboundFrame, key: string): unknown {
  return payload(frame)[key];
}

export function requiredItem(frame: InboundFrame, key: string): unknown {
  const value = payloadItem(frame, key);
  if (value === null || value === undefined) throw new TypeError(`Response is missing ${key}`);
  return value;
}

export function recordItem(frame: InboundFrame, key?: string): Record<string, unknown> {
  return asRecord(key ? requiredItem(frame, key) : payload(frame));
}

export function listItem(frame: InboundFrame, key: string): unknown[] {
  return asArray(payloadItem(frame, key));
}
