import { getLogger } from "../logging.ts";
import { Opcode } from "../protocol/index.ts";
import type { Chat, MaxId, Profile } from "../types/index.ts";
import {
  NavigationPlanner,
  Screen,
  mainTabParams,
  type RandomSource,
  type RouteProfile,
} from "./navigation.ts";
import { TelemetryPayloadBuilder, type TelemetryEvent } from "./payloads.ts";

export interface TelemetryRuntime {
  readonly config: { requestTimeout: number; device: { clientSessionId: number } };
  readonly connection: { readonly isOpen?: boolean };
  readonly started: boolean;
  readonly me: Profile | null;
  readonly chats: Chat[];
  invoke(opcode: number, payload?: Record<string, unknown>, timeout?: number): Promise<unknown>;
}

export interface TelemetryTiming {
  startupDelay: readonly [number, number];
  sessionIdleDelay: readonly [number, number];
  renderDelay: readonly [number, number];
  returnDelay: readonly [number, number];
  returnToBackgroundChance: number;
  openChatsRenderChance: number;
}

export const defaultTelemetryTiming: TelemetryTiming = {
  startupDelay: [15, 90],
  sessionIdleDelay: [900, 2700],
  renderDelay: [0.15, 1.2],
  returnDelay: [12, 45],
  returnToBackgroundChance: 0.4,
  openChatsRenderChance: 0.2,
};

export class TelemetryService {
  readonly planner: NavigationPlanner;
  readonly payloads: TelemetryPayloadBuilder;
  private controller: AbortController | null = null;
  private task: Promise<void> | null = null;
  private actionId = 0;
  private sessionId: number;
  private lastNavTime = Date.now();

  constructor(
    private readonly app: TelemetryRuntime,
    private readonly random: RandomSource = Math,
    private readonly timing: TelemetryTiming = defaultTelemetryTiming,
  ) {
    this.planner = new NavigationPlanner(random);
    this.payloads = new TelemetryPayloadBuilder(random);
    this.sessionId = app.config.device.clientSessionId;
  }

  get running(): boolean {
    return this.task !== null;
  }

  get ready(): boolean {
    return this.app.started && this.app.me !== null && this.app.connection.isOpen !== false;
  }

  start(): void {
    if (this.running || !this.ready) return;
    const controller = new AbortController();
    this.controller = controller;
    this.task = this.run(controller.signal).finally(() => {
      if (this.controller === controller) {
        this.controller = null;
        this.task = null;
      }
    });
  }

  async stop(): Promise<void> {
    const task = this.task;
    this.controller?.abort();
    this.controller = null;
    if (task) await task.catch(() => undefined);
    this.task = null;
  }

  async sendEvents(events: TelemetryEvent[]): Promise<void> {
    if (events.length === 0 || !this.ready) return;
    await this.app.invoke(
      Opcode.LOG,
      this.payloads.toPayload(events),
      this.app.config.requestTimeout,
    );
  }

  sourceParams(screen: Screen): Record<string, MaxId | number> {
    if (screen === Screen.CHATS) return { ...mainTabParams };
    if (screen !== Screen.CHAT) return {};
    const chat = this.pickChat();
    return chat
      ? { source_type: chat.type === "DIALOG" ? 1 : 2, source_id: chat.id }
      : { source_type: 1, source_id: this.userId };
  }

  private async run(signal: AbortSignal): Promise<void> {
    try {
      await sleep(this.between(this.timing.startupDelay) * 1000, signal);
      await this.sendEvents([this.payloads.login(this.userId, this.sessionId)]);
      while (!signal.aborted) {
        this.sessionId += 1;
        await this.sendEvents(await this.collectSessionEvents(this.planner.newProfile(), signal));
        this.planner.resetToBackground();
        await sleep(this.between(this.timing.sessionIdleDelay) * 1000, signal);
      }
    } catch (error) {
      if (!signal.aborted) getLogger().debug("telemetry loop stopped", { error: String(error) });
    }
  }

  private async collectSessionEvents(
    profile: RouteProfile,
    signal: AbortSignal,
  ): Promise<TelemetryEvent[]> {
    const events: TelemetryEvent[] = [];
    for (let step = 0; step < profile.steps; step += 1) {
      await sleep(this.planner.pause(profile) * 1000, signal);
      if (!this.ready) return events;
      const from = this.planner.currentScreen;
      const to = this.planner.nextScreen(profile);
      events.push(this.navigationEvent(from, to));
      if (to === Screen.CHAT) {
        await sleep(this.between(this.timing.renderDelay) * 1000, signal);
        events.push(this.payloads.openChat(this.userId, this.sessionId));
      } else if (to === Screen.CHATS && this.random.random() < this.timing.openChatsRenderChance) {
        await sleep(this.between(this.timing.renderDelay) * 1000, signal);
        events.push(this.payloads.openChats(this.userId, this.sessionId));
      }
    }
    if (
      this.planner.currentScreen !== Screen.BACKGROUND &&
      this.random.random() < this.timing.returnToBackgroundChance
    ) {
      await sleep(this.between(this.timing.returnDelay) * 1000, signal);
      const from = this.planner.currentScreen;
      this.planner.resetToBackground();
      events.push(this.navigationEvent(from, Screen.BACKGROUND));
    }
    return events;
  }

  private navigationEvent(from: Screen, to: Screen): TelemetryEvent {
    this.actionId = (this.actionId + 1) >>> 0;
    const event = this.payloads.navigation({
      userId: this.userId,
      sessionId: this.sessionId,
      screenFrom: from,
      screenTo: to,
      prevTime: this.lastNavTime,
      actionId: this.actionId,
      extraParams: this.sourceParams(to),
    });
    this.lastNavTime = event.time;
    return event;
  }

  private get userId(): MaxId {
    if (!this.app.me) throw new Error("Telemetry requires an authenticated profile");
    return this.app.me.contact.id;
  }

  private pickChat(): Chat | null {
    if (this.app.chats.length === 0) return null;
    return this.app.chats[Math.floor(this.random.random() * this.app.chats.length)] ?? null;
  }

  private between(range: readonly [number, number]): number {
    return range[0] + this.random.random() * (range[1] - range[0]);
  }
}

async function sleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw signal.reason;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
