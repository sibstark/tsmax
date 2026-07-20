import { basename, extname } from "node:path";

export interface FileSource {
  raw?: Uint8Array;
  path?: string;
  url?: string;
  name?: string;
}

export class MaxFile {
  readonly raw: Uint8Array | null;
  readonly path: string | null;
  readonly url: string | null;
  readonly name: string;

  constructor(source: FileSource) {
    const sources = [source.raw, source.path, source.url].filter((value) => value !== undefined);
    if (sources.length !== 1)
      throw new TypeError("Exactly one of raw, path, or url must be provided");
    this.raw = source.raw ?? null;
    this.path = source.path ?? null;
    this.url = source.url ?? null;
    this.name = source.name ?? inferName(source.path, source.url);
    if (!this.name) throw new TypeError("A name is required for raw file data");
  }

  async read(): Promise<Uint8Array> {
    if (this.raw) return this.raw;
    if (this.path) return new Uint8Array(await Bun.file(this.path).arrayBuffer());
    if (this.url) {
      const response = await fetch(this.url);
      if (!response.ok) throw new Error(`Failed to download ${this.url}: ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }
    throw new Error("File has no source");
  }

  async size(): Promise<number> {
    if (this.raw) return this.raw.byteLength;
    if (this.path) return Bun.file(this.path).size;
    if (this.url) {
      const response = await fetch(this.url, { method: "HEAD" });
      if (!response.ok) throw new Error(`Failed to inspect ${this.url}: ${response.status}`);
      const length = response.headers.get("content-length");
      if (!length) return (await this.read()).byteLength;
      return Number(length);
    }
    throw new Error("File has no source");
  }

  async *chunks(chunkSize: number): AsyncGenerator<Uint8Array> {
    if (!Number.isInteger(chunkSize) || chunkSize <= 0)
      throw new RangeError("chunkSize must be positive");
    const data = await this.read();
    for (let offset = 0; offset < data.byteLength; offset += chunkSize) {
      yield data.slice(offset, offset + chunkSize);
    }
  }
}

export class File extends MaxFile {}
export class Video extends MaxFile {}

const allowedPhotoExtensions = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"]);

export class Photo extends MaxFile {
  constructor(source: FileSource) {
    super(source);
    const extension = extname(
      this.url ? new URL(this.url).pathname : (this.path ?? this.name),
    ).toLowerCase();
    if (!allowedPhotoExtensions.has(extension)) {
      throw new TypeError(`Invalid photo extension: ${extension}`);
    }
  }

  get format(): { extension: string; mimeType: string } {
    const extension = extname(this.url ? new URL(this.url).pathname : (this.path ?? this.name))
      .toLowerCase()
      .slice(1);
    const normalized = extension === "jpg" ? "jpeg" : extension;
    return { extension, mimeType: `image/${normalized}` };
  }
}

export type SendAttachment = File | Video | Photo;

function inferName(path?: string, url?: string): string {
  if (path) return basename(path);
  if (url) return basename(new URL(url).pathname);
  return "";
}
