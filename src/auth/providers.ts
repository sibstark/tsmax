import QRCode from "qrcode";

type MaybePromise<T> = T | Promise<T>;
export type SmsCodeProvider = (phone: string) => MaybePromise<string>;
export type PasswordProvider = (hint: string | null) => MaybePromise<string>;
export type EmailCodeProvider = (email: string) => MaybePromise<string>;
export type QrHandler = (link: string) => MaybePromise<void>;

export const consoleSmsCodeProvider: SmsCodeProvider = (phone) => {
  const code = prompt(`SMS code for ${phone}:`);
  if (!code) throw new Error("SMS code is required");
  return code;
};

export const consolePasswordProvider: PasswordProvider = (hint) => {
  const password = prompt(`2FA password${hint ? ` (${hint})` : ""}:`);
  if (!password) throw new Error("2FA password is required");
  return password;
};

export const consoleEmailCodeProvider: EmailCodeProvider = (email) => {
  const code = prompt(`Email code for ${email}:`);
  if (!code) throw new Error("Email code is required");
  return code;
};

export const consoleQrHandler: QrHandler = async (link) => {
  console.log(await QRCode.toString(link, { type: "terminal", small: true }));
  console.log(link);
};
