import type { ResolvedConfig } from "../config.ts";
import type { InboundFrame } from "../protocol/index.ts";
import type { SessionInfo, SessionStore } from "../session/index.ts";
import type { Chat, Message, Profile, User } from "../types/index.ts";

export interface ApiRuntime {
  readonly config: ResolvedConfig;
  readonly store: SessionStore;
  session: SessionInfo | null;
  me: Profile | null;
  invoke(
    opcode: number,
    payload?: Record<string, unknown>,
    timeout?: number,
  ): Promise<InboundFrame>;
  bindMessage(message: Message): Message;
  bindChat(chat: Chat): Chat;
  bindUser(user: User): User;
  createAttachmentWaiter?(
    field: "fileId" | "videoId",
    id: number,
    timeoutSeconds?: number,
  ): {
    promise: Promise<void>;
    cancel(): void;
  };
}
