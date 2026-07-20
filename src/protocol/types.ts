export type WirePrimitive = null | boolean | number | bigint | string | Uint8Array;
export type WireValue =
  | WirePrimitive
  | WireValue[]
  | { readonly [key: string]: WireValue }
  | ReadonlyMap<WirePrimitive, WireValue>;

export type Payload = Record<string, unknown>;

export interface OutboundFrame {
  readonly ver: number;
  readonly opcode: number;
  readonly cmd?: number;
  readonly seq: number;
  readonly payload?: Payload | null;
  readonly compress?: boolean;
}

export interface InboundFrame {
  readonly opcode: number;
  readonly cmd: number;
  readonly seq: number | null;
  readonly payload: Payload | null;
  readonly raw: Payload | null;
}

export interface TcpPacketHeader {
  readonly ver: number;
  readonly cmd: number;
  readonly seq: number;
  readonly opcode: number;
  readonly flags: number;
  readonly payloadLength: number;
}

export interface PackedPacket {
  readonly header: TcpPacketHeader;
  readonly payloadBytes: Uint8Array;
}

export interface Protocol<Encoded extends string | Uint8Array = string | Uint8Array> {
  readonly version: number;
  encode(frame: OutboundFrame): Encoded;
  decode(raw: Encoded): InboundFrame;
}
