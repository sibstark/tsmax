import { describe, expect, test } from "bun:test";
import type { Socket } from "bun";

import { App, type ConnectionContract } from "../../src/app.ts";
import type { AuthFlow } from "../../src/auth/index.ts";
import { resolveConfig } from "../../src/config.ts";
import {
  ConnectionManager,
  PendingRequests,
  TcpReader,
  WsReader,
} from "../../src/connection/index.ts";
import { Router } from "../../src/dispatch/index.ts";
import { ApiError, ConnectionError, TimeoutError } from "../../src/errors.ts";
import {
  Command,
  Opcode,
  TcpPacketFramer,
  type InboundFrame,
  type OutboundFrame,
  type Protocol,
} from "../../src/protocol/index.ts";
import { defaultSyncState, type SessionInfo, type SessionStore } from "../../src/session/index.ts";
import { AsyncQueue, TcpTransport, type Transport } from "../../src/transport/index.ts";

const inbound = (
  opcode: number,
  payload: Record<string, unknown> = {},
  cmd: number = Command.RESPONSE,
  seq?: number,
): InboundFrame => ({ opcode, cmd, seq: seq ?? 1, payload, raw: payload });

describe("connection primitives", () => {
  test("TCP waits for Bun's open callback and configures TLS SNI", async () => {
    const captured: Bun.TCPSocketConnectOptions<undefined>[] = [];
    const written: number[] = [];
    let flushes = 0;
    let attempts = 0;
    const socket = {
      readyState: 1,
      write: (_data: Uint8Array, offset = 0, length?: number) => {
        attempts += 1;
        if (attempts === 1) return 0;
        const count = Math.min(length ?? 0, 2);
        written.push(offset, count);
        return count;
      },
      flush: () => {
        flushes += 1;
      },
      end: () => 0,
    } as unknown as Socket<undefined>;
    const connector = async (
      options: Bun.TCPSocketConnectOptions<undefined>,
    ): Promise<Socket<undefined>> => {
      captured.push(options);
      setTimeout(() => void options.socket.open?.(socket), 0);
      return socket;
    };
    const transport = new TcpTransport("api.oneme.ru", 443, true, null, connector);
    await transport.connect();
    expect(captured[0]?.tls).toEqual({ serverName: "api.oneme.ru" });
    await transport.send(Uint8Array.from([1, 2, 3]));
    expect(written).toEqual([0, 2, 2, 1]);
    expect(flushes).toBe(1);
    await transport.close();
  });

  test("pending requests resolve, timeout, discard, and cancel", async () => {
    const pending = new PendingRequests();
    const first = pending.create(1);
    expect(pending.resolve(1, inbound(1))).toBe(true);
    expect((await first).opcode).toBe(1);
    expect(pending.resolve(1, inbound(1))).toBe(false);

    const discarded = pending.create(2);
    pending.discard(2);
    expect(pending.resolve(2, inbound(2))).toBe(false);
    void discarded.catch(() => undefined);

    const cancelled = pending.create(3);
    pending.cancelAll(new ConnectionError("lost"));
    expect(cancelled).rejects.toThrow("lost");

    const timed = pending.create(4, 0);
    expect(timed).rejects.toBeInstanceOf(TimeoutError);
  });

  test("async queue and readers preserve framing", async () => {
    const queue = new AsyncQueue<Uint8Array>();
    queue.push(Uint8Array.from([1]));
    expect(await queue.shift()).toEqual(Uint8Array.from([1]));
    const waiting = queue.shift();
    queue.fail(new Error("queue failed"));
    expect(waiting).rejects.toThrow("queue failed");
    queue.reset();
    queue.push(Uint8Array.from([2]));
    expect(await queue.shift()).toEqual(Uint8Array.from([2]));

    const framer = new TcpPacketFramer();
    const packet = framer.pack({
      ver: 10,
      cmd: Command.REQUEST,
      seq: 1,
      opcode: Opcode.PING,
      flags: 0,
      payloadBytes: Uint8Array.from([1, 2, 3]),
    });
    const chunks = [packet.slice(0, 10), packet.slice(10)];
    const transport = {
      connected: true,
      connect: async () => undefined,
      close: async () => undefined,
      send: async () => undefined,
      recv: async () => chunks.shift() as Uint8Array,
    } satisfies Transport<Uint8Array>;
    expect(await new TcpReader(transport).read()).toEqual(packet);
    const ws = new WsReader({
      connected: true,
      connect: async () => undefined,
      close: async () => undefined,
      send: async () => undefined,
      recv: async () => "message",
    });
    expect(await ws.read()).toBe("message");
  });

  test("manager sends requests, sequences, and guards closed transport", async () => {
    class FakeProtocol implements Protocol<string> {
      readonly version = 1;
      encode(frame: OutboundFrame): string {
        return `${frame.seq}:${frame.opcode}`;
      }
      decode(raw: string): InboundFrame {
        const [seq, opcode] = raw.split(":").map(Number);
        return inbound(opcode ?? 0, { ok: true }, Command.RESPONSE, seq ?? 0);
      }
    }
    const sent: string[] = [];
    const transport: Transport<string> = {
      connected: true,
      connect: async () => undefined,
      close: async () => undefined,
      send: async (value) => void sent.push(value),
      recv: async () => await new Promise<string>(() => undefined),
    };
    const manager = new ConnectionManager(
      { read: () => transport.recv() },
      transport,
      new FakeProtocol(),
    );
    const request = manager.request({ ver: 1, opcode: 99, seq: 7, payload: {} });
    manager.requests.resolve(7, inbound(99, { done: true }, Command.RESPONSE, 7));
    expect((await request).payload).toEqual({ done: true });
    expect(sent).toEqual(["7:99"]);
    expect(manager.nextSequence()).toBe(0);
    for (let index = 0; index < 0xffff; index += 1) manager.nextSequence();
    expect(manager.nextSequence()).toBe(0);
    Object.defineProperty(transport, "connected", { value: false });
    expect(manager.send({ ver: 1, opcode: 1, seq: 1 })).rejects.toThrow("not open");
  });
});

class MemoryStore implements SessionStore {
  session: SessionInfo | null = null;
  closed = false;
  saveSession(session: SessionInfo): Promise<void> {
    this.session = structuredClone(session);
    return Promise.resolve();
  }
  updateToken(_oldToken: string, newToken: string): Promise<void> {
    if (this.session) this.session.token = newToken;
    return Promise.resolve();
  }
  loadSession(): Promise<SessionInfo | null> {
    return Promise.resolve(this.session);
  }
  loadSessionByDeviceId(deviceId: string): Promise<SessionInfo | null> {
    return Promise.resolve(this.session?.deviceId === deviceId ? this.session : null);
  }
  loadSessionByPhone(phone: string): Promise<SessionInfo | null> {
    return Promise.resolve(this.session?.phone === phone ? this.session : null);
  }
  deleteSession(): Promise<void> {
    this.session = null;
    return Promise.resolve();
  }
  deleteAllSessions(): Promise<void> {
    this.session = null;
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

class FakeConnection implements ConnectionContract {
  readonly protocol = { version: 10 };
  isOpen = false;
  onEvent: ((frame: InboundFrame) => void | Promise<void>) | null = null;
  onClose: ((error: Error | null) => void) | null = null;
  readonly calls: OutboundFrame[] = [];
  open(): Promise<void> {
    this.isOpen = true;
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.isOpen = false;
    return Promise.resolve();
  }
  async request(frame: OutboundFrame): Promise<InboundFrame> {
    this.calls.push(frame);
    if (frame.opcode === Opcode.LOGIN) {
      return inbound(Opcode.LOGIN, {
        profile: { contact: { id: 9n, names: [{ firstName: "Me" }] }, profileOptions: [] },
        chats: [],
        contacts: [],
        messages: {},
        token: "rotated",
        time: 100,
        config: { hash: "hash" },
      });
    }
    return inbound(frame.opcode);
  }
  waitClosed(): Promise<void> {
    return Promise.resolve();
  }
  nextSequence(): number {
    return this.calls.length;
  }
}

describe("App runtime", () => {
  test("authenticates, persists a PyMax session, handles attach events, and closes", async () => {
    const store = new MemoryStore();
    const connection = new FakeConnection();
    const flow: AuthFlow = { authenticate: async () => ({ token: "fresh" }) };
    const config = resolveConfig({
      phone: "+79990000000",
      extra: { store, telemetry: false, deviceId: "device", mtInstanceId: "instance" },
    });
    const app = new App<never>(connection, config, flow, new Router<never>());
    app.bindClient({} as never);
    await app.start();
    expect(app.me?.contact.id).toBe(9n);
    expect(app.session?.token).toBe("rotated");
    expect(store.session?.sync).toEqual({
      ...defaultSyncState(),
      chatsSync: 100,
      contactsSync: 100,
      draftsSync: 100,
      presenceSync: 100,
      configHash: "hash",
    });

    const waiter = app.createAttachmentWaiter("fileId", 42, 1);
    await connection.onEvent?.(inbound(Opcode.NOTIF_ATTACH, { fileId: 42 }, Command.REQUEST));
    await waiter.promise;
    waiter.cancel();

    await app.close();
    expect(store.closed).toBe(true);
    expect(connection.isOpen).toBe(false);
  });

  test("invoke converts wire errors to ApiError", async () => {
    const store = new MemoryStore();
    const connection = new FakeConnection();
    connection.request = async (frame) =>
      inbound(frame.opcode, { error: "denied", message: "No" }, Command.ERROR, frame.seq);
    const app = new App<never>(
      connection,
      resolveConfig({ extra: { store, telemetry: false } }),
      { authenticate: async () => ({ token: null }) },
      new Router<never>(),
    );
    expect(app.invoke(99)).rejects.toBeInstanceOf(ApiError);
  });
});
