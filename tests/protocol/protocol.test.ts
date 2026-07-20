import { describe, expect, test } from "bun:test";
import { encode } from "@msgpack/msgpack";

import {
  Command,
  Lz4BlockCompression,
  MsgpackPayloadCodec,
  TcpPacketFramer,
  TcpPayloadDecoder,
  TcpProtocol,
  WsProtocol,
  ZstdCompression,
} from "../../src/protocol/index.ts";

describe("protocols", () => {
  test("WebSocket roundtrip preserves 64-bit IDs", () => {
    const protocol = new WsProtocol();
    const raw = protocol.encode({
      ver: 11,
      opcode: 128,
      cmd: Command.REQUEST,
      seq: 5,
      payload: { id: 116739188629507992n, safe: 42 },
    });
    expect(raw).toContain("116739188629507992");
    const decoded = protocol.decode(raw);
    expect(decoded.payload?.id).toBe(116739188629507992n);
    expect(decoded.payload?.safe).toBe(42);
    expect(protocol.decode("not json").opcode).toBe(0);
  });

  test("TCP roundtrip and two-byte sequence", () => {
    const protocol = new TcpProtocol();
    const raw = protocol.encode({
      ver: 10,
      opcode: 64,
      cmd: 0,
      seq: 0xbeef,
      payload: { id: 116739188629507992n, nested: { 1: "value" } },
    });
    const decoded = protocol.decode(raw);
    expect(decoded.seq).toBe(0xbeef);
    expect(decoded.opcode).toBe(64);
    expect(decoded.payload?.id).toBe(116739188629507992n);
  });

  test("framer uses the expected header layout", () => {
    const framer = new TcpPacketFramer();
    const packet = framer.pack({
      ver: 10,
      cmd: 1,
      seq: 0x1234,
      opcode: 0x4567,
      flags: 4,
      payloadBytes: Uint8Array.from([1, 2, 3]),
    });
    expect(Array.from(packet.slice(0, 10))).toEqual([10, 1, 0x12, 0x34, 0x45, 0x67, 4, 0, 0, 3]);
    expect(framer.unpack(packet)?.header.flags).toBe(4);
    expect(framer.unpack(packet.slice(0, 5))).toBeNull();
    expect(framer.unpack(packet.slice(0, 11))).toBeNull();
  });

  test("MessagePack normalizes keys", () => {
    const codec = new MsgpackPayloadCodec();
    const decoded = codec.decode(Uint8Array.from([0x81, 0x01, 0x81, 0x02, 0xa2, 0x6f, 0x6b]));
    expect(decoded["1"]).toEqual({ "2": "ok" });
  });

  test("LZ4 and Zstandard decode with output limits", () => {
    const lz4 = new Lz4BlockCompression();
    expect(
      new TextDecoder().decode(lz4.decompress(Uint8Array.from([0x50, ...Buffer.from("hello")]))),
    ).toBe("hello");
    expect(() => lz4.decompress(Uint8Array.from([0x00, 0x00, 0x00]))).toThrow("zero offset");
    expect(() => lz4.decompress(Uint8Array.from([0x50, 1]))).toThrow("out of bounds");

    const source = Buffer.from("zstandard fixture".repeat(20));
    const compressed = Bun.zstdCompressSync(source);
    expect(Buffer.from(new ZstdCompression().decompress(compressed)).equals(source)).toBe(true);
    expect(() => new ZstdCompression().decompress(compressed, 10)).toThrow("output too large");

    const payload = encode({ hello: "world" });
    const zstdPayload = Bun.zstdCompressSync(payload);
    expect(new TcpPayloadDecoder().decode(zstdPayload, 0xff)).toEqual({ hello: "world" });
    expect(() => new TcpPayloadDecoder().decode(payload, 0x80)).toThrow("Invalid TCP compression");
  });
});
