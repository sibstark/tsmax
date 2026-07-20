import type { InboundFrame } from "../protocol/index.ts";
import type {
  Chat,
  Message,
  MessageDeleteEvent,
  MessageReadEvent,
  PresenceEvent,
  ReactionUpdateEvent,
  TypingEvent,
} from "../types/index.ts";

export const EventType = {
  MESSAGE_NEW: "messageNew",
  MESSAGE_EDIT: "messageEdit",
  MESSAGE_DELETE: "messageDelete",
  MESSAGE_READ: "messageRead",
  TYPING: "typing",
  PRESENCE: "presence",
  REACTION_UPDATE: "reactionUpdate",
  CHAT_UPDATE: "chatUpdate",
  RAW: "raw",
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];

export interface EventMap {
  messageNew: Message;
  messageEdit: Message;
  messageDelete: MessageDeleteEvent;
  messageRead: MessageReadEvent;
  typing: TypingEvent;
  presence: PresenceEvent;
  reactionUpdate: ReactionUpdateEvent;
  chatUpdate: Chat;
  raw: InboundFrame;
}

export type MaybePromise<T> = T | Promise<T>;
export type Handler<Event, Client> = (event: Event, client: Client) => MaybePromise<void>;
export type Filter<Event> = (event: Event) => MaybePromise<boolean>;
export type StartHandler<Client> = (client: Client) => MaybePromise<void>;
export type DisconnectHandler = (
  error: Error,
  reconnect: boolean,
  delay: number,
) => MaybePromise<void>;

export interface ErrorContext<Client> {
  client: Client;
  eventType: EventType | "start";
  event: unknown;
  router: Router<Client>;
}
export type ErrorHandler<Client> = (
  error: Error,
  context: ErrorContext<Client>,
) => MaybePromise<void>;

interface HandlerEntry<Event, Client> {
  handler: Handler<Event, Client>;
  filters: Filter<Event>[];
}

export class Router<Client> {
  readonly children: Router<Client>[] = [];
  readonly handlers = new Map<EventType, HandlerEntry<unknown, Client>[]>();
  readonly startHandlers: StartHandler<Client>[] = [];
  readonly errorHandlers: ErrorHandler<Client>[] = [];
  readonly disconnectHandlers: DisconnectHandler[] = [];

  includeRouter(router: Router<Client>): () => void {
    this.children.push(router);
    return () => {
      const index = this.children.indexOf(router);
      if (index >= 0) this.children.splice(index, 1);
    };
  }

  on<Key extends keyof EventMap>(
    event: Key,
    handler: Handler<EventMap[Key], Client>,
    ...filters: Filter<EventMap[Key]>[]
  ): () => void {
    const entry: HandlerEntry<EventMap[Key], Client> = { handler, filters };
    const entries = (this.handlers.get(event) ?? []) as HandlerEntry<EventMap[Key], Client>[];
    entries.push(entry);
    this.handlers.set(event, entries as HandlerEntry<unknown, Client>[]);
    return () => {
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
    };
  }

  onStart(handler: StartHandler<Client>): () => void {
    this.startHandlers.push(handler);
    return () => remove(this.startHandlers, handler);
  }
  onError(handler: ErrorHandler<Client>): () => void {
    this.errorHandlers.push(handler);
    return () => remove(this.errorHandlers, handler);
  }
  onDisconnect(handler: DisconnectHandler): () => void {
    this.disconnectHandlers.push(handler);
    return () => remove(this.disconnectHandlers, handler);
  }
  onMessage(handler: Handler<Message, Client>, ...filters: Filter<Message>[]): () => void {
    return this.on("messageNew", handler, ...filters);
  }
  onMessageEdit(handler: Handler<Message, Client>, ...filters: Filter<Message>[]): () => void {
    return this.on("messageEdit", handler, ...filters);
  }
  onMessageDelete(
    handler: Handler<MessageDeleteEvent, Client>,
    ...filters: Filter<MessageDeleteEvent>[]
  ): () => void {
    return this.on("messageDelete", handler, ...filters);
  }
  onMessageRead(
    handler: Handler<MessageReadEvent, Client>,
    ...filters: Filter<MessageReadEvent>[]
  ): () => void {
    return this.on("messageRead", handler, ...filters);
  }
  onTyping(handler: Handler<TypingEvent, Client>, ...filters: Filter<TypingEvent>[]): () => void {
    return this.on("typing", handler, ...filters);
  }
  onPresence(
    handler: Handler<PresenceEvent, Client>,
    ...filters: Filter<PresenceEvent>[]
  ): () => void {
    return this.on("presence", handler, ...filters);
  }
  onReactionUpdate(
    handler: Handler<ReactionUpdateEvent, Client>,
    ...filters: Filter<ReactionUpdateEvent>[]
  ): () => void {
    return this.on("reactionUpdate", handler, ...filters);
  }
  onChatUpdate(handler: Handler<Chat, Client>, ...filters: Filter<Chat>[]): () => void {
    return this.on("chatUpdate", handler, ...filters);
  }
  onRaw(handler: Handler<InboundFrame, Client>, ...filters: Filter<InboundFrame>[]): () => void {
    return this.on("raw", handler, ...filters);
  }
}

function remove<T>(values: T[], value: T): void {
  const index = values.indexOf(value);
  if (index >= 0) values.splice(index, 1);
}
