// `pnpm build:demo`: the studio as a static site (apps/web/dist-demo) that shows the bundled example without a server.
// Starts the real server on a temp data folder, saves the answers the UI needs (snapshot.json) and the media they name,
// and builds the web app in vite mode "demo" (src/fixtures/demo answers the API from the snapshot).
//   --base <path>   site folder, default "./" (works in any folder)      --repo <url>   install link, default: the git origin
//   --by <url>     who made it, a link in the bar, default: none
//   --games <file> games reviewed with the studio, behind a button in the bar, default: none. A JSON list of
//                  {name, text: {en, vi?}, image: "<file beside the list>", links: [{label: {en, vi?}, url}]}
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pnpm } from "./pnpm.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const OUT = path.join(ROOT, "apps/web/dist-demo");

/** The real server on a free port with an empty home and data folder, so nothing of this machine can reach the snapshot. */
export async function startServer() {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-demo-")));
  const port = await new Promise((done, fail) => {
    const s = net.createServer().once("error", fail);
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); });
  });
  const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR)$/i.test(k)));
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.join(ROOT, "apps/server"), stdio: ["ignore", "pipe", "pipe"],
    env: { ...keep, HOME: path.join(tmp, "home"), USERPROFILE: path.join(tmp, "home"), ASSETCREW_DATA: path.join(tmp, "data"), NODE_ENV: "production", HOST: "127.0.0.1", PORT: String(port) },
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) { const gone = new Promise((r) => child.once("exit", r)); child.kill(); await gone; }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    await new Promise((done, fail) => {
      let log = ""; const late = setTimeout(() => fail(new Error(`the server did not start:\n${log}`)), 60_000);
      const read = (d) => { log += d; if (log.includes(`:${port}`)) { clearTimeout(late); done(); } };
      child.stdout.on("data", read); child.stderr.on("data", read);
      child.once("error", fail); child.once("exit", (c) => { clearTimeout(late); fail(new Error(`the server stopped (${c}):\n${log}`)); });
    });
  } catch (e) { await stop(); throw e; }
  return { url: `http://127.0.0.1:${port}`, tmp, stop };
}

/** Absolute paths of this machine → paths inside the repo. */
export function scrub(value, tmp) {
  const roots = [[ROOT, ""], [tmp, "studio-data"]].map(([dir, to]) => [dir.replaceAll("\\", "/"), to]);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    if (typeof v !== "string") return v;
    let s = v;
    for (const [dir, to] of roots) {
      if (!s.replaceAll("\\", "/").includes(dir)) continue;
      s = s.replaceAll("\\", "/").replaceAll(`${dir}/`, to && `${to}/`).replaceAll(dir, to || ".");
    }
    return s;
  };
  return walk(value);
}

/** Everything the UI reads, without chat, import and the like: those answers describe the machine they come from. */
export async function takeSnapshot({ url, tmp }, repo = "", by = "") {
  const get = async (p) => { const r = await fetch(`${url}/api/${p}`); if (!r.ok) throw new Error(`GET /api/${p}: ${r.status}`); return scrub(await r.json(), tmp); };
  // Tools do not run here; whether this machine has their programs is no news to a visitor.
  const tools = async (p) => (await get(p)).map(({ reason: _r, ...t }) => ({ ...t, available: true }));
  const projects = [];
  for (const info of await get("projects")) {
    if (!info.root.startsWith("examples/")) throw new Error(`project ${info.id} is not an example of this repo`);
    const p = `p/${encodeURIComponent(info.id)}`;
    const entities = await get(`${p}/entities?archived=all`);
    const details = {};
    for (const e of entities) details[e.id] = await get(`${p}/entities/${encodeURIComponent(e.id)}`);
    projects.push({ info, entities, details, audio: await get(`${p}/audio`), maps: await get(`${p}/maps`), ui: await get(`${p}/ui`),
      tools: await tools(`${p}/tools`), skills: await get(`${p}/skills`), suggest: await get(`${p}/org/suggest`) });
  }
  if (!projects.length) throw new Error("no example project");
  const body = { v: 1, repo, ...(by && { by }), plugins: await get("plugins"), tools: await tools("tools"), projects };
  return { ...body, hash: createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 16) };
}

/** Every /files/ URL in a snapshot. */
export function fileUrls(value, out = new Set()) {
  if (typeof value === "string") { if (value.startsWith("/files/")) out.add(value.split(/[?#]/)[0]); }
  else if (value && typeof value === "object") for (const v of Object.values(value)) fileUrls(v, out);
  return out;
}

/** The list of `--games`, checked, with its pictures as data the caller writes: [{game, file, to}]. */
export function readGames(list) {
  const dir = fs.realpathSync(path.dirname(path.resolve(list))); const games = JSON.parse(fs.readFileSync(list, "utf8"));
  const text = (t) => typeof t?.en === "string" && t.en !== "" && (t.vi === undefined || typeof t.vi === "string");
  if (!Array.isArray(games)) throw new Error("--games: not a list");
  return games.map((g, i) => {
    const bad = (what) => { throw new Error(`--games: ${g?.name ?? `entry ${i + 1}`}: ${what}`); };
    if (typeof g?.name !== "string" || !g.name || !text(g.text)) bad("name or text is missing");
    if (!Array.isArray(g.links) || !g.links.every((l) => text(l?.label) && /^https:\/\/[^\s"<>]+$/.test(l.url))) bad("a link needs a label and an https URL");
    if (typeof g.image !== "string" || !/^[\w-]+\.(webp|png|jpg)$/.test(g.image)) bad("image must be a webp, png or jpg file beside the list");
    const file = path.join(dir, g.image); if (!fs.existsSync(file) || fs.realpathSync(file) !== file) bad(`no picture ${g.image}`);
    const pick = ({ en, vi }) => ({ en, ...(vi && { vi }) });
    return { file, game: { name: g.name, text: pick(g.text), image: `games/${g.image}`, links: g.links.map((l) => ({ label: pick(l.label), url: l.url })) } };
  });
}

async function copyMedia(server, urls) {
  for (const u of urls) {
    const to = path.join(OUT, decodeURIComponent(u));
    if (!to.startsWith(path.join(OUT, "files") + path.sep)) throw new Error(`bad file URL ${u}`);
    const r = await fetch(server.url + u);
    if (!r.ok) throw new Error(`GET ${u}: ${r.status}`);
    // A live page loads files the snapshot does not name; copy them here when an example first has one.
    if (/html/.test(r.headers.get("content-type") ?? "")) throw new Error(`${u}: HTML pages are not supported in the demo`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()));
  }
}

/** Details of this machine that must not be published. A user or host name counts only where it is not an ordinary word: the user in a path, the host whole. */
function assertClean(tmp) {
  const word = (x) => new RegExp(`(?<![\\w-])${x.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`, "i");
  const host = os.hostname().replace(/\.(?:local|lan|home)$/, "");
  const user = os.userInfo().username;
  const checks = [...[ROOT, os.homedir(), tmp].filter((x) => x.length > 3).map((x) => new RegExp(x.replace(/[^\w-]/g, "\\$&"), "i")),
    ...(user.length > 2 ? [new RegExp(`[\\\\/]${user.replace(/[^\w-]/g, "\\$&")}[\\\\/]`, "i")] : []), ...(/[-.\d]/.test(host) ? [word(host)] : []), /\/(?:Users|home)\/[A-Za-z0-9._-]+\//];
  const hits = [];
  for (const f of fs.readdirSync(OUT, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const file = path.join(f.parentPath, f.name); const text = fs.readFileSync(file, "latin1");
    for (const re of checks) { const m = re.exec(text); if (m) hits.push(`${path.relative(OUT, file)}: ${m[0]}`); }
  }
  if (hits.length) throw new Error(`the demo would publish details of this machine:\n${hits.join("\n")}`);
}

function repoUrl() {
  if (process.env.GITHUB_REPOSITORY) return `https://github.com/${process.env.GITHUB_REPOSITORY}`;
  let u = "";
  try { u = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { /* no git */ }
  const m = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(u);
  if (!m) throw new Error("cannot tell where the repo is: pass --repo https://github.com/<owner>/<name>");
  return `https://github.com/${m[1]}`;
}

async function main() {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const repo = arg("--repo") ?? repoUrl(); const base = arg("--base") ?? "./"; const by = arg("--by") ?? ""; const games = arg("--games") ? readGames(arg("--games")) : [];
  if (!/^https:\/\/[\w./-]+$/.test(repo) || !/^[\w./-]+$/.test(base)) throw new Error("--repo must be an https URL and --base a path");
  if (by && !/^https:\/\/[\w./?=&-]+$/.test(by)) throw new Error("--by must be an https URL");
  const code = await new Promise((done) => pnpm(["-C", "apps/web", "exec", "vite", "build", "--mode", "demo", "--outDir", "dist-demo", "--emptyOutDir", "--base", base], { cwd: ROOT, stdio: "inherit" }).on("error", () => done(1)).on("exit", done));
  if (code) throw new Error("the web build failed");
  const server = await startServer();
  try {
    const snap = await takeSnapshot(server, repo, by); const urls = fileUrls(snap);
    await copyMedia(server, urls);
    fs.writeFileSync(path.join(OUT, "snapshot.json"), JSON.stringify({ ...snap, ...(games.length && { games: games.map((g) => g.game) }) })); // not in the hash: a new list keeps what a visitor changed
    if (games.length) fs.mkdirSync(path.join(OUT, "games"));
    for (const { file, game } of games) fs.copyFileSync(file, path.join(OUT, game.image));
    fs.writeFileSync(path.join(OUT, ".gitignore"), "*\n");
    assertClean(server.tmp);
    console.log(`demo of ${snap.projects.map((p) => p.info.id).join(", ")}: ${urls.size} files in apps/web/dist-demo`);
  } finally { await server.stop(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
