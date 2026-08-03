# MAX Client

An unofficial Bun/TypeScript client for the internal MAX messenger API. It supports regular user
accounts, SMS and QR authentication, messages, chats, contacts, attachments, and live events.

> This is not an official MAX SDK. The internal protocol may change without notice. Use the project
> only with your own accounts and for workflows that comply with the service rules and applicable
> laws.

## Requirements

- Bun 1.3.0 or newer
- Bun as both the runtime and package manager
- ESLint for code quality and Prettier for formatting

Node.js is not required and is not supported as a runtime.

## Installation

```bash
bun add @bruch/max-client
```

Before the package is published, you can install a local checkout:

```bash
bun add ../tsmax
```

## SMS authentication

```ts
import { Client } from "@bruch/max-client";

const client = new Client({
  phone: "+79990000000",
  smsCodeProvider: (phone) => prompt(`SMS code for ${phone}:`) ?? "",
  passwordProvider: (hint) => prompt(`2FA password${hint ? ` (${hint})` : ""}:`) ?? "",
});

client.onStart(async (app) => {
  console.log(`Authenticated as ${app.me?.contact.id}`);
  await app.sendMessage({ chatId: 123456789n, text: "Hello from **MAX Client**" });
});

await client.start();
```

`start()` keeps the client connected until the connection closes. Call `await client.stop()` for a
graceful shutdown.

## QR authentication

```ts
import { WebClient } from "@bruch/max-client";

const client = new WebClient({
  qrHandler: (link) => console.log("Open this QR link:", link),
});

await client.start();
```

The default QR handler renders a QR code directly in the terminal.

## Events

```ts
client.onMessage(
  async (message) => {
    if (message.text === "/ping") await message.reply("pong");
  },
  (message) => message.chatId !== null,
);

client.onMessageEdit((message) => console.log("Edited:", message.text));
client.onTyping((event) => console.log(event.userId, event.typing));
client.onDisconnect((error, reconnect) => console.error(error.message, { reconnect }));
```

User, chat, and message identifiers are represented as `bigint`. Use the `n` suffix for literals and
convert identifiers to strings before JSON serialization.

Forwarded and replied-to messages are available through `message.link`. The link exposes its
`type`, source chat metadata, linked `messageId`, the nested `message` when MAX includes it, and the
original payload in `raw`. Nested messages inherit the source `chatId`, so their bound helper methods
use the correct chat context.

```ts
client.onMessage((message) => {
  if (message.link?.type === "FORWARD") {
    console.log(message.link.message?.text);
  }
});
```

Malformed or excessively deep linked payloads do not invalidate the outer message; in that case the
nested `message` is `null`.

## Attachments

```ts
import { File, Photo, Video } from "@bruch/max-client/files";

await client.sendMessage({
  chatId: 123456789n,
  text: "Files",
  attachments: [
    new Photo({ path: "./photo.jpg" }),
    new Video({ path: "./clip.mp4" }),
    new File({ path: "./report.pdf" }),
  ],
});
```

For videos and files, the client waits for the server-side processing completion event before
continuing.

## Sessions

Sessions use the SQLite file `session.db` by default. Legacy minimal schemas are migrated
automatically, and `sync_state` values, tokens, and 64-bit identifiers are stored without precision
loss.

```ts
const client = new Client({
  phone: "+79990000000",
  workDir: "./data",
  sessionName: "account.db",
});
```

Never commit session databases. They contain authentication tokens.

## Proxies and transports

The mobile `Client` uses TCP/TLS and supports HTTP CONNECT, HTTPS CONNECT, SOCKS4/4a, and SOCKS5.
`WebClient` uses Bun's built-in WebSocket implementation; its `proxy` option accepts an HTTP(S)
proxy in Bun's format.

```ts
const client = new Client({
  phone: "+79990000000",
  extraConfig: { proxy: "socks5://user:password@127.0.0.1:1080" },
});
```

## Development

```bash
bun install
bun run check
```

The main commands are `lint`, `format:check`, `typecheck`, `test`, `build`, and `pack:check`. Line,
function, and statement coverage must remain at or above 90% for modules loaded by the test suite.

## Real account smoke test

`scripts/real-test.ts` verifies a real TCP connection and SMS/2FA authentication. After login, it
prints the current user, lists active `CHANNEL` subscriptions, and stays connected. Every new post
is printed with its post ID, channel ID and title, text, and attachment types:

```bash
MAX_PHONE=+79990000000 bun run test:real
```

The test does not send messages or modify the account. Stop it with `Ctrl+C`. Optional environment
variables are `MAX_PROXY`, `MAX_WORK_DIR`, and `MAX_SESSION_NAME`. The default session is stored in
`.data/real-test.db`; never publish this file or share it with anyone.

## Bun-only runtime

Using Bun exclusively provides a single runtime and direct access to `bun:sqlite`, `Bun.connect`,
`Bun.zstdDecompress`, `Bun.file`, and the built-in WebSocket implementation. The tradeoff is that the
package cannot run in Node.js, Deno, Cloudflare Workers, or most serverless platforms without Bun.
Node-specific test tooling and APM integrations are not guaranteed to work. The compiled `dist`
output still targets Bun.

## API conventions

The public API follows TypeScript conventions: `camelCase`, `bigint` identifiers, named event
methods, and explicit providers for interactive authentication.

Licensed under the MIT License. This project is unofficial and is not affiliated with MAX.
