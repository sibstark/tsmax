import { isInteger, isSafeNumber, parse, stringify } from "lossless-json";

import type { InboundFrame, OutboundFrame, Payload, Protocol } from "./types.ts";

export class WsProtocol implements Protocol<string> {
  readonly version = 11;

  encode(frame: OutboundFrame): string {
    return stringify({ ...frame, cmd: frame.cmd ?? 0, ver: this.version }) as string;
  }

  decode(raw: string): InboundFrame {
    try {
      const value = parse(raw, undefined, {
        parseNumber: (text) => {
          if (isInteger(text) && !isSafeNumber(text)) return BigInt(text);
          return Number(text);
        },
      });
      if (!isRecord(value)) return emptyFrame();
      const opcode = safeHeaderNumber(value.opcode);
      const cmd = safeHeaderNumber(value.cmd ?? 0);
      const seq =
        value.seq === null || value.seq === undefined ? null : safeHeaderNumber(value.seq);
      const payload = isRecord(value.payload) ? value.payload : null;
      return { opcode, cmd, seq, payload, raw: payload };
    } catch {
      return emptyFrame();
    }
  }
}

function safeHeaderNumber(value: unknown): number {
  const result = typeof value === "bigint" ? Number(value) : value;
  if (typeof result !== "number" || !Number.isSafeInteger(result)) {
    throw new TypeError("Invalid WebSocket frame header");
  }
  return result;
}

function isRecord(value: unknown): value is Payload {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function emptyFrame(): InboundFrame {
  return { opcode: 0, cmd: 0, seq: null, payload: null, raw: null };
}
