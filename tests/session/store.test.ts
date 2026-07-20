import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DEFAULT_CONFIG_HASH,
  SqliteSessionStore,
  defaultSyncState,
} from "../../src/session/index.ts";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe("PyMax-compatible SQLite store", () => {
  test("saves, loads, updates, and deletes a session", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tsmax-session-"));
    directories.push(directory);
    const store = new SqliteSessionStore(directory);
    await store.saveSession({
      token: "old",
      deviceId: "device",
      phone: "+79990000000",
      mtInstanceId: "instance",
      sync: defaultSyncState({ chatsSync: 10, configHash: "hash" }),
    });
    expect((await store.loadSession())?.sync.chatsSync).toBe(10);
    expect((await store.loadSessionByDeviceId("device"))?.token).toBe("old");
    expect((await store.loadSessionByPhone("+79990000000"))?.deviceId).toBe("device");
    await store.updateToken("old", "new");
    expect((await store.loadSession())?.token).toBe("new");
    await store.deleteSession("new");
    expect(await store.loadSession()).toBeNull();
    await store.close();
  });

  test("migrates the original minimal PyMax schema", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tsmax-session-"));
    directories.push(directory);
    const path = join(directory, "legacy.db");
    const db = new Database(path);
    db.run(
      "CREATE TABLE sessions (token TEXT PRIMARY KEY, device_id TEXT NOT NULL, phone TEXT NOT NULL)",
    );
    db.query("INSERT INTO sessions VALUES (?, ?, ?)").run("token", "device", "phone");
    db.close();
    const store = new SqliteSessionStore(directory, "legacy.db");
    const session = await store.loadSession();
    expect(session?.sync.configHash).toBe(DEFAULT_CONFIG_HASH);
    expect(session?.mtInstanceId).toBe("");
    await store.deleteAllSessions();
    expect(await store.loadSession()).toBeNull();
    await store.close();
  });
});
