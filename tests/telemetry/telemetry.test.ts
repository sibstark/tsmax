import { describe, expect, test } from "bun:test";

import {
  NavigationPlanner,
  Screen,
  TelemetryPayloadBuilder,
  TelemetryService,
  type RandomSource,
} from "../../src/telemetry/index.ts";
import { Chat, Profile } from "../../src/types/index.ts";

class ControlledRandom implements RandomSource {
  constructor(private readonly values: number[]) {}
  random(): number {
    return this.values.shift() ?? 0;
  }
}

const profile = Profile.fromPayload({
  contact: { id: 9n, names: [{ firstName: "Me" }] },
  profileOptions: [],
});
const dialog = Chat.fromPayload({ id: 100n, type: "DIALOG", status: "ACTIVE", participants: {} });

describe("telemetry", () => {
  test("planner pauses, tracks history, returns, and resets", () => {
    const random = new ControlledRandom([0, 0.5, 0, 0, 0]);
    const planner = new NavigationPlanner(random);
    const profile = planner.newProfile();
    expect(profile.steps).toBe(2);
    expect(planner.pause(profile)).toBe(profile.minPause);
    expect(planner.nextScreen(profile)).toBe(Screen.CHATS);
    expect(planner.history).toEqual([Screen.BACKGROUND]);
    expect(planner.nextScreen({ ...profile, backChance: 1 })).toBe(Screen.BACKGROUND);
    planner.resetToBackground();
    expect(planner.history).toEqual([]);
  });

  test("payload builder creates PyMax-compatible event shapes", () => {
    const builder = new TelemetryPayloadBuilder(new ControlledRandom([0, 0, 0, 0]));
    const login = builder.login(9n, 7);
    const nav = builder.navigation({
      userId: 9n,
      sessionId: 7,
      screenFrom: Screen.BACKGROUND,
      screenTo: Screen.CHATS,
      prevTime: 1,
      actionId: 2,
      extraParams: { source_id: 3 },
    });
    const openChat = builder.openChat(9n, 7);
    const openChats = builder.openChats(9n, 7);
    expect(login.event).toBe("login");
    expect(nav.params.screen_to).toBe(Screen.CHATS);
    expect(openChat.event).toBe("open_chat_to_render");
    expect(openChats.event).toBe("open_chats_to_render");
    expect(builder.toPayload([login, nav]).events).toHaveLength(2);
  });

  test("service sends events, computes chat sources, and stops", async () => {
    const calls: Array<{ opcode: number; payload: Record<string, unknown> | undefined }> = [];
    const app = {
      config: { requestTimeout: 3, device: { clientSessionId: 7 } },
      connection: { isOpen: true },
      started: true,
      me: profile,
      chats: [dialog],
      invoke: async (opcode: number, payload?: Record<string, unknown>) => {
        calls.push({ opcode, payload });
      },
    };
    const service = new TelemetryService(app, new ControlledRandom([0]), {
      startupDelay: [100, 100],
      sessionIdleDelay: [100, 100],
      renderDelay: [0, 0],
      returnDelay: [0, 0],
      returnToBackgroundChance: 0,
      openChatsRenderChance: 0,
    });
    expect(service.ready).toBe(true);
    expect(service.sourceParams(Screen.CHATS)).toEqual({
      source_type: 5,
      source_id: 1,
      tab_config: 2,
    });
    expect(service.sourceParams(Screen.CHAT)).toEqual({ source_type: 1, source_id: 100n });
    await service.sendEvents([service.payloads.login(9n, 7)]);
    expect(calls[0]?.payload?.events).toHaveLength(1);
    service.start();
    expect(service.running).toBe(true);
    await service.stop();
    expect(service.running).toBe(false);
  });

  test("service remains idle until the app is ready", () => {
    const service = new TelemetryService({
      config: { requestTimeout: 1, device: { clientSessionId: 1 } },
      connection: { isOpen: false },
      started: false,
      me: null,
      chats: [],
      invoke: async () => undefined,
    });
    service.start();
    expect(service.running).toBe(false);
    expect(service.sourceParams(Screen.SETTINGS)).toEqual({});
  });
});
