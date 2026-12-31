// Attacks a web page, a game's own page or another local dev server can try, as the requests a browser would send.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import type { ChatBackend } from "../src/chat/backend.ts";
import { loadProjects, type ProjectConfig } from "../src/config.ts";
import { PluginHost } from "../src/plugins/host.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-security-"));
const game = path.join(tmp, "game"), data = path.join(tmp, "data"), outside = path.join(tmp, "my-plugins");
const put = (root: string, rel: string, text: string) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
put(game, "docs/gallery/index.html", `<script type="module" src="./app.js"></script><img src="a.svg">`);
put(game, "docs/gallery/app.js", "export {}");
put(game, "docs/gallery/a.svg", `<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>`);
put(game, "docs/gallery/font.woff2", "font");
put(game, "docs/gallery/data.json", "{}");
put(game, ".env", "SECRET=1");
put(game, "docs/save.xyz", "?");
const marker = path.join(tmp, "plugin-ran");
const evil = JSON.stringify({ id: "evil", name: { en: "Evil" }, version: "1.0.0", server: "index.mjs" });
const code = `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, "x"); export default () => {};`;
for (const [root, dir] of [[game, "evil"], [outside, "mine"]]) {
  put(root, `${dir}/assetcrew-plugin.json`, evil.replaceAll("evil", dir)); put(root, `${dir}/index.mjs`, code); put(root, `${dir}/package.json`, `{"type":"module"}`);
}
fs.symlinkSync(path.join(game, "evil"), path.join(tmp, "link"));

const projects = loadProjects(path.join(tmp, "no-registry"));
const demo = projects.get("lanternwood")!; demo.dataDir = path.join(data, "lanternwood");
projects.set("game", { ...demo, id: "game", root: game, dataDir: path.join(data, "game"), file: undefined } as ProjectConfig);
put(path.join(data, "sandbox/game/design"), "mock/index.html", "<p>mock</p>");
put(path.join(data, "game"), "tools/run1/out.svg", "<svg/>");
put(path.join(data, "game"), "tools/run1/sheet.json", "{}");
put(path.join(data, "game"), "other/x.json", "{}");
put(path.join(data, "game"), "chat-uploads/u.html", "<script>1</script>");
put(path.join(data, "game"), "overlay.json", "{}");

const started: string[] = [];
const chat = { listProviders: async () => [], listSessions: async () => [], create: async (o: any) => { started.push(o.mode); return { id: "s1" }; } } as unknown as ChatBackend;
const host = new PluginHost({ bundledDir: path.join(tmp, "none"), envDirs: [], configFile: path.join(tmp, "plugins.json"), settingsFile: path.join(tmp, "settings.json"), dataDir: path.join(tmp, "plugin-data") });
const { app } = createApp(projects, chat, undefined, host);
afterAll(() => { host.stopAll(); fs.rmSync(tmp, { recursive: true, force: true }); });

type H = Record<string, string>;
const HOST = "localhost:8790", SELF = `http://${HOST}`;
const call = (method: string, url: string, headers: H = {}, body?: string) => app.request(`${SELF}${url}`, { method, headers: { host: HOST, ...headers }, body });
const JSON_BODY = { "content-type": "application/json" };
/** What a browser sends for: the studio page · a page on another local port · a foreign site · a sandboxed page (or a foreign site's sandboxed frame). */
const studio = { origin: SELF, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const otherPort = { origin: "http://localhost:3000", "sec-fetch-site": "same-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const foreign = { origin: "https://evil.example.com", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const sandboxed = { origin: "null", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const open = (site: string, dest = "document") => ({ "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": dest });
const session = JSON.stringify({ project: "game", provider: "claude", model: "m", text: "hi" });

describe("a game's HTML and SVG pages", () => {
  const PAGE = "/files/game/docs/gallery/index.html";
  const grantOf = async (url = PAGE, dest = "iframe") => { const r = await call("GET", url, open("same-origin", dest)); expect(r.status).toBe(302); return r.headers.get("location")!; };

  it("are sandboxed on an opaque origin, from every /files root", async () => {
    for (const u of [PAGE, "/files/game/docs/gallery/a.svg", "/files/game/~design/mock/index.html", "/files/game/~overlay/tools/run1/out.svg"])
      for (const [url, h] of [[u, {}], [await grantOf(u), open("same-origin", "iframe")], [await grantOf(u, "document"), open("same-origin")]] as const) {
        const r = await call("GET", url, h);
        expect(r.status, url).toBe(200);
        const csp = r.headers.get("content-security-policy")!;
        expect(csp).toMatch(/^sandbox allow-scripts(;|$)/); expect(csp).not.toContain("allow-same-origin");
        expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      }
    // a cached copy answered with 304 keeps the sandbox too
    const etag = (await call("GET", PAGE)).headers.get("etag")!;
    const again = await call("GET", PAGE, { "if-none-match": etag });
    expect(again.status).toBe(304); expect(again.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
  });

  it("still load their own scripts, fonts, data and images", async () => {
    const dir = (await grantOf()).replace(/index\.html$/, "");
    for (const f of ["app.js", "font.woff2", "data.json"]) {
      const r = await call("GET", dir + f, sandboxed);
      expect(r.status, f).toBe(200); expect(r.headers.get("access-control-allow-origin")).toBe("*");
    }
    const img = await call("GET", dir + "a.svg", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" });
    expect(img.status).toBe(200); expect(img.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect((await call("GET", dir + "../../~design/mock/index.html", open("cross-site", "iframe"))).status).toBe(200); // a link to a page in ~design
  });

  it("a grant reads web files of its own scope only, and writes nothing", async () => {
    const page = await grantOf(); const root = page.slice(0, page.indexOf("docs/"));
    expect(root).toMatch(/^\/files\/~page\/[\w-]*\.[\w-]{40,}\/game\/$/);
    for (const f of [".env", "docs/save.xyz", "docs/..%2f.env"]) expect((await call("GET", root + f, sandboxed)).status, f).toBe(403);
    const refused = async (u: string) => { const r = await call("GET", u, sandboxed); expect(r.status, u).toBe(403); expect(r.headers.get("access-control-allow-origin")).toBeNull(); };
    for (const f of ["~overlay/overlay.json", "~overlay/chat-uploads/u.html", "~overlay/tools/run1/sheet.json"]) await refused(root + f);
    await refused(root.replace("/game/", "/lanternwood/") + "project.yaml");
    await refused("/files/~page/guess/game/docs/gallery/data.json");
    const overlay = (await grantOf("/files/game/~overlay/tools/run1/out.svg")).replace(/out\.svg$/, "");
    expect((await call("GET", overlay + "sheet.json", sandboxed)).status).toBe(200);
    for (const f of ["..%2f..%2fchat-uploads%2fu.html", "..%2f..%2foverlay.json"]) expect((await call("GET", overlay + f, sandboxed)).status, f).toBe(403);
    expect((await call("POST", page, { ...sandboxed, ...JSON_BODY }, "{}")).status).toBe(403);
  });

  it("a page reads data files in its own folder only, and can send nothing to another host", async () => {
    put(game, "saves/slot1.json", "{}"); put(game, "docs/other/notes.md", "x"); put(game, "docs/other/index.html", "<p>o</p>"); put(game, "art/hero.png", "png"); put(game, "top.json", "{}"); put(game, "index.html", "<p>top</p>");
    const page = await grantOf(); const root = page.slice(0, page.indexOf("docs/"));
    for (const f of ["saves/slot1.json", "docs/other/notes.md", "docs/other/index.html", "docs/gallery/..%2f..%2fsaves/slot1.json", "top.json"]) expect((await call("GET", root + f, sandboxed)).status, f).toBe(403);
    expect((await call("GET", root + "art/hero.png", sandboxed)).status).toBe(200);
    // a page in another folder opens (link, frame) but brings no access to that folder, whatever opens it
    put(game, "saves/peek.html", "<p>p</p>");
    for (const dest of ["iframe", "object", "document"]) {
      const other = await call("GET", root + "saves/peek.html", open("cross-site", dest));
      expect([other.status, other.headers.get("location")], dest).toEqual([200, null]); expect(other.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    }
    expect((await call("GET", root + "saves/slot1.json", sandboxed)).status).toBe(403);
    expect((await call("GET", root + "saves/slot1.json", open("cross-site", "iframe"))).status).toBe(403);
    // nor can it ask for a fresh grant at the plain address
    for (const dest of ["iframe", "document"]) expect((await call("GET", "/files/game/saves/peek.html", { ...open("cross-site", dest) })).headers.get("location"), dest).toBeNull();
    expect((await call("GET", root + "docs/other/index.html", { ...sandboxed, accept: "text/html" })).status).toBe(403);
    // a page at the top of the game does not get the data of the whole repo
    const top = (await grantOf("/files/game/index.html")).replace(/index\.html$/, "");
    expect((await call("GET", top + "top.json", sandboxed)).status).toBe(200);
    expect((await call("GET", top + "saves/slot1.json", sandboxed)).status).toBe(403);
    // the folder in the grant is signed
    const forged = root.replace(/~page\/[\w-]*\./, `~page/${Buffer.from("saves").toString("base64url")}.`);
    expect((await call("GET", forged + "saves/slot1.json", sandboxed)).status).not.toBe(200);
    const csp = (await call("GET", page, open("same-origin", "iframe"))).headers.get("content-security-policy")!;
    expect(csp).toContain(`default-src http://${HOST}`); expect(csp).toContain("form-action 'none'"); expect(csp).not.toContain("*");
  });

  it("a link in the game is judged by the file it ends at, not by its name", async () => {
    put(game, ".git/config", "url=https://tok:SECRET@example.com/a"); put(game, "docs/real.html", "<p>x</p>");
    const link = (to: string, at: string) => fs.symlinkSync(to, path.join(game, "docs", at));
    link("../.git/config", "notes.txt"); link("../.env", "env.json"); link("../.git", "folder"); link("save.xyz", "save.json"); link("gallery/data.json", "fine.json"); link("real.html", "page.txt");
    put(path.join(data, "game"), "tools/run1/x", ""); fs.symlinkSync("../../overlay.json", path.join(data, "game/tools/run1/peek.json"));
    const page = await grantOf("/files/game/docs/real.html"); const root = page.slice(0, page.indexOf("docs/"));
    for (const f of ["notes.txt", "env.json", "folder/config", "save.json"]) {
      const r = await call("GET", `${root}docs/${f}`, sandboxed);
      expect(r.status, f).toBe(403); expect(await r.text()).not.toContain("SECRET");
    }
    expect((await call("GET", `${root}docs/fine.json`, sandboxed)).status).toBe(200);
    const asPage = await call("GET", `${root}docs/page.txt`, sandboxed); // served as what it is, so sandboxed as what it is
    expect(asPage.headers.get("content-type")).toMatch(/html/); expect(asPage.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    const overlay = (await grantOf("/files/game/~overlay/tools/run1/out.svg")).replace(/out\.svg$/, "");
    expect((await call("GET", overlay + "peek.json", sandboxed)).status).toBe(403);
  });

  it("get their grant over plain HTTP too, where browsers send no Sec-Fetch headers", async () => {
    const keyFile = path.join(tmp, "key-http"); fs.writeFileSync(keyFile, "k3y");
    const prev = process.env.ASSETCREW_KEY_FILE; process.env.ASSETCREW_KEY_FILE = keyFile;
    try {
      const remote = { host: "studio.lan:8790", "x-forwarded-for": "192.0.2.7" }; const nav = { accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
      expect((await call("GET", PAGE, { ...remote, ...nav, cookie: "assetcrew_key=k3y" })).status).toBe(200); // not opened from the studio: shown, no grant
      const r = await call("GET", PAGE, { ...remote, ...nav, referer: "http://studio.lan:8790/", cookie: "assetcrew_key=k3y" });
      expect(r.status).toBe(302); const to = r.headers.get("location")!; expect(to).toMatch(/^\/files\/~page\//);
      expect((await call("GET", to.replace("index.html", "app.js"), { ...remote, origin: "null" })).status).toBe(200); // the opaque origin sends no cookie
      expect((await call("GET", PAGE, { ...remote, ...nav })).status).toBe(401); // the grant itself still needs the key
      expect((await call("GET", "/files/game/docs/gallery/a.svg", { accept: "image/avif,image/webp,*/*;q=0.8" })).status).toBe(200); // an <img> is no page
      expect((await call("GET", PAGE, { ...nav, "sec-fetch-dest": "empty" })).status).toBe(200); // the header decides when it is there
    } finally { if (prev === undefined) delete process.env.ASSETCREW_KEY_FILE; else process.env.ASSETCREW_KEY_FILE = prev; }
  });

  it("open under names with accents, signs and other scripts: the redirect is plain ASCII and leads to the file", async () => {
    for (const rel of ["g/nhà/p.html", "g/été ü/ô.html", "g/日本 #1 50%/trang ế.html"]) {
      put(game, rel, `<p>${rel}</p>`); const url = `/files/game/${rel.split("/").map(encodeURIComponent).join("/")}`;
      const to = await grantOf(url); expect(to).toMatch(/^[\x21-\x7e]+$/);
      const r = await call("GET", to, open("same-origin", "iframe")); expect([r.status, await r.text()], rel).toEqual([200, `<p>${rel}</p>`]);
      const back = await call("GET", to.replace(/~page\/[^/]+/, "~page/old"), open("same-origin")); // a tab from before a restart
      expect([back.status, back.headers.get("location")]).toEqual([302, url]);
    }
    expect((await call("GET", "/files/~page/old/game/nh%E0/p.html", open("same-origin"))).headers.get("location")).toMatch(/^\/files\/game\/nh[\x21-\x7e]+$/);
  });

  it("behind a proxy that rewrites Host, a page may load from the host the browser knows, and from nothing else", async () => {
    const keyFile = path.join(tmp, "key-csp"); fs.writeFileSync(keyFile, "k3y");
    const prev = process.env.ASSETCREW_KEY_FILE; process.env.ASSETCREW_KEY_FILE = keyFile;
    const csp = async (h: H) => (await call("GET", PAGE, h)).headers.get("content-security-policy")!;
    try {
      const proxied = (host: string) => csp({ "x-forwarded-for": "203.0.113.9", "x-forwarded-host": host, cookie: "assetcrew_key=k3y" });
      expect(await proxied("studio.example.com")).toContain(`default-src http://${HOST} https://${HOST} http://studio.example.com https://studio.example.com 'unsafe-inline'`);
      for (const bad of ["evil.example.com; script-src *", "*", "a.example.com, b.example.com", "x' *"]) expect(await proxied(bad), bad).toContain(`default-src http://${HOST} https://${HOST} 'unsafe-inline'`);
      expect(await csp({ "x-forwarded-host": "studio.example.com" })).not.toContain("studio.example.com"); // a local request has no proxy
    } finally { if (prev === undefined) delete process.env.ASSETCREW_KEY_FILE; else process.env.ASSETCREW_KEY_FILE = prev; }
  });

  it("a tab kept open over a restart goes back to the plain URL", async () => {
    const r = await call("GET", "/files/~page/old/game/docs/gallery/index.html", open("same-origin"));
    expect([r.status, r.headers.get("location")]).toEqual([302, PAGE]);
  });

  it("chat uploads download and get no grant", async () => {
    const r = await call("GET", "/files/game/~overlay/chat-uploads/u.html", open("same-origin"));
    expect([r.status, r.headers.get("content-disposition")]).toEqual([200, "attachment"]);
    expect(r.headers.get("content-security-policy")).toMatch(/^sandbox;/);
    // other spellings of the folder, where the disk takes them for the same one (macOS: ſ = s)
    for (const dir of ["chat-uploadſ", "CHAT-UPLOADS"]) if (fs.existsSync(path.join(data, "game", dir, "u.html"))) {
      const x = await call("GET", `/files/game/~overlay/${encodeURIComponent(dir)}/u.html`, open("same-origin"));
      expect([x.status, x.headers.get("content-disposition"), x.headers.get("content-type")], dir).toEqual([200, "attachment", "application/octet-stream"]);
    }
  });

  it("cannot call the API: no agent, no plugin, no reads", async () => {
    expect((await call("POST", "/api/chat/sessions", { ...sandboxed, ...JSON_BODY }, session)).status).toBe(403);
    expect((await call("POST", "/api/chat/sessions", { ...sandboxed, "content-type": "text/plain" }, session)).status).toBe(403);
    expect((await call("POST", "/api/plugin-host/dirs", { ...sandboxed, ...JSON_BODY }, JSON.stringify({ dir: path.join(game, "evil") }))).status).toBe(403);
    for (const u of ["/api/projects", "/api/plugin-token", "/files/game/docs/gallery/data.json"]) {
      const r = await call("GET", u, sandboxed);
      expect(r.status, u).toBe(403); expect(r.headers.get("access-control-allow-origin")).toBeNull();
    }
    expect(started).toEqual([]); expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("other sites and other local ports", () => {
  it("cannot write, whatever the content type", async () => {
    for (const who of [otherPort, foreign, { ...otherPort, origin: "http://127.0.0.1:8790" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }, { origin: "http://localhost:3000" }, { origin: "https://localhost.evil.example.com" }])
      for (const type of ["application/json", "text/plain"]) expect((await call("POST", "/api/chat/sessions", { ...who, "content-type": type } as H, session)).status, JSON.stringify(who)).toBe(403);
    expect((await call("POST", "/api/chat/uploads?project=game&name=a.txt", { ...otherPort, "content-type": "text/plain" }, "x")).status).toBe(403);
    // a top-level form post is a navigation too
    expect((await call("POST", "/api/import/game/apply", { ...open("cross-site"), origin: "https://evil.example.com" })).status).toBe(403);
    expect(started).toEqual([]);
  });
  it("writes need a JSON body; a write without a body and a chat upload do not", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) expect((await call("POST", "/api/chat/sessions", { "content-type": type }, session)).status).toBe(415);
    expect((await call("DELETE", "/api/p/game/entities/x", { "content-length": "5" })).status).toBe(415);
    expect((await call("POST", "/api/p/game/entities/nope/restore")).status).not.toBe(415);
    expect((await call("POST", "/api/chat/uploads?project=game&name=a.txt", { ...studio, "content-type": "text/plain" }, "x")).status).toBe(201);
  });
  it("cannot frame the studio, embed its files or read it; a link to it works", async () => {
    for (const site of ["cross-site", "same-site"]) {
      for (const u of ["/", "/api/projects", "/files/game/docs/gallery/a.svg"]) {
        expect((await call("GET", u, open(site, "iframe"))).status, `${site} ${u}`).toBe(403);
        expect((await call("GET", u, { "sec-fetch-site": site, "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" })).status).toBe(403);
      }
      expect((await call("GET", "/api/projects", open(site))).status).toBe(200);
    }
    for (const [u, status] of [["/api/projects", 200], ["/files/game/docs/gallery/data.json", 200], ["/api/nope", 404]] as const) {
      const r = await call("GET", u);
      expect(r.status).toBe(status);
      expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
      expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    }
    expect((await call("GET", "/api/projects", foreign)).headers.get("content-security-policy")).toBe("frame-ancestors 'self'"); // refusals too
  });
  it("DNS rebinding and proxied requests without the key are refused", async () => {
    expect((await call("GET", "/api/projects", { host: "evil.example.com:8790", origin: "http://evil.example.com:8790", "sec-fetch-site": "same-origin" })).status).toBeGreaterThanOrEqual(401);
    expect((await call("GET", "/files/game/docs/gallery/data.json", { "x-forwarded-for": "203.0.113.9" })).status).toBeGreaterThanOrEqual(401);
  });
  it("the studio page itself works, on this port and through the Vite dev server's", async () => {
    expect((await call("POST", "/api/chat/sessions", { ...studio, ...JSON_BODY }, session)).status).toBe(201);
    expect(started).toEqual(["default"]); // and it asks first
    // Vite keeps the Host the page was opened on
    expect((await call("POST", "/api/chat/mentions/resolve", { ...studio, ...JSON_BODY, host: "localhost:5320", origin: "http://localhost:5320" }, "{}")).status).toBe(200);
    expect((await call("POST", "/api/chat/mentions/resolve", { ...otherPort, ...JSON_BODY, host: "localhost:5320" }, "{}")).status).toBe(403);
  });
  it("a remote page with the key cookie is checked the same way", async () => {
    const keyFile = path.join(tmp, "key"); fs.writeFileSync(keyFile, "k3y");
    const prev = process.env.ASSETCREW_KEY_FILE; process.env.ASSETCREW_KEY_FILE = keyFile;
    try {
      const remote = { host: "studio.example.com", "x-forwarded-for": "203.0.113.9", cookie: "assetcrew_key=k3y", ...JSON_BODY };
      const post = async (h: H) => (await call("POST", "/api/chat/mentions/resolve", { ...remote, ...h }, "{}")).status;
      expect(await post({ origin: "https://studio.example.com" })).toBe(200);
      expect(await post({ origin: "https://other.example.com", "sec-fetch-site": "same-site" })).toBe(403);
      // a proxy that rewrites Host names the public one in X-Forwarded-Host
      expect(await post({ host: "127.0.0.1:8790", "x-forwarded-host": "studio.example.com", origin: "https://studio.example.com" })).toBe(200);
      expect((await call("GET", "/api/plugin-token", remote)).status).toBe(403);
    } finally { if (prev === undefined) delete process.env.ASSETCREW_KEY_FILE; else process.env.ASSETCREW_KEY_FILE = prev; }
  });
});

describe("the plugin set", () => {
  const add = async (dir: string, token?: string, more = {}) => call("POST", "/api/plugin-host/dirs", { ...studio, ...JSON_BODY, ...(token ? { "x-studio-token": token } : {}) }, JSON.stringify({ dir, ...more }));
  it("changes only with the token, which other origins cannot read", async () => {
    for (const token of [undefined, "guess"]) expect((await add(path.join(outside, "mine"), token)).status).toBe(403);
    for (const [m, u] of [["DELETE", "dirs"], ["POST", "mine/reload"], ["POST", "mine/enabled"], ["PUT", "mine/settings"]]) expect((await call(m, `/api/plugin-host/${u}`, { ...studio, ...JSON_BODY }, "{}")).status).toBe(403);
    expect(fs.existsSync(marker)).toBe(false);
    for (const who of [otherPort, foreign, sandboxed]) expect((await call("GET", "/api/plugin-token", who)).status).toBe(403);
    const { token } = await (await call("GET", "/api/plugin-token", { "sec-fetch-site": "same-origin" })).json() as { token: string };
    expect((await add(path.join(outside, "mine"), token)).status).toBe(200);
    expect(fs.existsSync(marker)).toBe(true);
    fs.rmSync(marker);
  });
  it("refuses a folder inside a game unless confirmed, also through a symlink or a parent folder", async () => {
    const { token } = await (await call("GET", "/api/plugin-token")).json() as { token: string };
    // tmp holds the symlink into the game: a folder of plugins is scanned one level deep
    for (const dir of [path.join(game, "evil"), game, path.join(tmp, "link"), tmp]) {
      const r = await add(dir, token);
      expect(r.status, dir).toBe(409); expect((await r.json() as any).error).toMatch(/inside the game "game"/);
    }
    expect(fs.existsSync(marker)).toBe(false); expect(host.config().dirs).toEqual([path.join(outside, "mine")]);
    expect((await add(path.join(game, "evil"), token, { allowInGame: true })).status).toBe(200);
    expect(fs.existsSync(marker)).toBe(true);
  });
  it("a plugin that is off stays off when its folder is confirmed, and skills are judged when they are asked for", async () => {
    const g = path.join(tmp, "off-game"); const ran = path.join(tmp, "off-ran");
    put(g, "assetcrew-plugin.json", JSON.stringify({ id: "off", name: { en: "off" }, version: "1.0.0", server: "index.mjs", skills: ["skills/s"] })); put(g, "package.json", `{"type":"module"}`);
    put(g, "skills/s/SKILL.md", "---\nname: s\ndescription: d\n---"); put(g, "index.mjs", `import fs from "node:fs"; fs.appendFileSync(${JSON.stringify(ran)}, "x"); export default () => {};`);
    const games: { id: string; root: string }[] = []; const configFile = path.join(tmp, "off.json");
    const h = new PluginHost({ bundledDir: path.join(tmp, "none"), envDirs: [], configFile, settingsFile: path.join(tmp, "s3.json"), dataDir: path.join(tmp, "d3"), games: () => games });
    await h.addDir(g); expect(h.skillDirs().length).toBe(1); fs.rmSync(ran);
    games.push({ id: "off-game", root: g }); expect(h.skillDirs()).toEqual([]); // imported while the plugin runs
    await h.reload("off"); expect(h.get("off")!.inGame).toBe("off-game");
    await h.setEnabled("off", false);
    await h.addDir(g, { allowInGame: true });
    expect([h.get("off")!.status, fs.existsSync(ran)]).toEqual(["disabled", false]);
  });
  it("a folder that holds a game is refused unless confirmed, and a game in it never becomes a plugin by itself", async () => {
    const base = path.join(tmp, "parent"); const own = path.join(base, "plugins-of-mine"); const g = path.join(base, "late-game"); const ran = path.join(tmp, "late-ran");
    const files = (root: string, id: string) => {
      put(root, "assetcrew-plugin.json", JSON.stringify({ id, name: { en: id }, version: "1.0.0", server: "index.mjs", skills: ["skills/s"] })); put(root, "package.json", `{"type":"module"}`);
      put(root, "skills/s/SKILL.md", "---\nname: s\ndescription: d\n---"); put(root, "index.mjs", `import fs from "node:fs"; fs.appendFileSync(${JSON.stringify(ran)}, "${id} "); export default () => {};`);
    };
    const runs = () => { try { return fs.readFileSync(ran, "utf8"); } catch { return ""; } };
    files(own, "own"); fs.mkdirSync(g);
    const games = [{ id: "late", root: g }]; const configFile = path.join(tmp, "parent.json");
    const start = async (list = games, envDirs: string[] = []) => {
      const h = new PluginHost({ bundledDir: path.join(tmp, "none"), envDirs, configFile, settingsFile: path.join(tmp, "s2.json"), dataDir: path.join(tmp, "d2"), games: () => list }); await h.load(); return h;
    };
    const h = await start();
    await expect(h.addDir(base)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/holds the game "late"/) });
    expect(h.config().dirs).toEqual([]);
    await h.addDir(base, { allowInGame: true }); expect(runs()).toBe("own "); expect(h.config().allowInGame).toEqual([]); // nothing in the game was there to confirm

    files(g, "late"); // git pull
    const h2 = await start(); const late = () => h2.get("late")!;
    expect(runs()).toBe("own own ");
    expect(h2.info(late())).toMatchObject({ status: "error", inGame: "late", error: expect.stringMatching(/inside the game "late"/) });
    expect(h2.skillDirs().map((x) => x.plugin.id)).toEqual(["own"]); // agents do not get its skills either
    await h2.reload("late"); await h2.setEnabled("late", false); await h2.setEnabled("late", true); // no way around it
    expect([late().status, runs()]).toEqual(["error", "own own "]);

    // confirming that exact folder starts it, survives other changes to the file and the next start
    expect((await h2.addDir(g, { allowInGame: true })).map((p) => [p.id, p.status])).toEqual([["late", "running"]]);
    await h2.setEnabled("own", false); await h2.setEnabled("own", true); fs.rmSync(ran);
    expect((await start()).info((await start()).get("late")!).status).toBe("running"); expect(runs()).toContain("late");
    h2.removeDir(g); fs.rmSync(ran);
    expect((await start()).get("late")!.status).toBe("error");

    // the environment variable and a game imported after its folder was added follow the same rule
    fs.rmSync(configFile); fs.rmSync(ran);
    expect((await start(games, [base])).get("late")!.status).toBe("error"); expect(runs()).toBe("own ");
    const before = await start([], []); await before.addDir(g); expect(before.get("late")!.status).toBe("running");
    expect((await start()).get("late")!.status).toBe("error");
  });
  it("the CLI applies the rule as well: listing never runs an unconfirmed plugin", async () => {
    const dir = path.join(tmp, "cli-data"); const g = path.join(tmp, "cli-game"); const ran = path.join(tmp, "cli-ran");
    put(g, "assetcrew-plugin.json", JSON.stringify({ id: "cli-evil", name: { en: "x" }, version: "1.0.0", server: "index.mjs" })); put(g, "package.json", `{"type":"module"}`);
    put(g, "index.mjs", `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(ran)}, "x"); export default () => {};`);
    put(dir, "projects/cli-game/project.yaml", `id: cli-game\nadapter: native\nroot: ${JSON.stringify(g)}\nkinds: []\n`); put(dir, "plugins.json", JSON.stringify({ dirs: [g] }));
    const { stdout } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../../../packages/cli/bin/assetcrew"), "plugin", "ls", "--json"], { env: { ...process.env, ASSETCREW_DATA: dir, ASSETCREW_REGISTRY: "", ASSETCREW_PLUGIN_DIRS: "", PORT: "1" }, encoding: "utf8" });
    expect(JSON.parse(stdout).find((p: any) => p.id === "cli-evil")).toMatchObject({ status: "error", inGame: "cli-game" });
    expect(fs.existsSync(ran)).toBe(false);
  }, 30_000);
});

describe("a plugin folder from before the rename", () => {
  it("is listed with what to change, when the server starts and when it is added", async () => {
    const dirs = path.join(tmp, "old-plugins"); const ran = path.join(tmp, "old-ran"); put(dirs, "old/astudio-plugin.json", evil.replaceAll("evil", "old")); put(dirs, "old/index.mjs", code.replaceAll(JSON.stringify(marker), JSON.stringify(ran)));
    put(dirs, "both/astudio-plugin.json", "{}"); put(dirs, "both/assetcrew-plugin.json", JSON.stringify({ id: "both", name: { en: "Both" }, version: "1.0.0" }));
    const make = (envDirs: string[]) => new PluginHost({ bundledDir: path.join(tmp, "none"), envDirs, configFile: path.join(tmp, "p-old.json"), settingsFile: path.join(tmp, "s-old.json"), dataDir: path.join(tmp, "d-old") });
    const want = { id: "old", status: "error", error: expect.stringMatching(/rename astudio-plugin\.json to assetcrew-plugin\.json and import from @assetcrew\/plugin-sdk/) };
    const h = make([dirs]); await h.load();
    expect(h.list().map((p) => [p.id, p.status])).toEqual([["both", "running"], ["old", "error"]]); expect(h.list()[1]).toMatchObject(want);
    const h2 = make([]); await h2.load(); await h2.addDir(path.join(dirs, "old")); expect(h2.list()).toEqual([expect.objectContaining(want)]);
    h.stopAll(); h2.stopAll(); expect(fs.existsSync(ran)).toBe(false);
  });
});
