import { Opcode } from "../protocol/index.ts";
import { User, asRecord, type MaxId, type UserActions } from "../types/index.ts";
import { listItem, requiredItem } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";

export interface ContactInfo {
  phone: string;
  firstName: string;
  lastName?: string | null;
}

export class UserApi implements UserActions {
  private readonly cache = new Map<MaxId, User>();
  constructor(private readonly app: ApiRuntime) {}

  seed(users: Array<User | null>): void {
    for (const user of users) if (user) this.cacheUser(user);
  }
  getCachedUser(userId: MaxId): User | null {
    return this.cache.get(userId) ?? null;
  }
  async getUsers(userIds: MaxId[]): Promise<User[]> {
    const missing = userIds.filter((id) => !this.cache.has(id));
    if (missing.length > 0)
      for (const user of await this.fetchUsers(missing)) this.cache.set(user.id, user);
    return userIds.flatMap((id) => (this.cache.has(id) ? [this.cache.get(id) as User] : []));
  }
  async getUser(userId: MaxId): Promise<User | null> {
    return (await this.getUsers([userId]))[0] ?? null;
  }
  async fetchUsers(userIds: MaxId[]): Promise<User[]> {
    const frame = await this.app.invoke(Opcode.CONTACT_INFO, { contactIds: userIds });
    return listItem(frame, "contacts").map((raw) => this.cacheUser(User.fromPayload(raw)));
  }
  async searchByPhone(phone: string): Promise<User> {
    const frame = await this.app.invoke(Opcode.CONTACT_INFO_BY_PHONE, { phone });
    return this.cacheUser(User.fromPayload(requiredItem(frame, "contact")));
  }
  async getSessions(): Promise<Record<string, unknown>[]> {
    return listItem(await this.app.invoke(Opcode.SESSIONS_INFO, {}), "sessions").map((item) =>
      asRecord(item),
    );
  }
  async addContact(contactId: MaxId): Promise<User> {
    const frame = await this.app.invoke(Opcode.CONTACT_UPDATE, { contactId, action: "add" });
    return this.cacheUser(User.fromPayload(requiredItem(frame, "contact")));
  }
  async removeContact(contactId: MaxId): Promise<boolean> {
    await this.app.invoke(Opcode.CONTACT_UPDATE, { contactId, action: "remove" });
    this.cache.delete(contactId);
    return true;
  }
  async importContacts(contacts: ContactInfo[]): Promise<User[]> {
    const contactList = Object.fromEntries(
      contacts.map((item) => [item.phone, { firstName: item.firstName }]),
    );
    const frame = await this.app.invoke(Opcode.SYNC, { contactList });
    return listItem(frame, "contacts").map((raw) => this.cacheUser(User.fromPayload(raw)));
  }
  getChatId(firstUserId: MaxId, secondUserId: MaxId): MaxId {
    return firstUserId ^ secondUserId;
  }
  private cacheUser(user: User): User {
    const bound = this.app.bindUser(user);
    this.cache.set(bound.id, bound);
    return bound;
  }
}
