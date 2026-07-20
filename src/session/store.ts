import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { getLogger } from "../logging.ts";
import {
  DEFAULT_CONFIG_HASH,
  defaultSyncState,
  type SessionInfo,
  type SessionStore as SessionStoreContract,
} from "./types.ts";

interface SessionRow {
  token: string;
  device_id: string;
  phone: string;
  mt_instance_id: string;
  chats_sync: number;
  contacts_sync: number;
  drafts_sync: number;
  presence_sync: number;
  config_hash: string | number;
}

const columns = `token, device_id, phone, mt_instance_id, chats_sync, contacts_sync,
  drafts_sync, presence_sync, config_hash`;

export class SqliteSessionStore implements SessionStoreContract {
  readonly path: string;
  private database: Database | null = null;

  constructor(workDir: string, databaseName = "session.db") {
    mkdirSync(workDir, { recursive: true });
    this.path = join(workDir, databaseName);
  }

  async saveSession(session: SessionInfo): Promise<void> {
    const db = this.getDatabase();
    db.query(`INSERT OR REPLACE INTO sessions (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      session.token,
      session.deviceId,
      session.phone,
      session.mtInstanceId,
      session.sync.chatsSync,
      session.sync.contactsSync,
      session.sync.draftsSync,
      session.sync.presenceSync,
      String(session.sync.configHash),
    );
    getLogger().info("session saved");
  }

  async updateToken(oldToken: string, newToken: string): Promise<void> {
    this.getDatabase()
      .query("UPDATE sessions SET token = ? WHERE token = ?")
      .run(newToken, oldToken);
  }

  async loadSession(): Promise<SessionInfo | null> {
    return this.rowToSession(
      this.getDatabase()
        .query(`SELECT ${columns} FROM sessions LIMIT 1`)
        .get() as SessionRow | null,
    );
  }

  async loadSessionByDeviceId(deviceId: string): Promise<SessionInfo | null> {
    return this.rowToSession(
      this.getDatabase()
        .query(`SELECT ${columns} FROM sessions WHERE device_id = ?`)
        .get(deviceId) as SessionRow | null,
    );
  }

  async loadSessionByPhone(phone: string): Promise<SessionInfo | null> {
    return this.rowToSession(
      this.getDatabase()
        .query(`SELECT ${columns} FROM sessions WHERE phone = ?`)
        .get(phone) as SessionRow | null,
    );
  }

  async deleteSession(token: string): Promise<void> {
    this.getDatabase().query("DELETE FROM sessions WHERE token = ?").run(token);
  }

  async deleteAllSessions(): Promise<void> {
    this.getDatabase().run("DELETE FROM sessions");
  }

  async close(): Promise<void> {
    this.database?.close();
    this.database = null;
  }

  private getDatabase(): Database {
    if (this.database) return this.database;
    const database = new Database(this.path, { create: true, strict: true });
    database.run(`CREATE TABLE IF NOT EXISTS sessions (
      token TEXT NOT NULL PRIMARY KEY,
      device_id TEXT NOT NULL,
      phone TEXT NOT NULL,
      mt_instance_id TEXT NOT NULL DEFAULT '',
      chats_sync INTEGER NOT NULL DEFAULT -1,
      contacts_sync INTEGER NOT NULL DEFAULT -1,
      drafts_sync INTEGER NOT NULL DEFAULT -1,
      presence_sync INTEGER NOT NULL DEFAULT -1,
      config_hash TEXT NOT NULL DEFAULT ''
    )`);
    this.ensureColumns(database);
    database
      .query("UPDATE sessions SET config_hash = ? WHERE config_hash = ''")
      .run(DEFAULT_CONFIG_HASH);
    this.database = database;
    return database;
  }

  private ensureColumns(database: Database): void {
    const existing = new Set(
      (database.query("PRAGMA table_info(sessions)").all() as { name: string }[]).map(
        (row) => row.name,
      ),
    );
    const definitions: Record<string, string> = {
      mt_instance_id: "TEXT NOT NULL DEFAULT ''",
      chats_sync: "INTEGER NOT NULL DEFAULT -1",
      contacts_sync: "INTEGER NOT NULL DEFAULT -1",
      drafts_sync: "INTEGER NOT NULL DEFAULT -1",
      presence_sync: "INTEGER NOT NULL DEFAULT -1",
      config_hash: "TEXT NOT NULL DEFAULT ''",
    };
    for (const [name, definition] of Object.entries(definitions)) {
      if (!existing.has(name))
        database.run(`ALTER TABLE sessions ADD COLUMN ${name} ${definition}`);
    }
  }

  private rowToSession(row: SessionRow | null): SessionInfo | null {
    if (!row) return null;
    return {
      token: row.token,
      deviceId: row.device_id,
      phone: row.phone,
      mtInstanceId: row.mt_instance_id || "",
      sync: defaultSyncState({
        chatsSync: row.chats_sync,
        contactsSync: row.contacts_sync,
        draftsSync: row.drafts_sync,
        presenceSync: row.presence_sync,
        configHash: row.config_hash || DEFAULT_CONFIG_HASH,
      }),
    };
  }
}
