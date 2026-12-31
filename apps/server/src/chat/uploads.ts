import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { ChatAttachment } from "../../../../packages/schema/src/index.ts";
import type { Studio } from "../studio.ts";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
const DIR = "chat-uploads";
const ID = /^[a-f0-9]{16}-[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

export class UploadError extends Error {}

const dir = (st: Studio) => path.join(st.cfg.dataDir, DIR);
/** File name safe for disk, URLs and CLI args: no path, no leading dot/dash, ≤ 100 chars, keeps the extension. */
export function safeName(name: string): string {
  const base = path.basename(String(name || "file")).normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^[._-]+/, "");
  const ext = path.extname(base).slice(0, 12);
  const stem = base.slice(0, base.length - ext.length).slice(0, 100 - ext.length) || "file";
  return stem + ext;
}

function describe(st: Studio, id: string, name: string, size: number, mime?: string): ChatAttachment {
  const ext = path.extname(id).toLowerCase();
  return { id, name, size, mime: mime || MIME[ext] || "application/octet-stream", url: `/files/${st.cfg.id}/~overlay/${DIR}/${id}`, image: IMAGE.has(ext) };
}

/** Store one upload, content-addressed (same bytes + name → same id). */
export function saveUpload(st: Studio, name: string, mime: string | undefined, buf: Buffer): ChatAttachment {
  if (!buf.length) throw new UploadError("empty file");
  if (buf.length > MAX_UPLOAD_BYTES) throw new UploadError(`file larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`);
  const id = `${crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16)}-${safeName(name)}`;
  const file = path.join(dir(st), id);
  if (!fs.existsSync(file)) { fs.mkdirSync(dir(st), { recursive: true }); fs.writeFileSync(file, buf); }
  return describe(st, id, String(name || id).slice(0, 200), buf.length, mime && /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : undefined);
}

/** Validate attachment refs from a request body against files that really exist in this project. */
export function loadAttachments(st: Studio, raw: unknown): ChatAttachment[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new UploadError("attachments must be an array");
  if (raw.length > MAX_ATTACHMENTS) throw new UploadError(`at most ${MAX_ATTACHMENTS} attachments`);
  return raw.map((a: any) => {
    const id = typeof a === "string" ? a : a?.id;
    if (typeof id !== "string" || !ID.test(id)) throw new UploadError("invalid attachment");
    let size: number; try { size = fs.statSync(path.join(dir(st), id)).size; } catch { throw new UploadError(`unknown attachment ${id}`); }
    return describe(st, id, typeof a?.name === "string" && a.name ? a.name.slice(0, 200) : id.slice(17), size, typeof a?.mime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(a.mime) ? a.mime : undefined);
  });
}

const kb = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Prompt block listing absolute paths + ≤1280 px JPEG copies of the images (sent with --image). */
export async function attachmentContext(st: Studio, atts: ChatAttachment[]): Promise<{ block: string; imageFiles: string[] }> {
  if (!atts.length) return { block: "", imageFiles: [] };
  const imageFiles: string[] = []; const lines = ["[attached files]"];
  for (const a of atts) {
    const file = path.join(dir(st), a.id);
    lines.push(`- ${a.name} (${a.image ? "image, " : ""}${kb(a.size)}): ${file}`);
    if (!a.image) continue;
    const out = path.join(st.cfg.dataDir, "chat-tmp", `${a.id.slice(0, 16)}-att.jpg`);
    try {
      if (!fs.existsSync(out)) {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        await sharp(file, { animated: false }).resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).flatten({ background: "#808080" }).jpeg({ quality: 85 }).toFile(out);
      }
      imageFiles.push(out);
    } catch { /* not a readable image: the agent still gets the path */ }
  }
  return { block: lines.join("\n"), imageFiles };
}
