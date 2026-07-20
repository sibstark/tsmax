export const DEFAULT_CONFIG_HASH =
  "00000000-0000000000000000-00000000-0000000000000000-0000000000000000-0-0000000000000000-00000000";

export interface SyncState {
  chatsSync: number;
  contactsSync: number;
  draftsSync: number;
  presenceSync: number;
  configHash: string | number;
}

export type SyncOverrides = Partial<SyncState>;

export interface SessionInfo {
  token: string;
  deviceId: string;
  phone: string;
  mtInstanceId: string;
  sync: SyncState;
}

export interface SessionStore {
  saveSession(session: SessionInfo): Promise<void>;
  updateToken(oldToken: string, newToken: string): Promise<void>;
  loadSession(): Promise<SessionInfo | null>;
  loadSessionByDeviceId(deviceId: string): Promise<SessionInfo | null>;
  loadSessionByPhone(phone: string): Promise<SessionInfo | null>;
  deleteSession(token: string): Promise<void>;
  deleteAllSessions(): Promise<void>;
  close(): Promise<void>;
}

export function defaultSyncState(overrides: SyncOverrides = {}): SyncState {
  return {
    chatsSync: overrides.chatsSync ?? -1,
    contactsSync: overrides.contactsSync ?? -1,
    draftsSync: overrides.draftsSync ?? -1,
    presenceSync: overrides.presenceSync ?? -1,
    configHash: overrides.configHash ?? DEFAULT_CONFIG_HASH,
  };
}

export function resolveSync(saved: SyncState, overrides: SyncOverrides = {}): SyncState {
  return { ...saved, ...overrides };
}
