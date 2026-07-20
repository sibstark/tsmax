import type { MaxId } from "../types/index.ts";
import type { RandomSource, Screen } from "./navigation.ts";

export interface TelemetryEvent {
  time: number;
  userId: MaxId;
  type: "PERF" | "NAV";
  event: string;
  params: Record<string, unknown>;
  sessionId: number;
}

export class TelemetryPayloadBuilder {
  constructor(private readonly random: RandomSource = Math) {}

  login(userId: MaxId, sessionId: number): TelemetryEvent {
    return this.event(userId, sessionId, "PERF", "login", {
      properties: { connection_type: 2, vpn: 0, class: 2, background: 1, warm_start: 1 },
      errorType: 100,
    });
  }

  navigation(options: {
    userId: MaxId;
    sessionId: number;
    screenFrom: Screen;
    screenTo: Screen;
    prevTime: number;
    actionId: number;
    extraParams?: Record<string, MaxId | number>;
  }): TelemetryEvent {
    return this.event(options.userId, options.sessionId, "NAV", "GO", {
      prev_time: options.prevTime,
      screen_to: options.screenTo,
      action_id: options.actionId,
      screen_from: options.screenFrom,
      ...options.extraParams,
    });
  }

  openChat(userId: MaxId, sessionId: number): TelemetryEvent {
    const messages = this.integer(60, 240);
    const render = this.integer(50, 260);
    return this.event(userId, sessionId, "PERF", "open_chat_to_render", {
      spans: [
        { duration: messages + render, name: "open_chat_to_render" },
        { duration: messages, name: "messages_list_created" },
        { duration: render, name: "messages_render" },
      ],
      properties: { class: 2, warm: 1, flow: 1 },
    });
  }

  openChats(userId: MaxId, sessionId: number): TelemetryEvent {
    const created = this.integer(50, 230);
    const rendered = this.integer(180, 650);
    return this.event(userId, sessionId, "PERF", "open_chats_to_render", {
      spans: [
        { duration: created + rendered, name: "open_chats_to_render" },
        { duration: created, name: "chats_tab_created" },
        { duration: rendered, name: "chat_list_render" },
      ],
      properties: { class: 2 },
    });
  }

  toPayload(events: TelemetryEvent[]): Record<string, unknown> {
    return { events };
  }

  private event(
    userId: MaxId,
    sessionId: number,
    type: TelemetryEvent["type"],
    event: string,
    params: Record<string, unknown>,
  ): TelemetryEvent {
    return { time: Date.now(), userId, type, event, params, sessionId };
  }

  private integer(minimum: number, maximum: number): number {
    return Math.floor(this.random.random() * (maximum - minimum + 1)) + minimum;
  }
}
