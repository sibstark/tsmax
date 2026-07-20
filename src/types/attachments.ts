import { asRecord, asString } from "./utils.ts";

export const AttachmentType = {
  PHOTO: "PHOTO",
  VIDEO: "VIDEO",
  FILE: "FILE",
  CONTACT: "CONTACT",
  STICKER: "STICKER",
  AUDIO: "AUDIO",
  CONTROL: "CONTROL",
  INLINE_KEYBOARD: "INLINE_KEYBOARD",
  SHARE: "SHARE",
  CALL: "CALL",
} as const;

export interface Attachment {
  readonly type: string;
  readonly raw: Readonly<Record<string, unknown>>;
}

export function parseAttachment(value: unknown): Attachment {
  const raw = asRecord(value, "attachment");
  return { type: asString(raw.type ?? raw._type, "UNKNOWN"), raw };
}
