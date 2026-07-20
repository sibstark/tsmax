import type { ApiFacade } from "../api/index.ts";
import type { ResolvedConfig } from "../config.ts";
import {
  consolePasswordProvider,
  consoleQrHandler,
  consoleSmsCodeProvider,
  type PasswordProvider,
  type QrHandler,
  type SmsCodeProvider,
} from "./providers.ts";

export interface AuthResult {
  token: string | null;
}

export interface AuthRuntime {
  readonly api: ApiFacade;
  readonly config: ResolvedConfig;
}

export interface AuthFlow {
  authenticate(app: AuthRuntime): Promise<AuthResult>;
}

export class SmsAuthFlow implements AuthFlow {
  constructor(
    readonly codeProvider: SmsCodeProvider = consoleSmsCodeProvider,
    readonly passwordProvider: PasswordProvider = consolePasswordProvider,
  ) {}

  async authenticate(app: AuthRuntime): Promise<AuthResult> {
    const phone = app.config.phone;
    if (!phone) throw new Error("Phone is required for SMS authentication");
    const start = await app.api.auth.requestCode(phone);
    const token = typeof start.token === "string" ? start.token : "";
    if (!token) throw new Error("SMS request returned no token");
    const result = await app.api.auth.sendCode(token, await this.codeProvider(phone));
    if (result.loginToken) return { token: result.loginToken };
    if (result.passwordChallenge) {
      return {
        token: await this.passwordLogin(
          app,
          result.passwordChallenge.trackId,
          result.passwordChallenge.hint,
        ),
      };
    }
    if (result.registerToken) {
      const registration = app.config.registrationConfig;
      if (!registration) throw new Error("registrationConfig is required for a new account");
      return {
        token: await app.api.auth.confirmRegistration(
          registration.firstName,
          registration.lastName ?? null,
          result.registerToken,
        ),
      };
    }
    throw new Error("Authentication returned no login, registration, or password challenge");
  }

  private async passwordLogin(
    app: AuthRuntime,
    trackId: string,
    hint: string | null,
  ): Promise<string> {
    for (;;) {
      const result = await app.api.auth.checkPassword(trackId, await this.passwordProvider(hint));
      if (result.loginToken) return result.loginToken;
    }
  }
}

export class QrAuthFlow implements AuthFlow {
  constructor(
    readonly qrHandler: QrHandler = consoleQrHandler,
    readonly passwordProvider: PasswordProvider = consolePasswordProvider,
  ) {}

  async authenticate(app: AuthRuntime): Promise<AuthResult> {
    const request = await app.api.auth.requestQr();
    await this.qrHandler(request.qrLink);
    while (Date.now() < request.expiresAt) {
      const status = await app.api.auth.checkQr(request.trackId);
      if (status.loginAvailable) {
        const result = await app.api.auth.confirmQr(request.trackId);
        if (result.loginToken) return { token: result.loginToken };
        if (result.passwordChallenge) {
          for (;;) {
            const checked = await app.api.auth.checkPassword(
              result.passwordChallenge.trackId,
              await this.passwordProvider(result.passwordChallenge.hint),
            );
            if (checked.loginToken) return { token: checked.loginToken };
          }
        }
        break;
      }
      await Bun.sleep(request.pollingInterval);
    }
    throw new Error("QR authentication expired");
  }
}
