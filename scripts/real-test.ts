import { Client } from "../src/index.ts";

interface ChannelInfo {
  id: bigint;
  title: string;
  link: string | null;
}

const phone = Bun.env.MAX_PHONE?.trim();
if (!phone) {
  throw new Error("MAX_PHONE is required, for example: MAX_PHONE=+79990000000 bun run test:real");
}

const client = new Client({
  phone,
  workDir: Bun.env.MAX_WORK_DIR ?? ".data",
  sessionName: Bun.env.MAX_SESSION_NAME ?? "real-test.db",
  extraConfig: {
    proxy: Bun.env.MAX_PROXY ?? null,
    reconnect: false,
    reconnectDelay: 2,
    telemetry: false,
    logLevel: "INFO",
  },
});

const channels = new Map<bigint, ChannelInfo>();
const nonChannels = new Set<bigint>();

client.onStart((app) => {
  const me = app.me?.contact;
  if (!me) throw new Error("Login completed without a profile");

  const name = me.names[0];
  const displayName =
    (name?.name ?? [name?.firstName, name?.lastName].filter(Boolean).join(" ")) || "Unnamed user";
  channels.clear();
  nonChannels.clear();
  const subscriptions = app.chats
    .filter((chat) => chat.type === "CHANNEL" && chat.status === "ACTIVE")
    .sort((left, right) => (left.title ?? "").localeCompare(right.title ?? ""));
  for (const chat of app.chats) {
    if (chat.type === "CHANNEL" && chat.status === "ACTIVE") {
      channels.set(chat.id, {
        id: chat.id,
        title: chat.title ?? "Untitled channel",
        link: chat.link,
      });
    } else {
      nonChannels.add(chat.id);
    }
  }

  console.log("\n[MAX real test]");
  console.log(`User: ${displayName}`);
  console.log(`User ID: ${me.id}`);
  console.log(`Channel subscriptions: ${subscriptions.length}`);

  for (const channel of subscriptions) {
    const link = channel.link ? ` | ${channel.link}` : "";
    console.log(`- ${channel.title ?? "Untitled channel"} | id=${channel.id}${link}`);
  }

  console.log("\nWaiting for new posts in all channels. Press Ctrl+C to stop.");
});

client.onChatUpdate((chat) => {
  if (chat.type === "CHANNEL" && chat.status === "ACTIVE") {
    nonChannels.delete(chat.id);
    channels.set(chat.id, {
      id: chat.id,
      title: chat.title ?? "Untitled channel",
      link: chat.link,
    });
  } else {
    channels.delete(chat.id);
    nonChannels.add(chat.id);
  }
});

client.onMessage(async (message, app) => {
  const chatId = message.chatId;
  if (chatId === null || nonChannels.has(chatId)) return;

  let channel = channels.get(chatId);
  if (!channel) {
    try {
      const chat = await app.getChat(chatId);
      if (chat.type !== "CHANNEL" || chat.status !== "ACTIVE") {
        nonChannels.add(chatId);
        return;
      }
      channel = {
        id: chat.id,
        title: chat.title ?? "Untitled channel",
        link: chat.link,
      };
      channels.set(chat.id, channel);
    } catch (error) {
      console.error(`[MAX real test] Failed to identify channel ${chatId}:`, error);
      return;
    }
  }

  const attachmentTypes = message.attaches.map((attachment) => attachment.type);
  const content =
    message.text || (attachmentTypes.length > 0 ? "[post without text]" : "[empty post]");

  console.log("\n[New post]");
  console.log(`Post: ${message.id}`);
  console.log(`Channel: ${channel.title} (id=${channel.id})`);
  console.log(`Content: ${content}`);
  if (attachmentTypes.length > 0) console.log(`Attachments: ${attachmentTypes.join(", ")}`);
});

client.onDisconnect((error, reconnect, delay) => {
  console.error(`[MAX real test] Connection lost: ${error.message}`);
  if (reconnect) console.log(`[MAX real test] Reconnecting in ${delay}s`);
});

const stop = () => void client.stop();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
  await client.start();
} finally {
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
}
