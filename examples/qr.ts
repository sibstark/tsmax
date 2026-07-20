import { WebClient } from "../src/index.ts";

const client = new WebClient({});
client.onStart((app) => console.log("Authenticated as", app.me?.contact.id));

await client.start();
