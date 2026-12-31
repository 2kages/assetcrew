import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LICENSES, licensesText } from "../../web/licenses.ts";
import { STUDIO_ROOT } from "../src/util.ts";

/** The npm package behind `npx assetcrew` (scripts/build-package.mjs), built and run from a temp folder with an empty home. */
const git = spawnSync("git", ["rev-parse", "--git-dir"], { cwd: STUDIO_ROOT }).status === 0; // the build lists files with git
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-package-")));
const pkg = path.join(tmp, "package"), home = path.join(tmp, "home"), web = path.join(tmp, "web"), work = path.join(tmp, "work");
const bin = path.join(pkg, "packages/cli/bin/assetcrew");
const data = process.platform === "darwin" ? path.join(home, "Library/Application Support/AssetCrew") : process.platform === "win32" ? path.join(home, "local", "AssetCrew") : path.join(home, ".local/share/assetcrew");
const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, "local") };
for (const k of ["ASSETCREW_DATA", "ASSETCREW_EXAMPLES", "ASSETCREW_REGISTRY", "ASSETCREW_PLUGIN_DIRS", "XDG_DATA_HOME", "PORT", "HOST", "NODE_ENV"]) delete env[k];
const cli = (args: string[], more: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, [bin, ...args], { cwd: work, env: { ...env, ...more }, encoding: "utf8" });
const walk = (dir: string) => fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => f.split(path.sep).join("/"));
const freePort = () => new Promise<number>((done) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as net.AddressInfo; s.close(() => done(port)); }); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe.skipIf(!git)("npm package", () => {
  let before: string[];
  beforeAll(() => {
    for (const d of [home, web, work]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(web, "index.html"), "<title>web app</title>");
    fs.writeFileSync(path.join(web, LICENSES), licensesText([{ name: "some-lib 1.0.0", license: "MIT", text: "MIT License" }]));
    execFileSync(process.execPath, [path.join(STUDIO_ROOT, "scripts/build-package.mjs"), "--out", pkg, "--web", web], { stdio: "pipe" });
    fs.symlinkSync(path.join(STUDIO_ROOT, "apps/server/node_modules"), path.join(tmp, "node_modules"), "junction"); // what npm would install
    before = walk(pkg);
  }, 120_000);

  it("holds compiled code only, and depends on what the server depends on", () => {
    expect(before.filter((f) => /(?<!\.d)\.tsx?$|node_modules|(^|\/)tests?\/|__pycache__/.test(f))).toEqual([]);
    expect(before.filter((f) => fs.lstatSync(path.join(pkg, f)).isSymbolicLink())).toEqual([]);
    for (const f of ["LICENSE", `apps/web/dist/${LICENSES}`, "README.md", "docs/sync.md", "skills/assetcrew/SKILL.md", "examples/lanternwood/project.yaml", "plugins/spritesheet/skills/sprite-sheet/scripts/export-approved.mjs"]) expect(before).toContain(f);
    const j = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8"));
    expect(j.private).toBeUndefined();
    expect(j.dependencies).toEqual(JSON.parse(fs.readFileSync(path.join(STUDIO_ROOT, "apps/server/package.json"), "utf8")).dependencies);
  });

  it("is not built from a web app without its license texts", () => {
    const bare = path.join(tmp, "bare"); fs.mkdirSync(bare); fs.writeFileSync(path.join(bare, "index.html"), "x");
    const build = () => spawnSync(process.execPath, [path.join(STUDIO_ROOT, "scripts/build-package.mjs"), "--out", path.join(tmp, "refused"), "--web", bare], { encoding: "utf8" });
    let r = build(); expect(r.status).toBe(1); expect(r.stderr).toContain(`no ${LICENSES}`);
    fs.writeFileSync(path.join(bare, LICENSES), licensesText([{ name: "fine 1.0.0", license: "MIT", text: "MIT License" }, { name: "bad-lib 2.0.0", license: "MIT" }]));
    r = build(); expect(r.status).toBe(1); expect(r.stderr).toContain("no license text for bad-lib 2.0.0 (");
  });

  it("the command runs the CLI and keeps its data in the user's folder", () => {
    const r = cli(["redo", "--project", "lanternwood"]);
    expect(r.stderr).toBe(""); expect(r.stdout).toMatch(/sent back/);
    expect(fs.existsSync(path.join(data, "examples/lanternwood/project.yaml"))).toBe(true);
    expect(cli(["--port", "x"]).stderr).toContain("port must be a number");
    expect(cli(["start", "--what"]).stderr).toContain("unknown option --what");
  }, 60_000);

  it("a skill's script works from the skill folder", () => {
    const script = path.join(pkg, "plugins/spritesheet/skills/sprite-sheet/scripts/export-approved.mjs");
    const r = spawnSync(process.execPath, [script, "--project", "lanternwood", "--engine", "phaser", "--out", path.join(tmp, "out"), "--dry-run"], { cwd: work, env, encoding: "utf8" });
    expect(r.stderr).toBe(""); expect(r.stdout).toMatch(/^lanternwood: \d+ approved animations/);
  }, 60_000);

  it("starts the studio, loads a TypeScript plugin, keeps state over a restart and leaves its own folder alone", async () => {
    const plugin = path.join(work, "my-plugin"); fs.mkdirSync(plugin);
    fs.writeFileSync(path.join(plugin, "assetcrew-plugin.json"), JSON.stringify({ id: "my-ts", name: "T", version: "0.0.1", server: "index.server.ts" }));
    fs.writeFileSync(path.join(plugin, "word.ts"), "export enum Word { One, Two }\n"); // an enum and an import without extension: more than Node's type stripping takes
    fs.writeFileSync(path.join(plugin, "index.server.ts"), 'import { definePlugin, sharp } from "@assetcrew/plugin-sdk";\nimport { Word } from "./word";\nexport default definePlugin((ctx) => { ctx.addRoute("GET", "/w", (c) => c.json([Word[1], typeof sharp])); });\n');
    const port = await freePort(); const url = `http://127.0.0.1:${port}`;
    const get = async (p: string) => (await fetch(url + p)).text();
    const start = async () => {
      const p = spawn(process.execPath, [bin, "--port", String(port)], { cwd: work, env: { ...env, ASSETCREW_PLUGIN_DIRS: "my-plugin" } });
      let log = ""; const add = (d: Buffer) => { log += d; }; p.stdout.on("data", add); p.stderr.on("data", add);
      for (let i = 0; i < 300 && !log.includes("Stop with Ctrl-C") && p.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
      expect(log).toContain(`Your data: ${data}`);
      return () => new Promise((r) => { p.once("close", r); p.kill(); });
    };
    let stop = await start();
    try {
      expect(await get("/")).toContain("web app");
      expect(await get("/api/plugins/my-ts/w")).toBe('["Two","function"]');
      expect((JSON.parse(await get("/api/plugins")) as { status: string }[]).every((p) => p.status === "running")).toBe(true);
      const tool = cli(["tool", "run", "image-tools/trim", "--project", "lanternwood", "--entity", "bramble", "--port", String(port)]);
      expect(tool.stdout).toContain(path.join(data, "lanternwood"));
      const again = cli(["--port", String(port)]);
      expect(again.stdout).toContain("already running"); expect(again.status).toBe(0);
      const r = await fetch(`${url}/api/p/lanternwood/entities/bramble/status`, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify({ target: "slot:idle", state: "redo", note: "slower breath" }) });
      expect(r.status).toBe(200);
      await stop(); stop = await start();
      expect(await get("/api/p/lanternwood/entities/bramble")).toContain("slower breath");
    } finally { await stop(); }
    expect(walk(pkg)).toEqual(before);
  }, 120_000);

  it("a port held by another program: one line that says which command to run", async () => {
    const busy = net.createServer((s) => s.destroy()); await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
    const { port } = busy.address() as net.AddressInfo;
    const p = spawn(process.execPath, [bin, "--port", String(port)], { cwd: work, env }); let err = ""; p.stderr.on("data", (d) => { err += d; });
    const code = await new Promise((r) => p.on("close", r)); busy.close();
    expect(code, err).toBe(1); expect(err).toContain(`npx assetcrew --port ${port + 1}`); expect(err).not.toMatch(/^\s+at /m);
  }, 30_000);
});
