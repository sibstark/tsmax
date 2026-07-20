import type { Photo } from "../files/index.ts";
import { Opcode } from "../protocol/index.ts";
import { Profile, asString, type MaxId } from "../types/index.ts";
import { payload, requiredItem } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";
import type { UploadApi } from "./uploads.ts";

export class AccountApi {
  constructor(
    private readonly app: ApiRuntime,
    private readonly uploads: UploadApi,
  ) {}

  async requestProfilePhotoUploadUrl(): Promise<string> {
    return asString(
      requiredItem(await this.app.invoke(Opcode.PHOTO_UPLOAD, { count: 1, profile: true }), "url"),
    );
  }

  async changeProfile(options: {
    firstName: string;
    lastName?: string | null;
    description?: string | null;
    photo?: Photo | null;
    photoToken?: string | null;
  }): Promise<boolean> {
    let photoToken = options.photoToken ?? null;
    if (options.photo) {
      const uploaded = await this.uploads.uploadPhoto(options.photo, true);
      if (uploaded._type === "PHOTO") photoToken = uploaded.photoToken;
    }
    const frame = await this.app.invoke(Opcode.PROFILE, {
      firstName: options.firstName,
      lastName: options.lastName ?? null,
      description: options.description ?? null,
      photoToken,
      avatarType: "USER_AVATAR",
    });
    this.app.me = Profile.fromPayload(requiredItem(frame, "profile"));
    return true;
  }

  async createFolder(
    title: string,
    chatInclude: MaxId[],
    filters: unknown[] = [],
  ): Promise<Record<string, unknown>> {
    return payload(
      await this.app.invoke(Opcode.FOLDERS_UPDATE, {
        id: crypto.randomUUID(),
        title,
        include: chatInclude,
        filters,
      }),
    );
  }
  async getFolders(folderSync = 0): Promise<Record<string, unknown>> {
    return payload(await this.app.invoke(Opcode.FOLDERS_GET, { folderSync }));
  }
  async updateFolder(
    folderId: string,
    title: string,
    chatInclude: MaxId[] = [],
    filters: unknown[] = [],
    options: unknown[] = [],
  ): Promise<Record<string, unknown>> {
    return payload(
      await this.app.invoke(Opcode.FOLDERS_UPDATE, {
        id: folderId,
        title,
        include: chatInclude,
        filters,
        options,
      }),
    );
  }
  async deleteFolder(folderId: string): Promise<Record<string, unknown>> {
    return payload(await this.app.invoke(Opcode.FOLDERS_DELETE, { folderIds: [folderId] }));
  }
  async closeAllSessions(): Promise<boolean> {
    if (!this.app.session) return false;
    const data = payload(await this.app.invoke(Opcode.SESSIONS_CLOSE, {}));
    const token = asString(data.token);
    if (!token) return false;
    await this.app.store.updateToken(this.app.session.token, token);
    this.app.session = { ...this.app.session, token };
    return true;
  }
  async logout(): Promise<boolean> {
    await this.app.invoke(Opcode.LOGOUT, {});
    return true;
  }
}
