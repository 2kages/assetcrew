import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { STUDIO_ROOT } from "../src/util.ts";

const WIN = process.platform === "win32";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-scripts-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const home = path.join(tmp, "home"); fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
const env = { ...process.env, HOME: home, USERPROFILE: home, ASSETCREW_DATA: path.join(tmp, "data"), BIN_DIR: path.join(tmp, "bin dir"), PORT: "1" };
const link = (what: string) => execFileSync(process.execPath, [path.join(STUDIO_ROOT, "scripts/link.mjs"), what], { env, encoding: "utf8" });

describe("scripts/link.mjs", () => {
  it("cli: `assetcrew` runs from the linked folder, and linking twice works", () => {
    link("cli"); link("cli");
    const exe = path.join(env.BIN_DIR, WIN ? "assetcrew.cmd" : "assetcrew");
    const out = WIN ? execFileSync(`"${exe}" --help`, { env, encoding: "utf8", shell: true, cwd: tmp }) : execFileSync(exe, ["--help"], { env, encoding: "utf8", cwd: tmp });
    expect(out).toContain("Usage: assetcrew");
  }, 30_000);

  it("skill: links the studio skill and plugin skills, only for agents in use, and keeps a real folder", () => {
    const skills = path.join(home, ".claude/skills");
    fs.mkdirSync(path.join(skills, "sprite-sheet"), { recursive: true });
    // links under the skill's old name: into this repo and broken ones go, someone else's stays
    fs.symlinkSync(path.join(STUDIO_ROOT, "skills/assetcrew"), path.join(skills, "asset-studio"), "junction");
    expect(link("skill")).toContain("the skill is now called assetcrew"); expect(fs.lstatSync(path.join(skills, "asset-studio"), { throwIfNoEntry: false })).toBeUndefined();
    fs.symlinkSync(path.join(tmp, "nothing here"), path.join(skills, "asset-studio"), "junction");
    link("skill"); expect(fs.lstatSync(path.join(skills, "asset-studio"), { throwIfNoEntry: false })).toBeUndefined();
    const other = path.join(tmp, "someone-elses"); fs.mkdirSync(other); fs.symlinkSync(other, path.join(skills, "asset-studio"), "junction");
    const out = link("skill"); expect(fs.realpathSync(path.join(skills, "asset-studio"))).toBe(fs.realpathSync(other));
    expect(fs.realpathSync(path.join(skills, "assetcrew"))).toBe(fs.realpathSync(path.join(STUDIO_ROOT, "skills/assetcrew")));
    expect(fs.existsSync(path.join(skills, "concept-art/SKILL.md"))).toBe(true);
    expect(out).toContain("a real folder is there");
    expect(fs.lstatSync(path.join(skills, "sprite-sheet")).isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(home, ".agents"))).toBe(false);
    expect(out).toContain("skip ~/.agents");
  }, 60_000);

  it("skill: with no agent folder in the home it says so and fails", () => {
    const bare = path.join(tmp, "bare"); fs.mkdirSync(bare);
    const r = spawnSync(process.execPath, [path.join(STUDIO_ROOT, "scripts/link.mjs"), "skill"], { env: { ...env, HOME: bare, USERPROFILE: bare }, encoding: "utf8" });
    expect(r.status).toBe(1); expect(r.stderr).toMatch(/nothing was linked/); expect(r.stdout).toMatch(/skip ~\/\.claude/);
    expect(fs.readdirSync(bare).filter((f) => /claude|agents/.test(f))).toEqual([]);
  }, 60_000);
});

describe("server start", () => {
  it("a busy port ends in one line that names the port and PORT=, without a stack trace", async () => {
    const busy = net.createServer(); await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
    const port = (busy.address() as net.AddressInfo).port;
    const p = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: path.join(STUDIO_ROOT, "apps/server"), env: { ...env, HOST: "127.0.0.1", PORT: String(port) } });
    let err = ""; p.stderr.on("data", (d) => { err += d; });
    const code = await new Promise((r) => p.on("close", r));
    busy.close();
    expect(code).toBe(1);
    const lines = err.split("\n").filter((l) => /already in use|EADDRINUSE|^\s+at /.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`Port ${port} `); expect(lines[0]).toContain("PORT=");
  }, 30_000);
});
