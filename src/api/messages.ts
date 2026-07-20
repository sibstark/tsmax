import type { SendAttachment } from "../files/index.ts";
import { formatMarkdown } from "../formatting/index.ts";
import { Opcode } from "../protocol/index.ts";
import {
  Message,
  asRecord,
  parseReactionInfo,
  parseReadState,
  toMaxId,
  type EditMessageOptions,
  type ForwardMessageOptions,
  type HistoryOptions,
  type MaxId,
  type MessageActions,
  type ReactionInfo,
  type ReadState,
  type SendMessageOptions,
} from "../types/index.ts";
import { listItem, payload, payloadItem, requiredItem } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";
import type { UploadApi, UploadedAttachment } from "./uploads.ts";

export class MessageApi implements MessageActions {
  private previousCid = Date.now();

  constructor(
    private readonly app: ApiRuntime,
    private readonly uploads: UploadApi,
  ) {}

  async sendMessage(options: SendMessageOptions): Promise<Message | null> {
    const formatted = formatMarkdown(options.text);
    const attaches = await this.uploadAttachments(
      options.attachments as readonly SendAttachment[] | null,
    );
    const link = options.replyTo ? { type: "REPLY", messageId: options.replyTo } : undefined;
    const frame = await this.app.invoke(Opcode.MSG_SEND, {
      chatId: options.chatId,
      message: {
        text: formatted.text,
        cid: this.nextCid(),
        elements: formatted.elements,
        attaches,
        ...(link ? { link } : {}),
      },
      notify: options.notify ?? true,
    });
    return this.parseMessage(payload(frame));
  }

  async forwardMessage(options: ForwardMessageOptions): Promise<Message | null> {
    const frame = await this.app.invoke(Opcode.MSG_SEND, {
      chatId: options.chatId,
      message: {
        cid: -this.nextCid(),
        link: {
          type: "FORWARD",
          messageId: options.messageId.toString(),
          chatId: options.sourceChatId ?? options.chatId,
        },
        attaches: [],
      },
      notify: options.notify ?? true,
    });
    return this.parseMessage(payload(frame));
  }

  async getMessages(chatId: MaxId, messageIds: MaxId[]): Promise<Message[]> {
    const frame = await this.app.invoke(Opcode.MSG_GET, { chatId, messageIds });
    return listItem(frame, "messages").map((item) => {
      const message = this.app.bindMessage(Message.fromPayload(item));
      message.chatId ??= chatId;
      return message;
    });
  }

  async getMessage(chatId: MaxId, messageId: MaxId): Promise<Message | null> {
    return (await this.getMessages(chatId, [messageId]))[0] ?? null;
  }

  async editMessage(options: EditMessageOptions): Promise<Message> {
    const formatted = formatMarkdown(options.text);
    const frame = await this.app.invoke(Opcode.MSG_EDIT, {
      chatId: options.chatId,
      messageId: options.messageId,
      text: formatted.text,
      elements: formatted.elements,
      attachments: await this.uploadAttachments(
        options.attachments as readonly SendAttachment[] | null,
      ),
    });
    const message = this.app.bindMessage(Message.fromPayload(requiredItem(frame, "message")));
    message.chatId ??= options.chatId;
    return message;
  }

  async fetchHistory(options: HistoryOptions): Promise<Message[] | null> {
    const frame = await this.app.invoke(Opcode.CHAT_HISTORY, {
      chatId: options.chatId,
      forward: options.forward ?? 0,
      backward: options.backward ?? 40,
      backwardTime: options.backwardTime ?? 0,
      forwardTime: options.forwardTime ?? 0,
      from: options.from ?? Date.now(),
      itemType: options.itemType ?? "REGULAR",
      getChat: options.getChat ?? false,
      getMessages: options.getMessages ?? true,
      interactive: options.interactive ?? false,
    });
    const result = listItem(frame, "messages").map((item) =>
      this.app.bindMessage(Message.fromPayload(item)),
    );
    return result.length > 0 ? result : null;
  }

  async deleteMessage(options: {
    chatId: MaxId;
    messageIds: MaxId[];
    forMe: boolean;
  }): Promise<boolean> {
    await this.app.invoke(Opcode.MSG_DELETE, options);
    return true;
  }

  async pinMessage(options: {
    chatId: MaxId;
    messageId: MaxId;
    notifyPin: boolean;
  }): Promise<boolean> {
    await this.app.invoke(Opcode.CHAT_UPDATE, {
      chatId: options.chatId,
      notifyPin: options.notifyPin,
      pinMessageId: options.messageId,
    });
    return true;
  }

  async readMessage(messageId: MaxId, chatId: MaxId): Promise<ReadState> {
    const frame = await this.app.invoke(Opcode.CHAT_MARK, {
      type: "READ_MESSAGE",
      chatId,
      messageId,
      mark: Date.now(),
    });
    return parseReadState(payload(frame));
  }

  async addReaction(
    chatId: MaxId,
    messageId: MaxId,
    reaction: string,
  ): Promise<ReactionInfo | null> {
    const frame = await this.app.invoke(Opcode.MSG_REACTION, {
      chatId,
      messageId: messageId.toString(),
      reaction: { id: reaction },
    });
    return parseReactionInfo(payloadItem(frame, "reactionInfo"));
  }

  async removeReaction(chatId: MaxId, messageId: MaxId): Promise<ReactionInfo | null> {
    const frame = await this.app.invoke(Opcode.MSG_CANCEL_REACTION, {
      chatId,
      messageId: messageId.toString(),
    });
    return parseReactionInfo(payloadItem(frame, "reactionInfo"));
  }

  async getReactions(chatId: MaxId, messageIds: MaxId[]): Promise<Map<MaxId, ReactionInfo> | null> {
    const frame = await this.app.invoke(Opcode.MSG_GET_REACTIONS, {
      chatId,
      messageIds: messageIds.map(String),
    });
    const raw = payloadItem(frame, "messagesReactions");
    if (!raw) return null;
    const result = new Map<MaxId, ReactionInfo>();
    for (const [id, info] of Object.entries(asRecord(raw))) {
      const parsed = parseReactionInfo(info);
      if (parsed) result.set(toMaxId(id), parsed);
    }
    return result;
  }

  async getVideoById(
    chatId: MaxId,
    messageId: MaxId,
    videoId: number,
  ): Promise<Record<string, unknown> | null> {
    const frame = await this.app.invoke(Opcode.VIDEO_PLAY, {
      chatId,
      messageId: messageId.toString(),
      videoId,
    });
    return frame.payload;
  }

  async getFileById(
    chatId: MaxId,
    messageId: MaxId,
    fileId: number,
  ): Promise<Record<string, unknown> | null> {
    const frame = await this.app.invoke(Opcode.FILE_DOWNLOAD, {
      chatId,
      messageId: messageId.toString(),
      fileId,
    });
    return frame.payload;
  }

  private nextCid(): bigint {
    const next = Math.max(Date.now(), this.previousCid + 1);
    this.previousCid = next;
    return BigInt(next);
  }

  private async uploadAttachments(
    attachments?: readonly SendAttachment[] | null,
  ): Promise<UploadedAttachment[]> {
    const result: UploadedAttachment[] = [];
    for (const attachment of attachments ?? []) result.push(await this.uploads.upload(attachment));
    return result;
  }

  private parseMessage(value: unknown): Message | null {
    if (!value) return null;
    const data = asRecord(value);
    const candidate = data.message ?? value;
    return this.app.bindMessage(Message.fromPayload(candidate));
  }
}
