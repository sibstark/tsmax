import { decode, encode } from "@msgpack/msgpack";

import { Lz4BlockCompression, ZstdCompression } from "./compression.ts";
import type { InboundFrame, OutboundFrame, PackedPacket, Payload, Protocol } from "./types.ts";

export const TCP_HEADER_SIZE = 10;

export class TcpPacketFramer {
  pack(options: {
    ver: number;
    cmd: number;
    seq: number;
    opcode: number;
    flags: number;
    payloadBytes: Uint8Array;
  }): Uint8Array {
    if (options.payloadBytes.byteLength > 0x00ff_ffff) {
      throw new RangeError("TCP payload exceeds the 24-bit length field");
    }
    const result = new Uint8Array(TCP_HEADER_SIZE + options.payloadBytes.byteLength);
    const view = new DataView(result.buffer);
    view.setUint8(0, options.ver);
    view.setUint8(1, options.cmd);
    view.setUint16(2, options.seq, false);
    view.setUint16(4, options.opcode, false);
    const packedLength = ((options.flags & 0xff) << 24) | options.payloadBytes.byteLength;
    view.setUint32(6, packedLength >>> 0, false);
    result.set(options.payloadBytes, TCP_HEADER_SIZE);
    return result;
  }

  unpack(data: Uint8Array): PackedPacket | null {
    if (data.byteLength < TCP_HEADER_SIZE) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const packedLength = view.getUint32(6, false);
    const payloadLength = packedLength & 0x00ff_ffff;
    if (data.byteLength < TCP_HEADER_SIZE + payloadLength) return null;
    return {
      header: {
        ver: view.getUint8(0),
        cmd: view.getUint8(1),
        seq: view.getUint16(2, false),
        opcode: view.getUint16(4, false),
        flags: packedLength >>> 24,
        payloadLength,
      },
      payloadBytes: data.slice(TCP_HEADER_SIZE, TCP_HEADER_SIZE + payloadLength),
    };
  }

  unpackPayloadLength(data: Uint8Array): number | null {
    if (data.byteLength < TCP_HEADER_SIZE) return null;
    return (
      new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(6, false) & 0x00ff_ffff
    );
  }
}

export class MsgpackPayloadCodec {
  encode(payload: unknown): Uint8Array {
    if (payload === null || payload === undefined) return new Uint8Array();
    return encode(payload, { useBigInt64: true, ignoreUndefined: true });
  }

  decode(payload: Uint8Array): Payload {
    if (payload.byteLength === 0) return {};
    return normalizeKeys(decode(payload, { useBigInt64: true })) as Payload;
  }
}

export class TcpPayloadDecoder {
  constructor(
    private readonly serializer = new MsgpackPayloadCodec(),
    private readonly lz4 = new Lz4BlockCompression(),
    private readonly zstd = new ZstdCompression(),
  ) {}

  decode(payload: Uint8Array, flags = 0): Payload {
    if (payload.byteLength === 0) return {};
    let decoded = payload;
    if (flags === 0xff) decoded = this.zstd.decompress(payload);
    else if (flags > 0x7f) throw new RangeError(`Invalid TCP compression factor: ${flags}`);
    else if (flags > 0) decoded = this.lz4.decompress(payload);
    return this.serializer.decode(decoded);
  }
}

export class TcpProtocol implements Protocol<Uint8Array> {
  readonly version = 10;
  readonly framer = new TcpPacketFramer();
  readonly serializer = new MsgpackPayloadCodec();
  readonly payloadDecoder = new TcpPayloadDecoder(this.serializer);

  encode(frame: OutboundFrame): Uint8Array {
    const payloadBytes = this.serializer.encode(frame.payload);
    return this.framer.pack({
      ver: this.version,
      cmd: frame.cmd ?? 0,
      seq: frame.seq,
      opcode: frame.opcode,
      flags: 0,
      payloadBytes,
    });
  }

  decode(raw: Uint8Array): InboundFrame {
    const packet = this.framer.unpack(raw);
    if (!packet) return { opcode: 0, cmd: 0, seq: null, payload: null, raw: null };
    const payload = this.payloadDecoder.decode(packet.payloadBytes, packet.header.flags);
    return {
      opcode: packet.header.opcode,
      cmd: packet.header.cmd,
      seq: packet.header.seq,
      payload,
      raw: payload,
    };
  }
}

function normalizeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeKeys);
  if (value instanceof Map) {
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, item] of value) result[normalizeKey(key)] = normalizeKeys(item);
    return result;
  }
  if (value !== null && typeof value === "object" && !(value instanceof Uint8Array)) {
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, item] of Object.entries(value))
      result[normalizeKey(key)] = normalizeKeys(item);
    return result;
  }
  return value;
}

function normalizeKey(value: unknown): string {
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return String(value);
}
