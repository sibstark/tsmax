import { TCP_HEADER_SIZE, TcpPacketFramer } from "../protocol/index.ts";
import { ConnectionError } from "../errors.ts";
import type { Transport } from "../transport/index.ts";

export interface Reader<Raw extends string | Uint8Array> {
  read(): Promise<Raw>;
}

export class TcpReader implements Reader<Uint8Array> {
  constructor(
    private readonly transport: Transport<Uint8Array>,
    private readonly framer = new TcpPacketFramer(),
  ) {}

  async read(): Promise<Uint8Array> {
    const header = await this.transport.recv(TCP_HEADER_SIZE);
    const payloadLength = this.framer.unpackPayloadLength(header);
    if (payloadLength === null) throw new ConnectionError("Incomplete TCP header");
    if (payloadLength === 0) return header;
    const payload = await this.transport.recv(payloadLength);
    const result = new Uint8Array(header.byteLength + payload.byteLength);
    result.set(header);
    result.set(payload, header.byteLength);
    return result;
  }
}

export class WsReader implements Reader<string> {
  constructor(private readonly transport: Transport<string>) {}
  async read(): Promise<string> {
    return await this.transport.recv();
  }
}
