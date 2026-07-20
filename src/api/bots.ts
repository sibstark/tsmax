import { Opcode } from "../protocol/index.ts";
import type { MaxId } from "../types/index.ts";
import { payload } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";

export class BotsApi {
  constructor(private readonly app: ApiRuntime) {}
  async getBotInitData(
    botId: MaxId,
    chatId?: MaxId | null,
    startParam?: string | null,
  ): Promise<Record<string, unknown>> {
    return payload(
      await this.app.invoke(Opcode.WEB_APP_INIT_DATA, {
        botId,
        chatId: chatId ?? null,
        startParam: startParam ?? null,
      }),
    );
  }
}
