import { defaultSyncState, type SessionStore, type SyncOverrides } from "./session/index.ts";

export const DeviceType = {
  WEB: "WEB",
  ANDROID: "ANDROID",
  IOS: "IOS",
  DESKTOP: "DESKTOP",
} as const;
export type DeviceType = (typeof DeviceType)[keyof typeof DeviceType];

export interface UserAgent {
  deviceType: DeviceType;
  appVersion: string;
  osVersion: string;
  timezone: string;
  screen: string;
  locale: string;
  deviceName: string;
  deviceLocale: string;
  pushDeviceType?: string;
  arch?: string;
  buildNumber?: number;
  release?: number;
  headerUserAgent?: string;
}

export interface RegistrationConfig {
  firstName: string;
  lastName?: string | null;
}

export interface ExtraConfig {
  token?: string | null;
  registrationConfig?: RegistrationConfig | null;
  host?: string;
  port?: number;
  url?: string;
  useTls?: boolean;
  proxy?: string | null;
  reconnect?: boolean;
  reconnectDelay?: number;
  deviceId?: string;
  deviceType?: DeviceType;
  userAgent?: UserAgent;
  mtInstanceId?: string;
  requestTimeout?: number;
  logLevel?: "DEBUG" | "INFO" | "WARN" | "ERROR" | "SILENT";
  telemetry?: boolean;
  store?: SessionStore;
  sync?: SyncOverrides;
}

export interface ResolvedConfig {
  phone: string | null;
  workDir: string;
  sessionName: string;
  token: string | null;
  registrationConfig: RegistrationConfig | null;
  host: string;
  port: number;
  url: string;
  useTls: boolean;
  proxy: string | null;
  reconnect: boolean;
  reconnectDelay: number;
  requestTimeout: number;
  logLevel: "DEBUG" | "INFO" | "WARN" | "ERROR" | "SILENT";
  telemetry: boolean;
  store?: SessionStore;
  sync: SyncOverrides;
  device: {
    deviceId: string;
    mtInstanceId: string;
    clientSessionId: number;
    userAgent: UserAgent;
  };
}

const androidAgents: readonly Omit<UserAgent, "appVersion" | "buildNumber">[] = [
  {
    deviceType: DeviceType.ANDROID,
    osVersion: "Android 14",
    timezone: "Europe/Moscow",
    screen: "411dpi 411dpi 1080x2400",
    pushDeviceType: "GCM",
    arch: "arm64-v8a",
    locale: "ru",
    deviceName: "Pixel 8",
    deviceLocale: "ru",
  },
  {
    deviceType: DeviceType.ANDROID,
    osVersion: "Android 14",
    timezone: "Europe/Moscow",
    screen: "425dpi 425dpi 1080x2340",
    pushDeviceType: "GCM",
    arch: "arm64-v8a",
    locale: "ru",
    deviceName: "Samsung SM-S911B",
    deviceLocale: "ru",
  },
];

export function resolveConfig(options: {
  phone?: string | null;
  workDir?: string;
  sessionName?: string;
  web?: boolean;
  extra?: ExtraConfig;
}): ResolvedConfig {
  const extra = options.extra ?? {};
  const userAgent = extra.userAgent ?? (options.web ? createWebAgent() : createMobileAgent());
  return {
    phone: options.phone ?? null,
    workDir: options.workDir ?? ".",
    sessionName: options.sessionName ?? "session.db",
    token: extra.token ?? null,
    registrationConfig: extra.registrationConfig ?? null,
    host: extra.host ?? "api.oneme.ru",
    port: extra.port ?? 443,
    url: extra.url ?? "wss://ws-api.oneme.ru/websocket",
    useTls: extra.useTls ?? true,
    proxy: extra.proxy ?? null,
    reconnect: extra.reconnect ?? true,
    reconnectDelay: extra.reconnectDelay ?? 1,
    requestTimeout: extra.requestTimeout ?? 30,
    logLevel: extra.logLevel ?? "INFO",
    telemetry: extra.telemetry ?? true,
    ...(extra.store ? { store: extra.store } : {}),
    sync: extra.sync ?? defaultSyncState(),
    device: {
      deviceId: extra.deviceId ?? crypto.randomUUID(),
      mtInstanceId: extra.mtInstanceId ?? crypto.randomUUID(),
      clientSessionId: Math.floor(Math.random() * 70) + 1,
      userAgent,
    },
  };
}

function createMobileAgent(): UserAgent {
  const base = androidAgents[Math.floor(Math.random() * androidAgents.length)] as Omit<
    UserAgent,
    "appVersion" | "buildNumber"
  >;
  return { ...base, appVersion: "26.14.1", buildNumber: 6686 };
}

function createWebAgent(): UserAgent {
  return {
    deviceType: DeviceType.WEB,
    appVersion: "26.5.5",
    osVersion: "Linux",
    timezone: "Europe/Moscow",
    screen: "1080x1920 1.0x",
    locale: "ru",
    deviceName: "Chrome",
    deviceLocale: "ru",
    headerUserAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36",
  };
}
