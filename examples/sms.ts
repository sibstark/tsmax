import { Client } from "../src/index.ts";

const phone = Bun.env.MAX_PHONE;
if (!phone) throw new Error("Set MAX_PHONE before running this example");

const client = new Client({ phone });
client.onStart((app) => console.log("Authenticated as", app.me?.contact.id));
client.onMessage(async (message) => {
  if (message.text === "/ping") await message.reply("pong");
});

await client.start();
