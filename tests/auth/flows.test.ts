import { describe, expect, test } from "bun:test";

import { QrAuthFlow, SmsAuthFlow, type AuthRuntime } from "../../src/auth/index.ts";
import { resolveConfig } from "../../src/config.ts";

function runtime(
  auth: Record<string, unknown>,
  phone: string | null = "+79990000000",
): AuthRuntime {
  return {
    config: resolveConfig({
      phone,
      extra: { registrationConfig: { firstName: "New", lastName: "User" }, telemetry: false },
    }),
    api: { auth } as never,
  };
}

describe("authentication flows", () => {
  test("SMS handles login, password challenge, and registration", async () => {
    const login = new SmsAuthFlow(() => "1234");
    expect(
      await login.authenticate(
        runtime({
          requestCode: async () => ({ token: "sms" }),
          sendCode: async () => ({
            loginToken: "login",
            registerToken: null,
            passwordChallenge: null,
          }),
        }),
      ),
    ).toEqual({ token: "login" });

    let attempts = 0;
    const password = new SmsAuthFlow(
      () => "1234",
      () => "secret",
    );
    expect(
      await password.authenticate(
        runtime({
          requestCode: async () => ({ token: "sms" }),
          sendCode: async () => ({
            loginToken: null,
            registerToken: null,
            passwordChallenge: { trackId: "track", hint: "hint" },
          }),
          checkPassword: async () => ({
            loginToken: ++attempts === 2 ? "password-login" : null,
          }),
        }),
      ),
    ).toEqual({ token: "password-login" });

    const registration = new SmsAuthFlow(() => "1234");
    expect(
      await registration.authenticate(
        runtime({
          requestCode: async () => ({ token: "sms" }),
          sendCode: async () => ({
            loginToken: null,
            registerToken: "register",
            passwordChallenge: null,
          }),
          confirmRegistration: async () => "registered",
        }),
      ),
    ).toEqual({ token: "registered" });
  });

  test("SMS validates required phone and server token", async () => {
    const flow = new SmsAuthFlow(() => "1234");
    expect(flow.authenticate(runtime({}, null))).rejects.toThrow("Phone is required");
    expect(flow.authenticate(runtime({ requestCode: async () => ({}) }))).rejects.toThrow(
      "no token",
    );
  });

  test("QR polls and confirms a login", async () => {
    let checks = 0;
    let shown = "";
    const flow = new QrAuthFlow((link) => {
      shown = link;
    });
    const result = await flow.authenticate(
      runtime({
        requestQr: async () => ({
          qrLink: "max://qr",
          trackId: "track",
          expiresAt: Date.now() + 10_000,
          pollingInterval: 0,
        }),
        checkQr: async () => ({ loginAvailable: ++checks > 1 }),
        confirmQr: async () => ({ loginToken: "qr-login", passwordChallenge: null }),
      }),
    );
    expect(shown).toBe("max://qr");
    expect(result).toEqual({ token: "qr-login" });
  });
});
