import { describe, expect, test } from "bun:test";

import { Dispatcher, Router } from "../../src/dispatch/index.ts";
import { Command, Opcode } from "../../src/protocol/index.ts";

describe("dispatcher", () => {
  test("routes typed and raw events through filters", async () => {
    const router = new Router<{ name: string }>();
    const dispatcher = new Dispatcher(router);
    dispatcher.bindClient({ name: "client" });
    const calls: string[] = [];
    router.onRaw(() => {
      calls.push("raw");
    });
    router.onMessage(
      (message, client) => {
        calls.push(`${client.name}:${message.text}`);
      },
      (message) => message.text === "hello",
    );
    await dispatcher.dispatch({
      opcode: Opcode.NOTIF_MESSAGE,
      cmd: Command.REQUEST,
      seq: null,
      payload: { id: 116739188629507992n, chatId: 10, text: "hello", time: 1, type: "MESSAGE" },
      raw: null,
    });
    expect(calls).toEqual(["raw", "client:hello"]);
  });

  test("routes nested channel messages and removals with the outer chat ID", async () => {
    const router = new Router<object>();
    const dispatcher = new Dispatcher(router);
    dispatcher.bindClient({});
    const calls: string[] = [];
    router.onMessage((message) => {
      calls.push(`message:${message.chatId}:${message.text}`);
    });
    router.onMessageDelete((event) => {
      calls.push(`delete:${event.chatId}:${event.messageIds.join(",")}:${event.ttl}`);
    });

    await dispatcher.dispatch({
      opcode: Opcode.NOTIF_MESSAGE,
      cmd: Command.REQUEST,
      seq: null,
      payload: {
        chatId: 116980257519122462n,
        message: {
          id: 116980257519122463n,
          text: "Channel post",
          time: 1,
          type: "CHANNEL",
        },
      },
      raw: null,
    });
    await dispatcher.dispatch({
      opcode: Opcode.NOTIF_MESSAGE,
      cmd: Command.REQUEST,
      seq: null,
      payload: {
        chatId: 116980257519122462n,
        ttl: true,
        message: {
          id: 116980257519122464n,
          text: "",
          time: 2,
          type: "CHANNEL",
          status: "REMOVED",
        },
      },
      raw: null,
    });

    expect(calls).toEqual([
      "message:116980257519122462:Channel post",
      "delete:116980257519122462:116980257519122464:true",
    ]);
  });

  test("start, errors, disconnect and unsubscribe", async () => {
    const router = new Router<object>();
    const child = new Router<object>();
    router.includeRouter(child);
    const dispatcher = new Dispatcher(router);
    dispatcher.bindClient({});
    const calls: string[] = [];
    const unsubscribe = child.onStart(() => {
      calls.push("start");
    });
    child.onError((error) => {
      calls.push(error.message);
    });
    child.onDisconnect(() => {
      calls.push("disconnect");
    });
    child.onMessage(() => {
      throw new Error("handler failed");
    });
    await dispatcher.emitStart();
    unsubscribe();
    await dispatcher.emitStart();
    await dispatcher.dispatch({
      opcode: Opcode.NOTIF_MESSAGE,
      cmd: Command.REQUEST,
      seq: null,
      payload: { id: 1, chatId: 2, text: "x", time: 1, type: "MESSAGE" },
      raw: null,
    });
    await dispatcher.emitDisconnect(new Error("down"), true, 1);
    expect(calls).toEqual(["start", "handler failed", "disconnect"]);
  });
});
