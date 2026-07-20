import { AccountApi } from "./account.ts";
import { AuthApi } from "./auth.ts";
import { BotsApi } from "./bots.ts";
import { ChatApi } from "./chats.ts";
import { MessageApi } from "./messages.ts";
import type { ApiRuntime } from "./runtime.ts";
import { UploadApi } from "./uploads.ts";
import { UserApi } from "./users.ts";

export class ApiFacade {
  readonly auth: AuthApi;
  readonly uploads: UploadApi;
  readonly messages: MessageApi;
  readonly chats: ChatApi;
  readonly users: UserApi;
  readonly account: AccountApi;
  readonly bots: BotsApi;

  constructor(app: ApiRuntime) {
    this.auth = new AuthApi(app);
    this.uploads = new UploadApi(app);
    this.messages = new MessageApi(app, this.uploads);
    this.chats = new ChatApi(app);
    this.users = new UserApi(app);
    this.account = new AccountApi(app, this.uploads);
    this.bots = new BotsApi(app);
  }
}
