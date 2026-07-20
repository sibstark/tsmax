import { afterEach, describe, expect, mock, test } from "bun:test";

import { ApiFacade, type ApiRuntime } from "../../src/api/index.ts";
import { resolveConfig } from "../../src/config.ts";
import type { InboundFrame } from "../../src/protocol/index.ts";
import { defaultSyncState } from "../../src/session/index.ts";
import type { SessionInfo, SessionStore } from "../../src/session/index.ts";
import { Profile } from "../../src/types/index.ts";
import type { Chat, Message, User } from "../../src/types/index.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  mock.restore();
});

class MemoryStore implements SessionStore {
  current: SessionInfo | null = null;
  async saveSession(session: SessionInfo) {
    this.current = structuredClone(session);
  }
  async updateToken(oldToken: string, newToken: string) {
    if (this.current?.token === oldToken) this.current.token = newToken;
  }
  async loadSession() {
    return this.current;
  }
  async loadSessionByDeviceId(deviceId: string) {
    return this.current?.deviceId === deviceId ? this.current : null;
  }
  async loadSessionByPhone(phone: string) {
    return this.current?.phone === phone ? this.current : null;
  }
  async deleteSession(token: string) {
    if (this.current?.token === token) this.current = null;
  }
  async deleteAllSessions() {
    this.current = null;
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeRuntime implements ApiRuntime {
  readonly store = new MemoryStore();
  readonly config = resolveConfig({ phone: "+79990000000", extra: { telemetry: false } });
  readonly api = new ApiFacade(this);
  session: SessionInfo | null = {
    token: "session-token",
    deviceId: "device",
    phone: "+79990000000",
    mtInstanceId: "instance",
    sync: defaultSyncState(),
  };
  me: Profile | null = null;
  calls: Array<{ opcode: number; payload: Record<string, unknown> }> = [];
  responder: (opcode: number, payload: Record<string, unknown>) => Record<string, unknown> =
    () => ({});

  async invoke(opcode: number, payload: Record<string, unknown> = {}): Promise<InboundFrame> {
    this.calls.push({ opcode, payload });
    const response = this.responder(opcode, payload);
    return { opcode, cmd: 1, seq: 1, payload: response, raw: response };
  }
  bindMessage(message: Message): Message {
    return message.bind(this.api.messages);
  }
  bindChat(chat: Chat): Chat {
    return chat.bind(this.api.messages, this.api.chats);
  }
  bindUser(user: User): User {
    return user.bind(this.api.users);
  }
}

const messagePayload = (id: bigint, chatId = 100n, text = "hello") => ({
  id,
  chatId,
  text,
  time: Date.now(),
  type: "MESSAGE",
  attaches: [],
});
const userPayload = (id: bigint) => ({ id, names: [{ firstName: `User${id}` }] });
const chatPayload = (id: bigint) => ({
  id,
  type: "CHAT",
  status: "ACTIVE",
  owner: 1n,
  participants: { "1": 1 },
  title: `Chat${id}`,
});
const profilePayload = { contact: userPayload(1n), profileOptions: [2] };

describe("API services", () => {
  test("message operations build wire-compatible payloads", async () => {
    const app = new FakeRuntime();
    app.responder = (opcode) => {
      if (opcode === 71) return { messages: [messagePayload(5n)] };
      if (opcode === 67) return { message: messagePayload(5n, 100n, "edited") };
      if (opcode === 49) return { messages: [messagePayload(6n)] };
      if (opcode === 178 || opcode === 179) {
        return { reactionInfo: { totalCount: 1, counters: [{ count: 1, reaction: "👍" }] } };
      }
      if (opcode === 180) return { messagesReactions: { "5": { totalCount: 1, counters: [] } } };
      if (opcode === 50) return { unread: 0, mark: 123 };
      return messagePayload(5n);
    };
    const sent = await app.api.messages.sendMessage({
      chatId: 100n,
      text: "Hi **bold**",
      replyTo: 4n,
    });
    expect(sent?.id).toBe(5n);
    expect(app.calls[0]?.payload.message).toMatchObject({ text: "Hi bold" });
    await app.api.messages.forwardMessage({ chatId: 200n, sourceChatId: 100n, messageId: 5n });
    expect((app.calls[1]?.payload.message as Record<string, unknown>).link).toMatchObject({
      messageId: "5",
      chatId: 100n,
    });
    expect((await app.api.messages.getMessage(100n, 5n))?.chatId).toBe(100n);
    expect(
      (await app.api.messages.editMessage({ chatId: 100n, messageId: 5n, text: "edited" })).text,
    ).toBe("edited");
    expect((await app.api.messages.fetchHistory({ chatId: 100n }))?.[0]?.id).toBe(6n);
    expect(
      await app.api.messages.deleteMessage({ chatId: 100n, messageIds: [5n], forMe: false }),
    ).toBe(true);
    expect(
      await app.api.messages.pinMessage({ chatId: 100n, messageId: 5n, notifyPin: true }),
    ).toBe(true);
    expect((await app.api.messages.readMessage(5n, 100n)).mark).toBe(123);
    expect((await app.api.messages.addReaction(100n, 5n, "👍"))?.totalCount).toBe(1);
    expect((await app.api.messages.removeReaction(100n, 5n))?.totalCount).toBe(1);
    expect((await app.api.messages.getReactions(100n, [5n]))?.get(5n)?.totalCount).toBe(1);
  });

  test("chat service caches and mutates chats", async () => {
    const app = new FakeRuntime();
    app.responder = (opcode, request) => {
      if (opcode === 64) return { chat: chatPayload(10n), message: messagePayload(2n, 10n) };
      if (opcode === 48) return { chats: (request.chatIds as bigint[]).map(chatPayload) };
      if (opcode === 53) return { chats: [chatPayload(11n)] };
      if (opcode === 59) return { members: [{ id: 1n }] };
      return { chat: chatPayload(10n) };
    };
    expect((await app.api.chats.createGroup("Group", [1n]))?.[0].id).toBe(10n);
    expect((await app.api.chats.getChat(12n)).id).toBe(12n);
    expect((await app.api.chats.fetchChats())[0]?.id).toBe(11n);
    expect((await app.api.chats.inviteUsersToGroup(10n, [2n]))?.id).toBe(10n);
    expect((await app.api.chats.removeUsersFromGroup(10n, [2n]))?.id).toBe(10n);
    await app.api.chats.changeGroupSettings(10n, { allCanPinMessage: true });
    await app.api.chats.changeGroupProfile(10n, "Renamed", "Description");
    expect((await app.api.chats.resolveGroupByLink("https://max.ru/join/code"))?.id).toBe(10n);
    expect((await app.api.chats.joinGroup("join/code")).id).toBe(10n);
    expect((await app.api.chats.joinChannel("code")).id).toBe(10n);
    expect((await app.api.chats.reworkInviteLink(10n)).id).toBe(10n);
    expect(await app.api.chats.getJoinRequests(10n)).toEqual([{ id: 1n }]);
    expect((await app.api.chats.confirmJoinRequest(10n, 2n))?.id).toBe(10n);
    expect((await app.api.chats.declineJoinRequest(10n, 2n))?.id).toBe(10n);
    await app.api.chats.leaveGroup(10n);
    expect(await app.api.chats.deleteChat(10n)).toBe(true);
  });

  test("users, account, bots, and 2FA methods", async () => {
    const app = new FakeRuntime();
    app.store.current = app.session;
    app.responder = (opcode, request) => {
      if (opcode === 32) return { contacts: (request.contactIds as bigint[]).map(userPayload) };
      if (opcode === 46 || opcode === 34)
        return { contact: userPayload((request.contactId as bigint) ?? 8n) };
      if (opcode === 96) return { sessions: [{ id: "session" }] };
      if (opcode === 21) return { contacts: [userPayload(9n)] };
      if (opcode === 97) return { token: "rotated" };
      if (opcode === 16) return { profile: profilePayload };
      if (opcode === 112) return { trackId: "track" };
      return { ok: true };
    };
    expect((await app.api.users.getUser(7n))?.id).toBe(7n);
    expect((await app.api.users.searchByPhone("+7")).id).toBe(8n);
    expect(await app.api.users.getSessions()).toEqual([{ id: "session" }]);
    expect((await app.api.users.addContact(8n)).id).toBe(8n);
    expect(await app.api.users.removeContact(8n)).toBe(true);
    expect((await app.api.users.importContacts([{ phone: "+7", firstName: "A" }]))[0]?.id).toBe(9n);
    expect(app.api.users.getChatId(1n, 3n)).toBe(2n);
    expect(await app.api.account.changeProfile({ firstName: "Name" })).toBe(true);
    expect(await app.api.account.createFolder("Folder", [10n])).toEqual({ ok: true });
    expect(await app.api.account.getFolders()).toEqual({ ok: true });
    expect(await app.api.account.updateFolder("id", "New")).toEqual({ ok: true });
    expect(await app.api.account.deleteFolder("id")).toEqual({ ok: true });
    expect(await app.api.account.closeAllSessions()).toBe(true);
    expect(app.session?.token).toBe("rotated");
    expect(await app.api.account.logout()).toBe(true);
    expect(await app.api.bots.getBotInitData(1n)).toEqual({ ok: true });
    expect(await app.api.auth.setTwoFactor({ password: "secret", hint: "hint" })).toBe(true);
    expect(await app.api.auth.removeTwoFactor("secret")).toBe(true);
    expect(await app.api.auth.changePassword("old", "new")).toBe(true);
    expect(await app.api.auth.authorizeQrLogin("max://qr")).toBe(true);
    app.me = Profile.fromPayload(profilePayload);
    expect(await app.api.auth.checkTwoFactor()).toBe(true);
  });

  test("auth parses SMS, QR, handshake, registration and login sync", async () => {
    const app = new FakeRuntime();
    app.responder = (opcode) => {
      if (opcode === 17) return { token: "sms", codeLength: 6 };
      if (opcode === 18) return { tokenAttrs: { LOGIN: { token: "login" } } };
      if (opcode === 288) {
        return {
          expiresAt: Date.now() + 10_000,
          pollingInterval: 100,
          qrLink: "max://qr",
          trackId: "qr",
          ttl: 10,
        };
      }
      if (opcode === 289)
        return { status: { expiresAt: Date.now() + 10_000, loginAvailable: true } };
      if (opcode === 291) return { tokenAttrs: { LOGIN: { token: "qr-login" } } };
      if (opcode === 23) return { token: "registered" };
      if (opcode === 19) {
        return {
          profile: profilePayload,
          chats: [chatPayload(10n)],
          contacts: [userPayload(2n)],
          messages: { "10": [messagePayload(5n, 10n)] },
          time: 100,
          config: { hash: "new-hash" },
        };
      }
      return {};
    };
    expect((await app.api.auth.requestCode("+7")).token).toBe("sms");
    expect((await app.api.auth.sendCode("sms", "123456")).loginToken).toBe("login");
    const qr = await app.api.auth.requestQr();
    expect((await app.api.auth.checkQr(qr.trackId)).loginAvailable).toBe(true);
    expect((await app.api.auth.confirmQr(qr.trackId)).loginToken).toBe("qr-login");
    expect(await app.api.auth.confirmRegistration("A", null, "register")).toBe("registered");
    await app.api.auth.handshake("device");
    const login = await app.api.auth.login();
    expect(login.messages.get(10n)?.[0]?.id).toBe(5n);
    expect(app.session?.sync.configHash).toBe("new-hash");
  });

  test("photo and binary uploads", async () => {
    globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/photo")) {
        expect(init?.body).toBeInstanceOf(FormData);
        expect((init?.body as FormData).get("file")).toBeInstanceOf(Blob);
        return Response.json({ photos: { p1: { token: "photo-token" } } });
      }
      expect(init?.body).toBeInstanceOf(Uint8Array);
      expect((init?.body as Uint8Array).byteLength).toBe(3);
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const app = new FakeRuntime();
    app.responder = (opcode) => {
      if (opcode === 80) return { url: "https://upload.invalid/photo?photoIds=p1" };
      if (opcode === 82) {
        return { info: [{ videoId: 4, token: "v", url: "https://upload.invalid/binary" }] };
      }
      return { info: [{ fileId: 5, url: "https://upload.invalid/binary" }] };
    };
    const { Photo, Video, File: MaxFile } = await import("../../src/files/index.ts");
    expect(
      (await app.api.uploads.uploadPhoto(new Photo({ raw: Uint8Array.from([1]), name: "a.jpg" })))
        ._type,
    ).toBe("PHOTO");
    expect(
      (
        await app.api.uploads.uploadVideo(
          new Video({ raw: Uint8Array.from([1, 2, 3]), name: "a.mp4" }),
        )
      )._type,
    ).toBe("VIDEO");
    expect(
      (
        await app.api.uploads.uploadFile(
          new MaxFile({ raw: Uint8Array.from([1, 2, 3]), name: "a.txt" }),
        )
      )._type,
    ).toBe("FILE");
  });
});
