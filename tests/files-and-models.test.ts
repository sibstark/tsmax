import { describe, expect, test } from "bun:test";

import { File, Photo } from "../src/files/index.ts";
import { formatMarkdown } from "../src/formatting/index.ts";
import {
  Chat,
  Message,
  User,
  parseReactionInfo,
  parseReadState,
  type ForwardMessageOptions,
} from "../src/types/index.ts";

describe("files, formatting and domain models", () => {
  test("raw files expose size and chunks", async () => {
    const file = new File({ raw: Uint8Array.from([1, 2, 3, 4, 5]), name: "a.bin" });
    expect(await file.size()).toBe(5);
    const chunks: number[][] = [];
    for await (const chunk of file.chunks(2)) chunks.push(Array.from(chunk));
    expect(chunks).toEqual([[1, 2], [3, 4], [5]]);
    expect(() => new Photo({ raw: Uint8Array.from([1]), name: "bad.txt" })).toThrow();
    expect(new Photo({ raw: Uint8Array.from([1]), name: "ok.jpg" }).format.mimeType).toBe(
      "image/jpeg",
    );
  });

  test("markdown uses UTF-16 offsets", () => {
    const result = formatMarkdown("Hi 😀 **bold** [site](https://example.com)");
    expect(result.text).toBe("Hi 😀 bold site");
    expect(result.elements.map((item) => item.type)).toEqual(["STRONG", "LINK"]);
    expect(result.elements[0]?.from).toBe(6);
    const blocks = formatMarkdown(
      "# Heading\n> Quote\n`code` _em_ __under__ ~~gone~~\n```block```",
    );
    expect(blocks.text).toBe("Heading\nQuote\ncode em under gone\nblock");
    expect(blocks.elements.map((item) => item.type)).toEqual([
      "HEADING",
      "QUOTE",
      "MONOSPACED",
      "EMPHASIZED",
      "UNDERLINE",
      "STRIKETHROUGH",
      "CODE",
    ]);
    expect(formatMarkdown("[broken](url").text).toBe("[broken](url");
  });

  test("message IDs stay bigint and bound methods delegate", async () => {
    const calls: unknown[] = [];
    const message = Message.fromPayload({
      id: "116739188629507992",
      chatId: 10,
      text: "hello",
      time: 1,
      type: "MESSAGE",
      attaches: [{ _type: "FUTURE" }],
    }).bind({
      sendMessage: async (options) => {
        calls.push(options);
        return null;
      },
      forwardMessage: async () => null,
      editMessage: async () => message,
      deleteMessage: async () => true,
      pinMessage: async () => true,
      readMessage: async () => ({ unread: 0, mark: 1 }),
      addReaction: async () => null,
      removeReaction: async () => null,
      getReactions: async () => null,
      getMessages: async () => [],
      fetchHistory: async () => [],
    });
    expect(message.id).toBe(116739188629507992n);
    expect(message.attaches[0]?.type).toBe("FUTURE");
    await message.reply("ok");
    expect(calls).toHaveLength(1);
  });

  test("message event envelopes preserve outer context", () => {
    const message = Message.fromPayload({
      chatId: "116980257519122462",
      prevMessageId: "116980257519122461",
      ttl: true,
      unread: 2,
      mark: 3,
      message: {
        id: "116980257519122463",
        chatId: 1,
        text: "Channel post",
        time: 1,
        type: "CHANNEL",
      },
    });
    expect(message.chatId).toBe(116980257519122462n);
    expect(message.previousMessageId).toBe(116980257519122461n);
    expect(message.ttl).toBe(true);
    expect(message.unread).toBe(2);
    expect(message.mark).toBe(3);
    expect(message.raw.chatId).toBe("116980257519122462");

    expect(
      Message.fromPayload({
        message: {
          id: 2,
          chatId: 10,
          text: "Nested",
          time: 1,
          type: "MESSAGE",
        },
      }).chatId,
    ).toBe(10n);
  });

  test("forward links expose their source message and inherit source chat context", async () => {
    const message = Message.fromPayload({
      id: "117026657427147737",
      chatId: "-68062315746578",
      text: "",
      time: 1,
      type: "CHANNEL",
      attaches: [],
      link: {
        type: "FORWARD",
        chatId: "-71736066582604",
        chatName: "Доктор 24",
        chatLink: "https://max.ru/doctor24",
        chatIconUrl: "https://example.com/icon.jpg",
        chatAccessType: "PUBLIC",
        messageId: "117026657427140000",
        message: {
          id: "117026657427140000",
          text: "Forwarded text",
          time: 1,
          type: "CHANNEL",
          attaches: [{ _type: "PHOTO", photoId: "photo-1" }],
        },
      },
    });

    expect(message.link?.type).toBe("FORWARD");
    expect(message.link?.chatId).toBe(-71736066582604n);
    expect(message.link?.chatName).toBe("Доктор 24");
    expect(message.link?.chatLink).toBe("https://max.ru/doctor24");
    expect(message.link?.chatIconUrl).toBe("https://example.com/icon.jpg");
    expect(message.link?.chatAccessType).toBe("PUBLIC");
    expect(message.link?.messageId).toBe(117026657427140000n);
    expect(message.link?.message?.chatId).toBe(-71736066582604n);
    expect(message.link?.message?.text).toBe("Forwarded text");
    expect(message.link?.message?.attaches[0]?.type).toBe("PHOTO");
    expect(message.link?.raw.chatName).toBe("Доктор 24");

    const forwards: unknown[] = [];
    message.bind({
      forwardMessage: async (options: ForwardMessageOptions) => {
        forwards.push(options);
        return null;
      },
    } as never);
    await message.link?.message?.forward(20n, false);
    expect(forwards).toEqual([
      {
        chatId: 20n,
        messageId: 117026657427140000n,
        sourceChatId: -71736066582604n,
        notify: false,
      },
    ]);
  });

  test("malformed and cyclic forward links do not break their parent message", () => {
    const malformed = Message.fromPayload({
      id: 1,
      chatId: 10,
      text: "outer",
      time: 1,
      type: "CHANNEL",
      link: {
        type: "FORWARD",
        chatId: "not-an-id",
        message: { id: "not-an-id" },
      },
    });
    expect(malformed.text).toBe("outer");
    expect(malformed.link?.chatId).toBeNull();
    expect(malformed.link?.message).toBeNull();
    expect(malformed.link?.raw.chatId).toBe("not-an-id");

    const cyclic: Record<string, unknown> = {
      id: 2,
      chatId: 10,
      text: "cycle",
      time: 1,
      type: "CHANNEL",
    };
    cyclic.link = { type: "FORWARD", chatId: 10, message: cyclic };
    const parsed = Message.fromPayload(cyclic);
    expect(parsed.link?.message).toBeNull();
  });

  test("user accepts bot field variants", () => {
    const user = User.fromPayload({ id: 5, names: [], gender: 1, webApp: "https://example.com" });
    expect(user.gender).toBe(1);
    expect(user.webApp).toBe("https://example.com");
  });

  test("bound message, chat, and user helpers delegate every operation", async () => {
    const calls: string[] = [];
    const reaction = { totalCount: 1, counters: [], yourReaction: "👍" };
    const source = Message.fromPayload({
      id: 7n,
      chatId: 10n,
      text: "x",
      time: 1,
      type: "MESSAGE",
    });
    const messages = {
      sendMessage: async () => (calls.push("send"), source),
      forwardMessage: async () => (calls.push("forward"), source),
      editMessage: async () => (calls.push("edit"), source),
      deleteMessage: async () => (calls.push("delete"), true),
      pinMessage: async () => (calls.push("pin"), true),
      readMessage: async () => (calls.push("read"), { unread: 0, mark: 1 }),
      addReaction: async () => (calls.push("react"), reaction),
      removeReaction: async () => (calls.push("unreact"), reaction),
      getReactions: async () => (calls.push("reactions"), new Map([[7n, reaction]])),
      getMessages: async () => (calls.push("getMessages"), [source]),
      fetchHistory: async () => (calls.push("history"), [source]),
    };
    source.bind(messages);
    await source.answer("a");
    await source.forward(20n);
    await source.edit("e", []);
    await source.pin();
    await source.delete();
    await source.read();
    await source.react("👍");
    await source.unreact();
    expect(await source.getReactions()).toEqual(reaction);

    const chatOps = {
      leaveGroup: async () => void calls.push("leaveGroup"),
      leaveChannel: async () => void calls.push("leaveChannel"),
      deleteChat: async () => (calls.push("deleteChat"), true),
      inviteUsersToGroup: async () => (calls.push("invite"), null),
      removeUsersFromGroup: async () => (calls.push("removeUsers"), null),
    };
    const chat = Chat.fromPayload({
      id: 10n,
      type: "CHAT",
      status: "ACTIVE",
      participants: new Map([[1n, 1]]),
      lastMessage: source.raw,
      pinnedMessage: source.raw,
    }).bind(messages, chatOps);
    await chat.answer("a");
    await chat.history();
    expect((await chat.getMessage(7n))?.id).toBe(7n);
    expect(await chat.getMessages([7n])).toHaveLength(1);
    await chat.leave();
    await chat.delete();
    await chat.invite([2n]);
    await chat.removeUsers([2n]);

    const user = User.fromPayload({
      id: 5n,
      names: [{ firstName: "A", lastName: "B", name: "A B" }],
    }).bind({
      addContact: async () => (calls.push("addContact"), user),
      removeContact: async () => (calls.push("removeContact"), true),
      getChatId: () => 3n,
    });
    expect((await user.addContact()).id).toBe(5n);
    expect(await user.removeContact()).toBe(true);
    expect(user.getChatId(1n)).toBe(3n);
    expect(calls).toContain("leaveGroup");
  });

  test("domain guards and parsers reject invalid use", async () => {
    const unbound = Message.fromPayload({ id: 1n, text: "x", time: 0, type: "MESSAGE" });
    expect(unbound.answer("x")).rejects.toThrow("not bound");
    const noChat = Message.fromPayload({ id: 1n, text: "x", time: 0, type: "MESSAGE" }).bind({
      sendMessage: async () => null,
    } as never);
    expect(noChat.answer("x")).rejects.toThrow("no chatId");
    expect(Chat.fromPayload({ id: 1n, type: "DIALOG", status: "ACTIVE" }).leave()).rejects.toThrow(
      "not bound",
    );
    expect(User.fromPayload({ id: 1n, names: [] }).addContact()).rejects.toThrow("not bound");
    expect(parseReactionInfo(null)).toBeNull();
    expect(parseReactionInfo({ totalCount: 1, counters: [{ count: 1, reaction: "x" }] })).toEqual({
      totalCount: 1,
      counters: [{ count: 1, reaction: "x" }],
      yourReaction: null,
    });
    expect(parseReadState({ unread: 2, mark: 3 })).toEqual({ unread: 2, mark: 3 });
  });
});
