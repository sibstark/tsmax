import { Command, Opcode, type InboundFrame } from "../protocol/index.ts";
import {
  Chat,
  Message,
  asArray,
  asBoolean,
  asNumber,
  asRecord,
  optionalMaxId,
  parseReactionInfo,
  toMaxId,
  type MessageDeleteEvent,
  type MessageReadEvent,
  type PresenceEvent,
  type ReactionUpdateEvent,
  type TypingEvent,
} from "../types/index.ts";
import { EventType, type EventMap, type Router } from "./router.ts";

export class Dispatcher<Client> {
  private client: Client | null = null;

  constructor(readonly rootRouter: Router<Client>) {}

  bindClient(client: Client): void {
    this.client = client;
  }

  async emitStart(): Promise<void> {
    const client = this.requireClient();
    for (const router of this.routers()) {
      for (const handler of router.startHandlers) {
        try {
          await handler(client);
        } catch (error) {
          await this.emitError(error, "start", null, router);
        }
      }
    }
  }

  async emitDisconnect(error: Error, reconnect: boolean, delay: number): Promise<void> {
    for (const router of this.routers()) {
      for (const handler of router.disconnectHandlers) {
        try {
          await handler(error, reconnect, delay);
        } catch {
          // Disconnect handlers cannot make reconnect fail.
        }
      }
    }
  }

  async dispatch(frame: InboundFrame): Promise<void> {
    await this.dispatchEvent("raw", frame);
    if (frame.cmd !== Command.REQUEST || !frame.payload) return;
    const resolved = resolveEvent(frame);
    if (resolved) await this.dispatchEvent(resolved.type, resolved.event);
  }

  private async dispatchEvent<Key extends keyof EventMap>(
    type: Key,
    event: EventMap[Key],
  ): Promise<void> {
    const client = this.requireClient();
    for (const router of this.routers()) {
      const entries = router.handlers.get(type) ?? [];
      for (const rawEntry of entries) {
        const entry = rawEntry as {
          handler(event: EventMap[Key], client: Client): void | Promise<void>;
          filters: Array<(event: EventMap[Key]) => boolean | Promise<boolean>>;
        };
        try {
          let matches = true;
          for (const filter of entry.filters) {
            if (!(await filter(event))) {
              matches = false;
              break;
            }
          }
          if (matches) await entry.handler(event, client);
        } catch (error) {
          await this.emitError(error, type, event, router);
        }
      }
    }
  }

  private async emitError(
    error: unknown,
    eventType: keyof EventMap | "start",
    event: unknown,
    source: Router<Client>,
  ): Promise<void> {
    const failure = error instanceof Error ? error : new Error(String(error));
    const client = this.requireClient();
    let handled = false;
    for (const router of this.routers()) {
      for (const handler of router.errorHandlers) {
        handled = true;
        await handler(failure, { client, eventType, event, router: source });
      }
    }
    if (!handled) throw failure;
  }

  private *routers(router = this.rootRouter): Generator<Router<Client>> {
    yield router;
    for (const child of router.children) yield* this.routers(child);
  }

  private requireClient(): Client {
    if (!this.client) throw new Error("Dispatcher has no bound client");
    return this.client;
  }
}

function resolveEvent(
  frame: InboundFrame,
): { type: keyof EventMap; event: EventMap[keyof EventMap] } | null {
  const payload = frame.payload as Record<string, unknown>;
  if (frame.opcode === Opcode.NOTIF_MESSAGE || frame.opcode === Opcode.MSG_EDIT) {
    const messagePayload = payload.message ?? payload;
    const message = Message.fromPayload(messagePayload);
    if (message.status === "REMOVED")
      return { type: EventType.MESSAGE_DELETE, event: deleteFromMessage(message, payload) };
    return {
      type: message.status === "EDITED" ? EventType.MESSAGE_EDIT : EventType.MESSAGE_NEW,
      event: message,
    };
  }
  if (frame.opcode === Opcode.NOTIF_CHAT) {
    return { type: EventType.CHAT_UPDATE, event: Chat.fromPayload(payload.chat ?? payload) };
  }
  if (frame.opcode === Opcode.NOTIF_MSG_DELETE) {
    const chat = payload.chat ? asRecord(payload.chat) : null;
    const event: MessageDeleteEvent = {
      chatId: toMaxId(payload.chatId ?? chat?.id, "delete.chatId"),
      messageIds: asArray(payload.messageIds).map((id) => toMaxId(id)),
      chat: chat ? Chat.fromPayload(chat) : null,
      ttl: asBoolean(payload.ttl),
    };
    return { type: EventType.MESSAGE_DELETE, event };
  }
  if (frame.opcode === Opcode.NOTIF_TYPING) {
    const event: TypingEvent = {
      chatId: toMaxId(payload.chatId),
      userId: toMaxId(payload.userId),
      typing: asBoolean(payload.typing, true),
    };
    return { type: EventType.TYPING, event };
  }
  if (frame.opcode === Opcode.NOTIF_MARK) {
    const event: MessageReadEvent = {
      chatId: toMaxId(payload.chatId),
      userId: optionalMaxId(payload.userId),
      mark: asNumber(payload.mark),
    };
    return { type: EventType.MESSAGE_READ, event };
  }
  if (frame.opcode === Opcode.NOTIF_PRESENCE) {
    const presence = payload.presence ? asRecord(payload.presence) : payload;
    const event: PresenceEvent = {
      userId: toMaxId(payload.userId),
      online: asBoolean(presence.online ?? presence.status === "ONLINE"),
      lastSeen: presence.lastSeen === undefined ? null : asNumber(presence.lastSeen),
      raw: presence,
    };
    return { type: EventType.PRESENCE, event };
  }
  if (frame.opcode === Opcode.NOTIF_MSG_REACTIONS_CHANGED) {
    const event: ReactionUpdateEvent = {
      chatId: toMaxId(payload.chatId),
      messageId: toMaxId(payload.messageId),
      reactionInfo: parseReactionInfo({
        totalCount: payload.totalCount,
        counters: payload.counters,
        yourReaction: payload.yourReaction,
      }),
    };
    return { type: EventType.REACTION_UPDATE, event };
  }
  return null;
}

function deleteFromMessage(message: Message, payload: Record<string, unknown>): MessageDeleteEvent {
  if (message.chatId === null) throw new TypeError("Removed message has no chatId");
  return {
    chatId: message.chatId,
    messageIds: [message.id],
    message,
    ttl: asBoolean(payload.ttl),
  };
}
