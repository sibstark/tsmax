import { AsyncQueue, type Transport } from "./base.ts";
import { ConnectionError } from "../errors.ts";

export class WebSocketTransport implements Transport<string> {
  private socket: WebSocket | null = null;
  private readonly messages = new AsyncQueue<string>();

  constructor(
    readonly url: string,
    readonly proxy: string | null = null,
  ) {}

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  async connect(): Promise<void> {
    if (this.socket) return;
    const socket = new WebSocket(this.url, {
      headers: { Origin: "https://web.max.ru" },
      ...(this.proxy ? { proxy: this.proxy } : {}),
    });
    this.socket = socket;
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener(
        "error",
        () => reject(new ConnectionError("WebSocket connection failed")),
        {
          once: true,
        },
      );
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") this.messages.push(event.data);
      else this.messages.fail(new TypeError("Expected a text WebSocket frame"));
    });
    socket.addEventListener("close", () => {
      this.socket = null;
      this.messages.fail(new ConnectionError("WebSocket closed"));
    });
    socket.addEventListener("error", () =>
      this.messages.fail(new ConnectionError("WebSocket failed")),
    );
  }

  async close(): Promise<void> {
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    this.messages.clear();
  }

  async send(data: string): Promise<void> {
    if (!this.socket || !this.connected) throw new ConnectionError("Transport is not connected");
    this.socket.send(data);
  }

  async recv(): Promise<string> {
    if (!this.connected) throw new ConnectionError("Transport is not connected");
    return await this.messages.shift();
  }
}
