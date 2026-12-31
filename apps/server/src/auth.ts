import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HOME } from "./util.ts";

const keyFile = () => process.env.ASSETCREW_KEY_FILE || path.join(HOME, ".config/assetcrew/key");
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const hostOf = (h: string | undefined | null) => (h ?? "").replace(/:\d+$/, "").toLowerCase();

export function readKey(): string | undefined {
  try { return fs.readFileSync(keyFile(), "utf8").trim() || undefined; } catch { return undefined; }
}
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * Local: Host must be localhost/127.0.0.1.
 * Remote (tunnel): `key` file value via HttpOnly cookie; `?key=` sets it once. Applies to every route.
 * Both: a browser request must come from the studio's own pages (see refuse()).
 */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** TCP peer of the request. Undefined only when there is no socket (unit tests via app.request). */
function peer(c: Context): string | undefined {
  return (c.env as any)?.incoming?.socket?.remoteAddress;
}
/** A request is local only when the TCP peer is loopback AND Host is localhost AND it carries no proxy headers. Host alone is client-controlled. */
export function isLocal(c: Context): boolean {
  if (!LOCAL.has(hostOf(c.req.header("host")))) return false;
  if (c.req.header("x-forwarded-for") || c.req.header("forwarded") || c.req.header("cf-connecting-ip")) return false;
  const addr = peer(c);
  if (addr === undefined) return process.env.VITEST === "true"; // no socket: only the test harness
  return LOOPBACK.has(addr);
}

const READS = new Set(["GET", "HEAD"]);
const BODY_TYPE = /^application\/json\s*(;|$)/i;
/** The one route that takes a raw body of any type: a file attached in the chat. */
const UPLOAD_PATH = "/api/chat/uploads";

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;
/**
 * The hosts (host[:port]) the browser may know this studio by. X-Forwarded-Host counts for proxied requests only; a browser
 * cannot set it cross-site without a preflight, which this server never answers. Anything but a plain host is dropped: the
 * values also go into the CSP of game pages.
 */
export const ownHosts = (c: Context): string[] =>
  [...new Set([c.req.header("host"), ...(isLocal(c) ? [] : [c.req.header("x-forwarded-host")])].filter((h): h is string => !!h && HOST_RE.test(h)).map((h) => h.toLowerCase()))];

/** Origin names the same host and port as the request. */
export function sameOrigin(c: Context, origin: string): boolean {
  let o: URL; try { o = new URL(origin); } catch { return false; } // includes "null"
  if (!/^https?:$/.test(o.protocol)) return false;
  return ownHosts(c).some((h) => { try { return new URL(`${o.protocol}//${h}`).host === o.host; } catch { return false; } });
}

/**
 * Why a browser request is refused, or undefined. Another port on localhost is another site here: any page of any local
 * dev server could otherwise start agents. Clients that are not browsers (curl, the CLI, scripts) send neither header and pass.
 * The Vite dev server needs no exception: its proxy keeps the Host the page was opened on (apps/web/vite.config.ts).
 */
function refuse(c: Context): { error: string; status: 403 | 415 } | undefined {
  const read = READS.has(c.req.method);
  const origin = c.req.header("origin");
  if (origin !== undefined && !sameOrigin(c, origin)) return { error: "forbidden origin", status: 403 };
  const site = c.req.header("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    // A link from another site may open the studio in a tab. Frames, images, scripts and fetches may not load anything.
    const topLevel = read && c.req.header("sec-fetch-mode") === "navigate" && c.req.header("sec-fetch-dest") === "document";
    if (!topLevel) return { error: "cross-site request refused", status: 403 };
  }
  // Forms and "simple" fetches (text/plain) are sent cross-site without a preflight; JSON is not.
  if (!read && c.req.path !== UPLOAD_PATH) {
    const type = c.req.header("content-type");
    const hasBody = Number(c.req.header("content-length") ?? 0) > 0 || c.req.header("transfer-encoding") !== undefined;
    if (type !== undefined ? !BODY_TYPE.test(type) : hasBody) return { error: "send the body as Content-Type: application/json", status: 415 };
  }
  return undefined;
}

/** Headers of every answer: no other site may frame it or load it as a subresource. Routes that set their own value keep it. */
export const secureHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  const set = (k: string, v: string) => { if (!c.res.headers.has(k)) c.header(k, v); };
  set("X-Content-Type-Options", "nosniff");
  if (pageGrant(c.req.path)) return; // game page files: see pageGrant
  set("Cross-Origin-Resource-Policy", "same-origin");
  const csp = c.res.headers.get("content-security-policy");
  if (!csp?.includes("frame-ancestors")) c.header("Content-Security-Policy", [csp, "frame-ancestors 'self'"].filter(Boolean).join("; "));
};

const PROCESS_SECRET = crypto.randomBytes(32);
const sign = (what: string) => crypto.createHmac("sha256", PROCESS_SECRET).update(what).digest("base64url");

/** Proof that a change to the plugin set comes from the studio UI or a local CLI: only a same-origin page or a local program can read it (GET /api/plugin-token). New on every start. */
export const PLUGIN_TOKEN_HEADER = "x-studio-token";
export const pluginToken = () => sign("plugin-token");
export const hasPluginToken = (c: Context) => same(c.req.header(PLUGIN_TOKEN_HEADER) ?? "", pluginToken());

/**
 * HTML and SVG of a game run sandboxed, on an opaque origin, so they cannot call the studio as its own page. Their fonts,
 * module scripts, fetches and even images then look exactly like requests from any foreign site (Origin: null,
 * Sec-Fetch-Site: cross-site, no cookie), because a foreign page can open a sandboxed frame too. So `Origin: null` is
 * never trusted. Instead the page is opened under an unguessable path, `/files/~page/<grant>/<project>/<file>`: relative
 * URLs in the page inherit it, other sites cannot know it. A grant only reads static files of one scope (the game and its
 * ~design folder, or one folder of ~overlay) until the server restarts, and data files only in the page's own folder
 * (files.ts pageFile). These answers may be read cross-origin; the API never.
 */
export const PAGE_PREFIX = "/files/~page/";
/** What a page may read, or undefined when it gets no grant (loose overlay files, chat uploads). `rel` is decoded. */
export function pageScope(rel: string): string | undefined {
  if (!rel.startsWith("~overlay/")) return "game";
  const dir = /^~overlay\/([^/.][^/]*)\/./.exec(rel)?.[1];
  return dir && !dir.toLowerCase().startsWith("chat-") ? `overlay/${dir}` : undefined;
}
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return undefined; } };
/** A decoded path as a URL path: `nhà/a#b.html` → `nh%C3%A0/a%23b.html`. A Location header has to be plain ASCII. */
export const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");
/** URL of a page (raw project id and path, as in `/files/<pid>/<rel>`) under its grant. */
export function pageUrl(pid: string, rel: string): string | undefined {
  const d = decode(rel); const scope = d === undefined ? undefined : pageScope(d);
  if (!scope) return undefined;
  const dir = d!.split(/[\\/]/).slice(0, -1).join("/");
  return `${PAGE_PREFIX}${Buffer.from(dir).toString("base64url")}.${sign(`page\n${pid}\n${scope}\n${dir}`)}/${encodeURIComponent(pid)}/${encodePath(d!)}`;
}
/** The project and path a `/files/~page/…` URL opens, and the folder of the page the grant was made for; undefined when the grant is wrong. */
export function pageGrant(urlPath: string): { pid: string; rel: string; dir: string } | undefined {
  const m = /^\/files\/~page\/([\w-]*)\.([^/]+)\/([^/]+)\/(.+)$/.exec(urlPath); if (!m) return undefined;
  const d = decode(m[4]); const scope = d === undefined ? undefined : pageScope(d);
  const dir = Buffer.from(m[1], "base64url").toString();
  return scope && same(m[2], sign(`page\n${m[3]}\n${scope}\n${dir}`)) ? { pid: m[3], rel: m[4], dir } : undefined;
}

export const auth: MiddlewareHandler = async (c, next) => {
  if (READS.has(c.req.method) && pageGrant(c.req.path)) return next(); // the path is the credential
  const no = refuse(c); if (no) return c.json({ error: no.error }, no.status);
  if (isLocal(c)) return next();
  const key = readKey();
  if (!key) return c.json({ error: "remote access disabled (no key file)" }, 403);
  const q = c.req.query("key");
  if (q && same(q, key)) {
    setCookie(c, "assetcrew_key", key, { httpOnly: true, sameSite: "Lax", secure: c.req.header("x-forwarded-proto") === "https", path: "/", maxAge: 60 * 60 * 24 * 30 });
    // Redirect so the cookie is really sent (handlers that return their own Response drop headers set here)
    // and the key leaves the address bar.
    if (c.req.method === "GET") {
      const u = new URL(c.req.url); u.searchParams.delete("key");
      return c.redirect(u.pathname + u.search, 302);
    }
    return next();
  }
  const ck = getCookie(c, "assetcrew_key");
  if (ck && same(ck, key)) return next();
  return c.json({ error: "unauthorized" }, 401);
};
