import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testStudio, type TestStudio } from "../../../packages/plugin-sdk/src/testing.ts";
import { satisfies } from "../src/plugins/host.ts";
import { match } from "../src/plugins/routes.ts";

/** Temp plugin folders: each is written outside the repo and imports the SDK by package name, like an external plugin. */
const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-plugins-"));
function plugin(id: string, manifest: Record<string, unknown>, server?: string, files: Record<string, string> = {}) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "assetcrew-plugin.json"), JSON.stringify({ id, name: { en: id }, version: "0.1.0", ...(server ? { server: "index.server.ts" } : {}), ...manifest }));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
  if (server) fs.writeFileSync(path.join(dir, "index.server.ts"), server);
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  return dir;
}

plugin("good-tools", {
  settings: [
    { id: "API_KEY", label: { en: "API key" }, secret: true, env: "GOOD_TOOLS_TEST_KEY" },
    { id: "MODE", label: { en: "Mode" }, default: "fast" },
  ],
  skills: ["skills/good-skill"],
}, `
import { definePlugin, sharp, type ToolDef } from "@assetcrew/plugin-sdk";
const half: ToolDef = {
  id: "half", names: { en: "Half size", vi: "Nửa" }, accepts: ["image"], canSave: true,
  params: [{ id: "scale", label: { en: "Scale" }, type: "number", default: 0.5, min: 0.1, max: 1 }, { id: "fmt", label: { en: "Format" }, type: "select", default: "png", options: [{ value: "png", label: "PNG" }, { value: "webp", label: "WebP" }] }],
  async run(input, out) {
    const img = sharp(input.files[0]); const m = await img.metadata();
    const name = "half." + input.params.fmt;
    await img.resize({ width: Math.max(1, Math.round((m.width ?? 2) * Number(input.params.scale))) }).toFormat(input.params.fmt as any).toFile(out.path(name));
    return { outputs: [{ file: name, label: "half" }], note: "mode " + ctx_mode() };
  },
};
let ctx_mode = () => "";
export default definePlugin((ctx) => {
  ctx_mode = () => ctx.settings.get("MODE") ?? "";
  ctx.addTool(half);
  ctx.addTool({ id: "escape", names: { en: "Escape" }, accepts: ["image"], async run() { return { outputs: [{ file: "../../outside.txt" }] }; } });
  ctx.addTool({ id: "boom", names: { en: "Boom" }, accepts: ["image", "frames", "audio"], async run() { throw new Error("kaboom"); } });
  ctx.addTool({ id: "never", names: { en: "Never" }, accepts: ["image"], available: () => "needs a binary that is not installed", async run() { return { outputs: [] }; } });
  ctx.addTool({ id: "frames", names: { en: "Count frames" }, accepts: ["frames", "audio"], async run(input, out) {
    const { writeFileSync } = await import("node:fs"); writeFileSync(out.path("n.txt"), String(input.files.length));
    return { outputs: [{ file: "n.txt", download: true }], note: String(input.files.length) };
  } });
  // frames in, one image out (a contact sheet): saving keeps the single-image behaviour
  ctx.addTool({ id: "sheet", names: { en: "Sheet" }, accepts: ["frames"], canSave: true, async run(input, out) {
    await sharp(input.files[0]).png().toFile(out.path("sheet.png")); return { outputs: [{ file: "sheet.png" }] };
  } });
  ctx.addRoute("GET", "/hello/:name", (c) => c.json({ hi: c.req.param("name"), key: ctx.settings.get("API_KEY") ? "set" : "unset" }));
  ctx.log("started");
  return () => ctx.log("cleanup ran");
});
`, { "skills/good-skill/SKILL.md": "---\nname: good-skill\ndescription: A skill shipped by a plugin.\n---\nbody\n" });

plugin("broken-import", {}, `import "./missing.ts";\nexport default () => {};`);
plugin("broken-throws", {}, `export default () => { throw new Error("contribute failed on purpose"); };`);
plugin("not-a-function", {}, `export default 42;`);
fs.mkdirSync(path.join(root, "bad-manifest")); fs.writeFileSync(path.join(root, "bad-manifest/assetcrew-plugin.json"), "{ not json");
plugin("too-new", { studio: ">=99.0.0" }, `export default () => {};`);
plugin("native-thief", {}, `export default (ctx) => { ctx.addAdapter("native", () => ({})); };`);

// an adapter plugin: a whole project (entities, concept rounds) from a tiny in-house format
plugin("toy-adapter", {}, `
import type { PluginServerContext, StorageAdapter, ProjectConfig } from "@assetcrew/plugin-sdk";
import { readJson } from "@assetcrew/plugin-sdk";
import path from "node:path";
function toy(cfg: ProjectConfig): StorageAdapter {
  const db = () => readJson<{ heroes: string[] }>(path.join(cfg.root, "toy.json")) ?? { heroes: [] };
  const sum = (id: string) => ({ id, kind: "hero", names: { en: id }, stages: { concept: "pending" as const }, slotStates: {}, path: "toy.json" });
  return {
    entities: () => db().heroes.map(sum),
    detail: (id) => db().heroes.includes(id) ? { ...sum(id), fields: {}, concept: { state: "pending", rounds: [{ id: "r1", round: 1, path: "img", options: [{ key: "A", url: "/files/toy/img/" + id + ".png", path: "img/" + id + ".png" }] }] }, slots: [], children: [], family: [] } : undefined,
    audio: () => [], maps: () => [], ui: () => ({ tokens: [], components: [] }), watchFiles: () => ["toy.json"],
  };
}
export default (ctx: PluginServerContext) => { ctx.addAdapter("toy", toy); };
`);

const toyRoot = path.join(root, "toy-game");
fs.mkdirSync(path.join(toyRoot, "img"), { recursive: true });
fs.writeFileSync(path.join(toyRoot, "toy.json"), JSON.stringify({ heroes: ["ada", "bo"] }));
const toyProject = () => ({
  id: "toy", names: { en: "Toy" }, adapter: "toy", root: toyRoot, readOnly: true, adapterConfig: {}, dataDir: "",
  kinds: [{ id: "hero", names: { en: "Hero" }, representation: "image" as const, stages: ["concept"], cardFields: [], animSlots: [] }],
});

let t: TestStudio;
beforeAll(async () => {
  const sharp = (await import("sharp")).default;
  for (const id of ["ada", "bo"]) await sharp({ create: { width: 8, height: 6, channels: 4, background: "#c33" } }).png().toFile(path.join(toyRoot, "img", `${id}.png`));
  t = await testStudio({ plugins: [root], projects: [toyProject()], env: { GOOD_TOOLS_TEST_KEY: "env-secret-12345678" } });
});
afterAll(() => { t?.cleanup(); fs.rmSync(root, { recursive: true, force: true }); });
const list = async () => (await t.call("GET", "/api/plugins")).json as any[];
const one = async (id: string) => (await list()).find((p) => p.id === id);

describe("loader", () => {
  it("a broken plugin ends in status error with a message; the others and the studio keep running", async () => {
    const l = await list();
    expect((await one("good-tools")).status).toBe("running");
    for (const [id, msg] of [["broken-import", /missing/], ["broken-throws", /on purpose/], ["not-a-function", /default-export a function/], ["too-new", /needs studio >=99/], ["native-thief", /built into the studio/]] as const) {
      const p = l.find((x) => x.id === id);
      expect(p?.status, id).toBe("error"); expect(p.error, id).toMatch(msg);
    }
    expect(l.find((x) => x.id === "bad-manifest")).toMatchObject({ status: "error" });
    expect((await t.call("GET", "/api/projects")).status).toBe(200);
    const logs = (await t.call("GET", "/api/plugin-host/broken-throws/logs")).json;
    expect(logs.some((x: any) => x.level === "error" && /on purpose/.test(x.msg))).toBe(true);
  });

  it("the SDK resolves by package name from a folder outside the repo (linked into the plugin folder)", () => {
    const link = path.join(root, "good-tools/node_modules/@assetcrew/plugin-sdk");
    expect(fs.realpathSync(link)).toBe(fs.realpathSync(path.join(import.meta.dirname, "../../../packages/plugin-sdk")));
  });

  it("under real Node + tsx (the CLI), an external plugin imports the SDK by name and runs", () => {
    const cli = path.join(import.meta.dirname, "../../../packages/cli/bin/assetcrew");
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-cli-"));
    let out = "";
    try { out = execFileSync(process.execPath, [cli, "plugin", "ls", "--json"], { env: { ...process.env, ASSETCREW_PLUGIN_DIRS: root, ASSETCREW_DATA: data, PORT: "1" }, encoding: "utf8" }); }
    catch (e: any) { out = e.stdout; } // exit 3: some plugins here are broken on purpose
    finally { fs.rmSync(data, { recursive: true, force: true }); }
    const list = JSON.parse(out);
    expect(list.find((p: any) => p.id === "good-tools")).toMatchObject({ status: "running", tools: ["half", "escape", "boom", "never", "frames", "sheet"] });
    expect(list.find((p: any) => p.id === "toy-adapter")).toMatchObject({ status: "running", adapters: ["toy"] });
  }, 30000);

  it("disable stops it (cleanup runs, tools leave); enable and reload start it again", async () => {
    const off = await t.call("POST", "/api/plugin-host/good-tools/enabled", { enabled: false });
    expect(off.json).toMatchObject({ status: "disabled", enabled: false, tools: [] });
    expect((await t.call("GET", "/api/tools")).json.some((x: any) => x.plugin === "good-tools")).toBe(false);
    expect((await t.call("GET", "/api/plugin-host/good-tools/logs")).json.some((x: any) => x.msg === "cleanup ran")).toBe(true);
    expect(JSON.parse(fs.readFileSync(t.host.configFile, "utf8")).disabled).toContain("good-tools");
    expect((await t.call("POST", "/api/plugin-host/good-tools/enabled", { enabled: true })).json).toMatchObject({ status: "running", enabled: true });
    const r = await t.call("POST", "/api/plugin-host/good-tools/reload");
    expect(r.json.status).toBe("running"); expect(r.json.tools).toContain("half");
    expect((await t.call("POST", "/api/plugin-host/nope/reload")).status).toBe(404);
  });

  it("plugin routes are mounted under /api/plugins/<id>/", async () => {
    expect((await t.call("GET", "/api/plugins/good-tools/hello/ada%20b")).json).toEqual({ hi: "ada b", key: "set" });
    expect((await t.call("GET", "/api/plugins/good-tools/nope")).status).toBe(404);
    expect((await t.call("GET", "/api/plugins/broken-throws/hello/x")).status).toBe(404);
    expect(match("/a/:x/*", "/a/1/b/c")).toEqual({ x: "1", "*": "b/c" });
  });

  it("skills of enabled plugins are listed with scope plugin", async () => {
    const skills = (await t.call("GET", "/api/p/lanternwood/skills")).json;
    expect(skills.find((s: any) => s.id === "good-skill")).toMatchObject({ scope: "plugin", plugin: "good-tools" });
  });

  it("semver ranges", () => {
    expect(satisfies("0.1.0", ">=0.1.0")).toBe(true); expect(satisfies("0.1.0", "^0.2.0")).toBe(false);
    expect(satisfies("1.4.2", "^1.2.0")).toBe(true); expect(satisfies("2.0.0", ">=1 <2")).toBe(false); expect(satisfies("0.1.5", "~0.1.0")).toBe(true);
  });
});

describe("settings", () => {
  it("secrets are masked; env values show their source; saved values win and can be cleared", async () => {
    let s = (await t.call("GET", "/api/plugin-host/good-tools/settings")).json;
    expect(s.find((x: any) => x.id === "API_KEY")).toMatchObject({ source: "env", masked: "••••5678" });
    expect(s.find((x: any) => x.id === "API_KEY").value).toBeUndefined();
    expect(s.find((x: any) => x.id === "MODE")).toMatchObject({ source: "default", value: "fast" });
    s = (await t.call("PUT", "/api/plugin-host/good-tools/settings", { values: { API_KEY: "saved-secret-abcd", MODE: "slow" } })).json;
    expect(s.find((x: any) => x.id === "API_KEY")).toMatchObject({ source: "saved", masked: "••••abcd" });
    expect(JSON.stringify((await t.call("GET", "/api/plugins")).json)).not.toContain("saved-secret");
    expect(JSON.stringify((await t.call("GET", "/api/plugin-host/good-tools/logs")).json)).not.toContain("saved-secret");
    if (process.platform !== "win32") expect((fs.statSync(t.host.settingsFile).mode & 0o777).toString(8)).toBe("600");
    const run = await t.call("POST", "/api/p/toy/tools/good-tools/half/run", { target: { entity: "ada", round: 1, key: "A" } });
    expect(run.json.note).toBe("mode slow");
    s = (await t.call("PUT", "/api/plugin-host/good-tools/settings", { values: { API_KEY: null } })).json;
    expect(s.find((x: any) => x.id === "API_KEY").source).toBe("env");
    expect((await t.call("PUT", "/api/plugin-host/good-tools/settings", { values: { NOPE: "x" } })).status).toBe(400);
  });
});

describe("adapter from a plugin", () => {
  it("a project with adapter: toy opens through the plugin", async () => {
    const p = (await t.call("GET", "/api/projects")).json.find((x: any) => x.id === "toy");
    expect(p.unavailable).toBeUndefined(); expect(p.counts.hero).toBe(2);
    expect((await t.call("GET", "/api/p/toy/entities")).json.map((e: any) => e.id)).toEqual(["ada", "bo"]);
  });
  it("disabling the plugin makes the project unavailable (listed with a reason); enabling restores it", async () => {
    await t.call("POST", "/api/plugin-host/toy-adapter/enabled", { enabled: false });
    const p = (await t.call("GET", "/api/projects")).json.find((x: any) => x.id === "toy");
    expect(p.unavailable).toMatch(/adapter "toy"/);
    expect((await t.call("GET", "/api/p/toy/entities")).status).toBe(404);
    await t.call("POST", "/api/plugin-host/toy-adapter/enabled", { enabled: true });
    expect((await t.call("GET", "/api/p/toy/entities")).json).toHaveLength(2);
  });
});

describe("tools", () => {
  it("lists tools with params, availability and reason", async () => {
    const tools = (await t.call("GET", "/api/p/lanternwood/tools")).json;
    expect(tools.find((x: any) => x.id === "half")).toMatchObject({ plugin: "good-tools", accepts: ["image"], available: true, canSave: true });
    expect(tools.find((x: any) => x.id === "never")).toMatchObject({ available: false, reason: /not installed/ });
  });

  it("runs on a concept option: outputs are served from the studio data dir; saveAs adds a new concept version", async () => {
    const r = await t.call("POST", "/api/p/lanternwood/tools/good-tools/half/run", { target: { entity: "bramble", roundId: "r1", key: "A" }, params: { scale: 5, fmt: "webp" }, saveAs: "edit-version" });
    expect(r.status, r.text).toBe(200);
    expect(r.json).toMatchObject({ plugin: "good-tools", tool: "half", media: "image", inputs: ["asset-studio/entities/bramble/concept/r1/A.webp"] });
    const o = r.json.outputs[0];
    expect(o).toMatchObject({ file: "half.webp", media: "image", label: "half" });
    expect(o.url).toMatch(new RegExp(`^/files/lanternwood/~overlay/plugins/good-tools/${r.json.runId}/half.webp$`));
    const f = await t.call("GET", o.url); expect(f.status).toBe(200); expect(f.headers.get("content-type")).toBe("image/webp");
    expect(r.json.saved).toMatchObject({ entity: "bramble", target: "concept" });
    const d = (await t.call("GET", "/api/p/lanternwood/entities/bramble")).json;
    const last = d.concept.rounds.at(-1);
    expect(last.model).toBe("edit"); expect(last.options[0].key).toBe(r.json.saved.key);
    const png = await t.call("GET", last.options[0].url); expect(png.headers.get("content-type")).toBe("image/png");
    const ev = (await t.call("GET", "/api/p/lanternwood/history?entity=bramble")).json;
    expect(ev.some((e: any) => e.action === "tool.run" && e.detail.tool === "half")).toBe(true);
  });

  it("runs on slot-version frames, an audio take ('<version>:<take>') and a file path", async () => {
    const f = await t.call("POST", "/api/p/lanternwood/tools/good-tools/frames/run", { target: { entity: "bramble", slot: "attack", version: "v02" } });
    expect(f.json).toMatchObject({ media: "frames", note: "36" });
    expect(f.json.outputs[0]).toMatchObject({ download: true, media: "other" });
    const a = await t.call("POST", "/api/p/lanternwood/tools/good-tools/frames/run", { target: { audio: "arrow-shot", take: "v02:B" } });
    expect(a.json).toMatchObject({ media: "audio", inputs: ["asset-studio/audio/sound/arrow-shot/v02/B.ogg"] });
    const p = await t.call("POST", "/api/p/lanternwood/tools/good-tools/half/run", { target: { path: "asset-studio/entities/bramble/concept/r1/B.webp" } });
    expect(p.status).toBe(200);
  });

  it("a frames target with one image output saves a one-image slot version", async () => {
    const r = (await t.call("POST", "/api/p/lanternwood/tools/good-tools/sheet/run", { target: { entity: "bramble", slot: "attack", version: "v02" }, saveAs: "edit-version" })).json;
    expect(r.saved).toMatchObject({ entity: "bramble", target: "slot:attack" }); expect(r.saved.frames).toBeUndefined();
    const v = (await t.call("GET", "/api/p/lanternwood/entities/bramble")).json.slots.find((s: any) => s.id === "attack").versions.find((x: any) => x.id === r.saved.key);
    expect(v.media).toMatchObject({ type: "image" }); expect(v.media.urls).toHaveLength(1);
  });

  it("refuses bad targets, wrong media, bad params, unavailable tools, escaping outputs; a throwing tool is a 422 with its message", async () => {
    const run = (tool: string, b: any) => t.call("POST", `/api/p/lanternwood/tools/good-tools/${tool}/run`, b);
    expect((await run("half", { target: { path: "../../../etc/passwd" } })).status).toBe(400);
    expect((await run("half", { target: { entity: "bramble", slot: "attack", version: "v02" } })).json.error).toMatch(/runs on image, this is frames/);
    expect((await run("half", { target: { entity: "bramble" }, params: { fmt: "gif" } })).json.error).toMatch(/fmt must be one of/);
    expect((await run("half", { target: { audio: "arrow-shot" }, saveAs: "edit-version" })).status).toBe(400);
    expect((await run("never", { target: { entity: "bramble" } })).status).toBe(409);
    expect((await run("escape", { target: { entity: "bramble" } })).json.error).toMatch(/outside its run folder/);
    const boom = await run("boom", { target: { entity: "bramble" } });
    expect(boom.status).toBe(422); expect(boom.json.error).toBe("Boom: kaboom");
    expect((await t.call("GET", "/api/plugin-host/good-tools/logs")).json.some((x: any) => /kaboom/.test(x.msg))).toBe(true);
    expect((await run("nope", { target: { entity: "bramble" } })).status).toBe(404);
    expect((await t.call("POST", "/api/p/lanternwood/tools/broken-throws/x/run", { target: {} })).json.error).toMatch(/is error/);
  });
});

describe("security", () => {
  it("remote (key cookie) clients cannot change plugins: every plugin-host write is 403", async () => {
    const keyFile = path.join(t.tmp, "key"); fs.writeFileSync(keyFile, "s3cret-key");
    const prev = process.env.ASSETCREW_KEY_FILE; process.env.ASSETCREW_KEY_FILE = keyFile;
    try {
      const remote = { host: "studio.example.com", "x-forwarded-for": "203.0.113.9", cookie: "assetcrew_key=s3cret-key", "content-type": "application/json" };
      const req = (method: string, url: string, body?: unknown) => t.app.request(`http://studio.example.com${url}`, { method, headers: remote, body: body === undefined ? undefined : JSON.stringify(body) });
      expect((await req("GET", "/api/plugins")).status).toBe(200);
      for (const [m, u, b] of [
        ["POST", "/api/plugin-host/good-tools/enabled", { enabled: false }], ["POST", "/api/plugin-host/good-tools/reload", {}],
        ["PUT", "/api/plugin-host/good-tools/settings", { values: { API_KEY: "evil" } }],
        ["POST", "/api/plugin-host/dirs", { dir: root }], ["DELETE", "/api/plugin-host/dirs", { dir: root }],
      ] as const) expect((await req(m, u, b)).status, `${m} ${u}`).toBe(403);
      expect((await one("good-tools")).status).toBe("running");
    } finally { if (prev === undefined) delete process.env.ASSETCREW_KEY_FILE; else process.env.ASSETCREW_KEY_FILE = prev; }
  });

  it("the test harness sends the plugin token, and runs a plugin kept inside the game under test", async () => {
    const game = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-game-")); const dir = path.join(game, "tools/own"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "assetcrew-plugin.json"), JSON.stringify({ id: "own", name: { en: "Own" }, version: "1.0.0" }));
    const s = await testStudio({ plugins: [dir], projects: [{ ...toyProject(), id: "own-game", adapter: "native", root: game }] });
    try {
      expect((await s.call("POST", "/api/plugin-host/own/reload")).json).toMatchObject({ id: "own", status: "running" });
      expect((await s.app.request("http://localhost/api/plugin-host/own/reload", { method: "POST", headers: { host: "localhost" } })).status).toBe(403);
    } finally { s.cleanup(); fs.rmSync(game, { recursive: true, force: true }); }
  });

  it("adding a folder needs an absolute path that holds a plugin", async () => {
    expect((await t.call("POST", "/api/plugin-host/dirs", { dir: "relative/x" })).status).toBe(400);
    expect((await t.call("POST", "/api/plugin-host/dirs", { dir: os.tmpdir() + "/definitely-not-here-123" })).status).toBe(400);
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-empty-"));
    expect((await t.call("POST", "/api/plugin-host/dirs", { dir: empty })).json.error).toMatch(/no assetcrew-plugin.json/);
    fs.rmSync(empty, { recursive: true });
  });

  it("adding and removing a folder starts and drops its plugins", async () => {
    const extra = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-extra-"));
    fs.mkdirSync(path.join(extra, "late")); fs.writeFileSync(path.join(extra, "late/assetcrew-plugin.json"), JSON.stringify({ id: "late", name: { en: "Late" }, version: "1.0.0" }));
    const r = await t.call("POST", "/api/plugin-host/dirs", { dir: extra });
    expect(r.json.added.map((p: any) => p.id)).toEqual(["late"]); expect(r.json.dirs.dirs).toContain(extra);
    expect((await one("late")).status).toBe("running");
    await t.call("DELETE", "/api/plugin-host/dirs", { dir: extra });
    expect(await one("late")).toBeUndefined();
    fs.rmSync(extra, { recursive: true });
  });
});
