import { TsMaxError } from "../errors.ts";
import { Opcode } from "../protocol/index.ts";
import { Chat, Message, asRecord, type ChatActions, type MaxId } from "../types/index.ts";
import { listItem, payload, payloadItem } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";

export interface GroupSettings {
  allCanPinMessage?: boolean | null;
  onlyOwnerCanChangeIconTitle?: boolean | null;
  onlyAdminCanAddMember?: boolean | null;
  onlyAdminCanCall?: boolean | null;
  membersCanSeePrivateLink?: boolean | null;
}

export class ChatApi implements ChatActions {
  private readonly cache = new Map<MaxId, Chat>();

  constructor(private readonly app: ApiRuntime) {}

  seed(chats: Chat[]): void {
    for (const chat of chats) this.cache.set(chat.id, this.app.bindChat(chat));
  }

  async createGroup(
    name: string,
    participantIds: MaxId[] = [],
    notify = true,
  ): Promise<[Chat, Message] | null> {
    const frame = await this.app.invoke(Opcode.MSG_SEND, {
      message: {
        cid: BigInt(Date.now()),
        attaches: [
          {
            _type: "CONTROL",
            event: "new",
            chatType: "CHAT",
            title: name,
            userIds: participantIds,
          },
        ],
      },
      notify,
    });
    const chatRaw = payloadItem(frame, "chat");
    if (!chatRaw) return null;
    const chat = this.cacheChat(Chat.fromPayload(chatRaw));
    const data = payload(frame);
    const message = this.app.bindMessage(Message.fromPayload(data.message ?? data));
    return [chat, message];
  }

  async inviteUsersToGroup(
    chatId: MaxId,
    userIds: MaxId[],
    showHistory = true,
  ): Promise<Chat | null> {
    return await this.memberAction(chatId, userIds, "add", showHistory);
  }

  async inviteUsersToChannel(
    chatId: MaxId,
    userIds: MaxId[],
    showHistory = true,
  ): Promise<Chat | null> {
    return await this.inviteUsersToGroup(chatId, userIds, showHistory);
  }

  async removeUsersFromGroup(
    chatId: MaxId,
    userIds: MaxId[],
    cleanMsgPeriod = 0,
  ): Promise<Chat | null> {
    const frame = await this.app.invoke(Opcode.CHAT_MEMBERS_UPDATE, {
      chatId,
      userIds,
      operation: "remove",
      cleanMsgPeriod,
    });
    return this.optionalChat(payloadItem(frame, "chat"));
  }

  async changeGroupSettings(chatId: MaxId, settings: GroupSettings): Promise<void> {
    const options: Record<string, boolean> = {};
    const keys: Array<[keyof GroupSettings, string]> = [
      ["allCanPinMessage", "ALL_CAN_PIN_MESSAGE"],
      ["onlyOwnerCanChangeIconTitle", "ONLY_OWNER_CAN_CHANGE_ICON_TITLE"],
      ["onlyAdminCanAddMember", "ONLY_ADMIN_CAN_ADD_MEMBER"],
      ["onlyAdminCanCall", "ONLY_ADMIN_CAN_CALL"],
      ["membersCanSeePrivateLink", "MEMBERS_CAN_SEE_PRIVATE_LINK"],
    ];
    for (const [source, target] of keys) {
      const value = settings[source];
      if (typeof value === "boolean") options[target] = value;
    }
    const frame = await this.app.invoke(Opcode.CHAT_UPDATE, { chatId, options });
    this.optionalChat(payloadItem(frame, "chat"));
  }

  async changeGroupProfile(
    chatId: MaxId,
    name: string | null,
    description: string | null = null,
  ): Promise<void> {
    const frame = await this.app.invoke(Opcode.CHAT_UPDATE, { chatId, theme: name, description });
    this.optionalChat(payloadItem(frame, "chat"));
  }

  async joinGroup(link: string): Promise<Chat> {
    const processed = processJoinLink(link);
    if (!processed) throw new TypeError("Invalid group link");
    return await this.join(processed);
  }

  async joinChannel(link: string): Promise<Chat> {
    return await this.join(processJoinLink(link) ?? link);
  }

  async resolveGroupByLink(link: string): Promise<Chat | null> {
    const processed = processJoinLink(link);
    if (!processed) throw new TypeError("Invalid group link");
    const frame = await this.app.invoke(Opcode.LINK_INFO, { link: processed });
    return this.optionalChat(payloadItem(frame, "chat"));
  }

  async reworkInviteLink(chatId: MaxId): Promise<Chat> {
    const frame = await this.app.invoke(Opcode.CHAT_UPDATE, { revokePrivateLink: true, chatId });
    const chat = this.optionalChat(payloadItem(frame, "chat"));
    if (!chat) throw new TsMaxError("Chat not found in response");
    return chat;
  }

  async getChats(chatIds: MaxId[]): Promise<Chat[]> {
    const missing = chatIds.filter((id) => !this.cache.has(id));
    if (missing.length > 0) {
      const frame = await this.app.invoke(Opcode.CHAT_INFO, { chatIds: missing });
      for (const raw of listItem(frame, "chats")) this.cacheChat(Chat.fromPayload(raw));
    }
    return chatIds.flatMap((id) => {
      const chat = this.cache.get(id);
      return chat ? [chat] : [];
    });
  }

  async getChat(chatId: MaxId): Promise<Chat> {
    const chat = (await this.getChats([chatId]))[0];
    if (!chat) throw new TsMaxError("Chat not found in response");
    return chat;
  }

  async fetchChats(marker = Date.now()): Promise<Chat[]> {
    const frame = await this.app.invoke(Opcode.CHATS_LIST, { marker });
    return listItem(frame, "chats").map((raw) => this.cacheChat(Chat.fromPayload(raw)));
  }

  async leaveGroup(chatId: MaxId): Promise<void> {
    await this.app.invoke(Opcode.CHAT_LEAVE, { chatId });
    this.cache.delete(chatId);
  }

  async leaveChannel(chatId: MaxId): Promise<void> {
    await this.leaveGroup(chatId);
  }

  async deleteChat(chatId: MaxId, forMe = true, lastEventTime = Date.now()): Promise<boolean> {
    await this.app.invoke(Opcode.CHAT_DELETE, { chatId, lastEventTime, forAll: !forMe });
    this.cache.delete(chatId);
    return true;
  }

  async getJoinRequests(chatId: MaxId, count = 100): Promise<Record<string, unknown>[]> {
    return listItem(
      await this.app.invoke(Opcode.CHAT_MEMBERS, { chatId, type: "JOIN_REQUEST", count }),
      "members",
    ).map((item) => asRecord(item));
  }

  async confirmJoinRequests(
    chatId: MaxId,
    userIds: MaxId[],
    showHistory = true,
  ): Promise<Chat | null> {
    return await this.memberAction(chatId, userIds, "add", showHistory, "JOIN_REQUEST");
  }

  async confirmJoinRequest(chatId: MaxId, userId: MaxId, showHistory = true): Promise<Chat | null> {
    return await this.confirmJoinRequests(chatId, [userId], showHistory);
  }

  async declineJoinRequests(chatId: MaxId, userIds: MaxId[]): Promise<Chat | null> {
    return await this.memberAction(chatId, userIds, "remove", null, "JOIN_REQUEST");
  }

  async declineJoinRequest(chatId: MaxId, userId: MaxId): Promise<Chat | null> {
    return await this.declineJoinRequests(chatId, [userId]);
  }

  private async join(link: string): Promise<Chat> {
    const frame = await this.app.invoke(Opcode.CHAT_JOIN, { link });
    const chat = this.optionalChat(payloadItem(frame, "chat"));
    if (!chat) throw new TsMaxError("Chat not found in response");
    return chat;
  }

  private async memberAction(
    chatId: MaxId,
    userIds: MaxId[],
    operation: "add" | "remove",
    showHistory: boolean | null,
    type?: string,
  ): Promise<Chat | null> {
    const frame = await this.app.invoke(Opcode.CHAT_MEMBERS_UPDATE, {
      chatId,
      userIds,
      operation,
      showHistory,
      ...(type ? { type } : {}),
    });
    return this.optionalChat(payloadItem(frame, "chat"));
  }

  private optionalChat(raw: unknown): Chat | null {
    return raw ? this.cacheChat(Chat.fromPayload(raw)) : null;
  }
  private cacheChat(chat: Chat): Chat {
    const bound = this.app.bindChat(chat);
    this.cache.set(bound.id, bound);
    return bound;
  }
}

function processJoinLink(link: string): string | null {
  const index = link.indexOf("join/");
  return index >= 0 ? link.slice(index) : null;
}
