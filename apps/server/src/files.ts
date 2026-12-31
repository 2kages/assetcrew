import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import type { Context } from "hono";
import sharp from "sharp";
import type { ProjectConfig } from "./config.ts";
import { encodePath, ownHosts, PAGE_PREFIX, pageScope, pageUrl, sameOrigin } from "./auth.ts";
import { designDir } from "./design.ts";
import { DATA_DIR, isStudioData, safeJoin } from "./util.ts";

// Windows cannot replace or delete a file that is open, and sharp keeps the last ones it read open.
if (process.platform === "win32") sharp.cache({ files: 0 });

const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".yaml": "text/plain; charset=utf-8",
  ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".webm": "video/webm",
  ".glb": "model/gltf-binary", ".bin": "application/octet-stream", ".ttf": "font/ttf", ".otf": "font/otf", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".woff": "font/woff", ".woff2": "font/woff2", ".css": "text/css",
};
const RESIZABLE = new Set([".png", ".jpg", ".jpeg", ".webp"]);
export const THUMB_DIR = path.join(DATA_DIR, "thumbs");

/** Resolve a /files path to an absolute file, or an HTTP status when refused. */
export function resolveProjectFile(cfg: ProjectConfig, rel: string): { file: string; root: string } | { status: number } {
  let decoded: string;
  try { decoded = decodeURIComponent(rel); } catch { return { status: 400 }; }
  // ~overlay/ = studio data of the project · ~design/ = studio design folder (agents write it) · else the game repo
  const [root, sub] = decoded.startsWith("~overlay/") ? [cfg.dataDir, decoded.slice(9)]
    : decoded.startsWith("~design/") ? [designDir(cfg), decoded.slice(8)] : [cfg.root, decoded];
  const file = safeJoin(root, sub);
  if (!file) return { status: 403 };
  let st: fs.Stats; try { st = fs.statSync(file); } catch { return { status: 404 }; }
  if (!st.isFile()) return { status: 404 };
  // The studio's own state (plugin keys, chats) is no part of a game, wherever ASSETCREW_DATA is and however the game was registered.
  if (root === cfg.root && isStudioData(file)) return { status: 403 };
  return { file, root };
}

/** Files that run script when opened as a page. */
const PAGE = new Set([".html", ".svg"]);
/** Text a page has no need for outside its own folder: saves, configs, notes. */
const DATA = new Set([".json", ".yaml", ".txt", ".md", ".html"]);
/** Destinations that open a file as a page (an <img> of an SVG runs nothing). */
const OPENS = new Set(["document", "iframe", "frame", "embed", "object"]);

/**
 * The file a page may read, or undefined. Judged by where the path really ends: a game repo can ship links, and
 * `notes.txt -> .git/config` is still .git/config. A page can send what it reads anywhere, so it gets web files only,
 * not .env, .git or files of unknown type, and nothing outside the scope of its grant. Data files only from `dir`, the
 * folder of the page (a page at the top of the game: that folder alone, or it would read the data of the whole repo).
 */
function pageFile(rel: string, r: { file: string; root: string }, dir: string): string | undefined {
  const asked = decodeURIComponent(rel); const prefix = /^~(?:overlay|design)\//.exec(asked)?.[0] ?? "";
  const file = fs.realpathSync(r.file); const real = prefix + path.relative(fs.realpathSync(r.root), file).split(path.sep).join("/");
  const ok = (p: string) => !!MIME[path.extname(p).toLowerCase()] && !p.split(/[\\/]/).some((s) => s.startsWith("."));
  const near = (p: string) => !DATA.has(path.extname(p).toLowerCase()) || (dir ? p.startsWith(`${dir}/`) : !p.includes("/"));
  const plain = path.posix.normalize(asked.split("\\").join("/"));
  return ok(asked) && ok(real) && near(plain) && near(real) && pageScope(real) === pageScope(asked) ? file : undefined;
}

/**
 * What a game page may do: run scripts on an opaque origin and load from the studio only, so it cannot fetch or post what
 * it reads to another host. It can still navigate its own frame, which is why pageFile keeps what it reads small.
 * Never add allow-same-origin: the page would be the studio itself, able to start agents and load plugins.
 */
function pageCsp(c: Context): string {
  const own = ownHosts(c).map((h) => `http://${h} https://${h}`).join(" ") || "'none'"; // behind a proxy the browser asks for the forwarded host
  return `sandbox allow-scripts; default-src ${own} 'unsafe-inline' 'unsafe-eval' data: blob:; form-action 'none'; base-uri 'none'`;
}

/** A file of a project over HTTP. `granted`: the folder of the page whose grant the request carries (auth.ts pageGrant). */
export async function serveProjectFile(c: Context, cfg: ProjectConfig, rel: string, granted?: string): Promise<Response> {
  const r = resolveProjectFile(cfg, rel);
  if ("status" in r) return c.json({ error: r.status === 403 ? "forbidden path" : r.status === 404 ? "not found" : "bad path" }, r.status as 403);
  let file = granted !== undefined ? pageFile(rel, r, granted) : r.file;
  // A link or a frame to a page in another folder. It opens under the grant it came with and gains nothing: a page could
  // frame one it ships next to the saves and have it pass them on. Only on a header scripts cannot set, so no script reads it.
  if (!file && PAGE.has(path.extname(r.file).toLowerCase()) && OPENS.has(c.req.header("sec-fetch-dest") ?? ""))
    file = pageFile(rel, r, path.posix.dirname(path.posix.normalize(decodeURIComponent(rel).split("\\").join("/"))).replace(/^\.$/, ""));
  if (!file) return c.json({ error: "forbidden path" }, 403);
  const ext = path.extname(file).toLowerCase();
  // Chat uploads are arbitrary user files: only raster images render inline, everything else downloads, sandboxed.
  // Decide on the canonical file, not the URL spelling (//, ./, letter case and look-alike letters (ſ = s) on a case-insensitive disk):
  // `native` gives the name as it is on the disk.
  const canon = (f: string) => { try { return fs.realpathSync.native(f).toLowerCase(); } catch { return path.resolve(f).toLowerCase(); } };
  const upload = canon(file).startsWith(canon(path.join(cfg.dataDir, "chat-uploads")) + path.sep);
  // Browsers send Sec-Fetch-Dest to https and localhost only; over plain HTTP (a device in the home network) an opened page is known by its Accept header.
  const dest = c.req.header("sec-fetch-dest");
  // Only the studio or the person gets a grant (link, frame, address bar): a sandboxed page could send its own tab to a page
  // it ships in another folder and collect that folder's grant too. Its requests are cross-site and carry no Referer.
  const site = c.req.header("sec-fetch-site");
  const opens = dest === undefined
    ? /\btext\/html\b/i.test(c.req.header("accept") ?? "") && sameOrigin(c, c.req.header("referer") ?? "")
    : OPENS.has(dest) && (site === "same-origin" || site === "none");
  if (PAGE.has(ext) && granted === undefined && !upload && opens) {
    const to = pageUrl(cfg.id, rel);
    if (to) { c.header("Cache-Control", "no-store"); return c.redirect(to + new URL(c.req.url).search, 302); }
  }
  const res = await serveFile(c, file, Number(c.req.query("w")) || undefined);
  const out = new Response(res.body, res);
  out.headers.set("X-Content-Type-Options", "nosniff");
  if (PAGE.has(ext)) out.headers.set("Content-Security-Policy", pageCsp(c));
  if (granted !== undefined) {
    out.headers.set("Access-Control-Allow-Origin", "*");
    out.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    out.headers.set("Referrer-Policy", "no-referrer"); // the grant is in the URL
  }
  if (upload && !/^image\/(png|jpeg|gif|webp)$/.test(out.headers.get("content-type") ?? "")) {
    out.headers.set("Content-Type", "application/octet-stream");
    out.headers.set("Content-Disposition", "attachment");
    out.headers.set("Content-Security-Policy", "sandbox");
  }
  return out;
}

/** Plain URL of a `/files/~page/<grant>/…` path whose grant is from an earlier server run. */
export const withoutGrant = (urlPath: string) => {
  const rest = urlPath.slice(PAGE_PREFIX.length).replace(/^[^/]*\/+/, "");
  let p = rest; try { p = decodeURIComponent(rest); } catch { /* not UTF-8: escaped as it is, and refused when it is opened */ }
  return "/files/" + encodePath(p);
};

export async function serveFile(c: Context, file: string, width?: number): Promise<Response> {
  const ext = path.extname(file).toLowerCase();
  let target = file; let type = MIME[ext] ?? "application/octet-stream";
  const st = fs.statSync(file);
  if (width && RESIZABLE.has(ext)) {
    const w = Math.min(Math.max(Math.round(width), 16), 4096);
    const key = crypto.createHash("sha1").update(`${file}|${st.mtimeMs}|${st.size}|${w}`).digest("hex");
    target = path.join(THUMB_DIR, `${key}.webp`); type = "image/webp";
    if (!fs.existsSync(target)) {
      fs.mkdirSync(THUMB_DIR, { recursive: true });
      const tmp = `${target}.${process.pid}.tmp`;
      await sharp(file).resize({ width: w, withoutEnlargement: true }).webp({ quality: 82 }).toFile(tmp);
      fs.renameSync(tmp, target);
    }
  }
  const tst = fs.statSync(target);
  const etag = `"${tst.size.toString(16)}-${Math.round(tst.mtimeMs).toString(16)}"`;
  const headers: Record<string, string> = { "Content-Type": type, ETag: etag, "Cache-Control": "no-cache", "Accept-Ranges": "bytes" };
  if (c.req.header("if-none-match") === etag) return new Response(null, { status: 304, headers });
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : tst.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : tst.size - 1;
    if (start >= tst.size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${tst.size}` } });
    end = Math.min(end, tst.size - 1); start = Math.max(0, start);
    return new Response(Readable.toWeb(fs.createReadStream(target, { start, end })) as ReadableStream, {
      status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${tst.size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(target)) as ReadableStream, { headers: { ...headers, "Content-Length": String(tst.size) } });
}
