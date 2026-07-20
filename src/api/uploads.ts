import { UploadError } from "../errors.ts";
import { File, Photo, Video, type SendAttachment } from "../files/index.ts";
import { Opcode } from "../protocol/index.ts";
import { asArray, asNumber, asRecord, asString } from "../types/index.ts";
import { payload } from "./response.ts";
import type { ApiRuntime } from "./runtime.ts";

export type UploadedAttachment =
  | { _type: "PHOTO"; photoToken: string }
  | { _type: "VIDEO"; videoId: number; token: string }
  | { _type: "FILE"; fileId: number };

export class UploadApi {
  constructor(private readonly app: ApiRuntime) {}

  async upload(attachment: SendAttachment): Promise<UploadedAttachment> {
    if (attachment instanceof Photo) return await this.uploadPhoto(attachment);
    if (attachment instanceof Video) return await this.uploadVideo(attachment);
    if (attachment instanceof File) return await this.uploadFile(attachment);
    throw new UploadError("Unsupported attachment");
  }

  async uploadPhoto(photo: Photo, profile = false): Promise<UploadedAttachment> {
    const response = payload(await this.app.invoke(Opcode.PHOTO_UPLOAD, { count: 1, profile }));
    const url = asString(response.url);
    if (!url) throw new UploadError("No photo upload URL received");
    const photoId = new URL(url).searchParams.get("photoIds");
    if (!photoId) throw new UploadError("Photo upload URL has no photoIds");
    const form = new FormData();
    const bytes = await photo.read();
    form.append(
      "file",
      new Blob([bytes], { type: photo.format.mimeType }),
      `image.${photo.format.extension}`,
    );
    const upload = await fetch(url, { method: "POST", body: form });
    if (!upload.ok) throw new UploadError(`Photo upload failed with status ${upload.status}`);
    const result = asRecord(await upload.json(), "photo upload response");
    const photos = asRecord(result.photos, "photos");
    const item = asRecord(photos[photoId], "photo result");
    const token = asString(item.token);
    if (!token) throw new UploadError("Photo upload response has no token");
    return { _type: "PHOTO", photoToken: token };
  }

  async uploadVideo(video: Video): Promise<UploadedAttachment> {
    const response = payload(
      await this.app.invoke(Opcode.VIDEO_UPLOAD, { count: 1, profile: false }),
    );
    const info = asRecord(asArray(response.info)[0], "video upload info");
    const videoId = asNumber(info.videoId);
    const token = asString(info.token);
    const waiter = this.app.createAttachmentWaiter?.("videoId", videoId, 60);
    try {
      await this.postBinary(asString(info.url), video, true);
      await waiter?.promise;
      return { _type: "VIDEO", videoId, token };
    } finally {
      waiter?.cancel();
    }
  }

  async uploadFile(file: File): Promise<UploadedAttachment> {
    const response = payload(
      await this.app.invoke(Opcode.FILE_UPLOAD, { count: 1, profile: false }),
    );
    const info = asRecord(asArray(response.info)[0], "file upload info");
    const fileId = asNumber(info.fileId);
    const waiter = this.app.createAttachmentWaiter?.("fileId", fileId, 60);
    try {
      await this.postBinary(asString(info.url), file, false);
      await waiter?.promise;
      return { _type: "FILE", fileId };
    } finally {
      waiter?.cancel();
    }
  }

  private async postBinary(url: string, file: File | Video, contentRange: boolean): Promise<void> {
    if (!url) throw new UploadError("No upload URL received");
    const bytes = await file.read();
    const headers: Record<string, string> = {
      "Content-Disposition": `attachment; filename=${encodeURIComponent(file.name)}`,
      "Content-Length": String(bytes.byteLength),
    };
    if (contentRange || bytes.byteLength > 0)
      headers["Content-Range"] = `0-${bytes.byteLength - 1}/${bytes.byteLength}`;
    const response = await fetch(url, { method: "POST", headers, body: bytes });
    if (!response.ok) throw new UploadError(`Upload failed with status ${response.status}`);
  }
}
