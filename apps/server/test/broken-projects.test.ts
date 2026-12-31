import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { loadProjects } from "../src/config.ts";
import { STUDIO_ROOT } from "../src/util.ts";

// Registered projects that cannot open: listed with the reason, never served, and their review state is left alone.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-broken-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (rel: string, text: string) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const registry = path.join(tmp, "data/projects"), data = path.join(tmp, "data"), game = path.join(tmp, "games/moved");
const yaml = (dir: string, text: string) => put(`data/projects/${dir}/project.yaml`, text);
const files = {
  syntax: yaml("syntax", `id: syntax\nroot: ${tmp}\nnames: { en: "Broken\nkinds: []\n`),
  noroot: yaml("noroot", "id: noroot\nnames: { en: No root }\n"),
  odd: yaml("odd", "id: odd\nroot: [a, b]\n"),
  empty: yaml("empty", ""),
  copy: yaml("copy", `id: fine\nroot: ${tmp}/games/fine\n`),
  layout: yaml("layout", `id: layout\nroot: ${tmp}/games/fine\nadapterConfig: { layout: { concept: "{nope}.png" } }\n`),
  moved: yaml("moved", `id: moved\nroot: ${game}\n`),
};
yaml("fine", `id: fine\nroot: ${tmp}/games/fine\n`);
put("games/fine/asset-studio/entities/lyra/concept/r1/A.png", "x");
// approvals of an older studio (no record of their files), and an entity added in the studio: without the game it is all there is
const overlay = put("data/moved/overlay.json", JSON.stringify({ v: 1, added: { nova: { id: "nova", kind: "hero", names: { en: "Nova" }, created: "2026-01-01" } }, archived: [],
  entities: { lyra: { concept: { pick: { round: 1, key: "A" }, state: "approved" }, slots: { idle: { pick: "v01", state: "approved" }, walk: { state: "approved" } } } }, audio: { added: {}, archived: [], items: {} } }));

function studio() {
  const quiet = [vi.spyOn(console, "error").mockImplementation(() => {}), vi.spyOn(console, "warn").mockImplementation(() => {})];
  const projects = loadProjects(registry); for (const p of projects.values()) p.dataDir = path.join(data, p.id);
  const { app, ctx } = createApp(projects, undefined, { registryDir: registry, dataRoot: data, sandboxDir: path.join(tmp, "sandbox") }); quiet.forEach((q) => q.mockRestore());
  const call = async (url: string, body?: unknown) => { const r = await app.request(`http://localhost:8790${url}`, { method: body ? "POST" : "GET", headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() as any }; };
  return { ctx, call, list: async () => new Map<string, any>((await call("/api/projects")).json.map((p: any) => [p.id, p])) };
}

describe("projects that cannot open", () => {
  it("are listed with the reason, the file and the line; the others work", async () => {
    const s = studio(); const all = await s.list();
    const says = (id: string, why: string, ...parts: string[]) => { const p = all.get(id); expect(p, id).toMatchObject({ unavailableWhy: why, counts: {}, kinds: [] }); for (const x of parts) expect(p.unavailable).toContain(x); };
    says("syntax", "config", files.syntax, "not valid YAML, line "); says("noroot", "config", files.noroot, "needs `root`"); says("odd", "config", files.odd, "`root`");
    says("empty", "config", files.empty, "`id` and `root`"); says("fine-broken", "config", files.copy, "already used by"); says("layout", "error", files.layout, "nope");
    says("moved", "root", game, files.moved, "correct `root`");
    expect(all.get("noroot")).toMatchObject({ names: { en: "No root" }, root: "" });
    expect(all.get("fine").unavailable).toBeUndefined(); expect((await s.call("/api/p/fine/entities")).json).toHaveLength(1);
    for (const id of ["syntax", "moved"]) { const r = await s.call(`/api/p/${id}/overview`); expect(r.status).toBe(404); expect(r.json.error).toContain(all.get(id).unavailable); }
    expect((await s.call("/files/noroot/package.json")).status).toBe(404);
  });

  it("their ids stay taken: an import does not replace the project.yaml", async () => {
    const s = studio(); put("games/new/asset-studio/entities/a/concept/r1/A.png", "x"); const was = fs.readFileSync(files.syntax, "utf8");
    for (const id of ["syntax", "noroot", "moved", "copy"]) expect((await s.call("/api/import", { root: `${tmp}/games/new`, id })).status, id).toBe(409);
    expect(fs.readFileSync(files.syntax, "utf8")).toBe(was);
  });

  it("the folder of one that cannot open is not imported a second time", async () => {
    const root = path.dirname(path.dirname(put("games/lay/asset-studio/x.txt", "x"))); const dir = path.dirname(yaml("lay", `id: lay\nroot: ${root}\nadapterConfig: { layout: { concept: "{nope}.png" } }\n`));
    const away = path.dirname(yaml("plug", `id: plug\nroot: ${tmp}/games/plug\nadapter: not-there\n`)); put("games/plug/a.txt", "x");
    try {
      const s = studio(); const r = await s.call("/api/import", { root, id: "again", mode: "force" }); expect(r.status).toBe(409); expect(r.json.error).toMatch(/already project lay, which cannot open: .*nope/);
      expect((await s.call("/api/import/scan", { root })).json.existing).toBe("lay"); expect((await s.call("/api/import", { root: `${tmp}/games/plug`, id: "other", mode: "force" })).status).toBe(409);
      const cli = spawnSync(process.execPath, [path.join(STUDIO_ROOT, "packages/cli/bin/assetcrew"), "project", "which", "--root", `${root}/asset-studio`], { encoding: "utf8", env: { ...process.env, ASSETCREW_DATA: data, ASSETCREW_REGISTRY: registry } });
      expect(cli.status).toBe(1); expect(cli.stderr).toContain("project lay cannot open: "); expect(cli.stderr).not.toContain("Import the game");
    } finally { for (const d of [dir, away]) fs.rmSync(d, { recursive: true }); }
  }, 60_000);

  it("an empty game folder records nothing about older approvals of studio-made versions", async () => {
    const root = path.join(tmp, "games/drive"); fs.mkdirSync(root, { recursive: true }); const dir = path.dirname(yaml("drive", `id: drive\nroot: ${root}\nkinds: [{ id: hero, names: { en: Hero }, animSlots: [idle] }]\n`));
    put("data/drive/edits/nova/slot_idle/e01.png", "x"); put("data/drive/edits/nova/concept/E1.png", "x");
    const edit = (target: string, file: string, key: string, more = {}) => ({ id: `${target}#1`, target, base: "", file, time: "2026-01-01", key, ...more });
    const ov = put("data/drive/overlay.json", JSON.stringify({ v: 1, added: { nova: { id: "nova", kind: "hero", names: { en: "Nova" }, created: "2026-01-01" } }, archived: [], audio: { added: {}, archived: [], items: {} },
      entities: { nova: { edits: [edit("slot:idle", "edits/nova/slot_idle/e01.png", "e01"), edit("concept", "edits/nova/concept/E1.png", "E1", { round: 1 })], slots: { idle: { pick: "e01", state: "approved" } } } } }));
    const was = fs.readFileSync(ov, "utf8"); const idle = async (s: ReturnType<typeof studio>) => (await s.call("/api/p/drive/entities/nova")).json.slots.find((x: any) => x.id === "idle");
    try {
      for (let i = 0; i < 2; i++) { const s = studio(); for (const u of ["overview", "entities", "approved", "ui", "audio"]) expect((await s.call(`/api/p/drive/${u}`)).status).toBe(200); expect((await idle(s)).state).toBe("approved"); await new Promise((r) => setTimeout(r, 5)); expect(fs.readFileSync(ov, "utf8")).toBe(was); }
      for (const v of ["v01", "v02"]) put(`games/drive/asset-studio/entities/nova/anim/idle/${v}/0001.png`, "x");
      const at = await idle(studio()); expect(at).toMatchObject({ state: "approved", pick: "e01" }); expect(at.newer).toBeUndefined();
      expect(JSON.parse(fs.readFileSync(ov, "utf8")).entities.nova.slots.idle.ok.seen.sort()).toEqual(["e01", "v01", "v02"]);
    } finally { fs.rmSync(dir, { recursive: true }); }
  });

  it("a missing game folder changes no review; the project opens again when the folder is there, also while the studio runs", async () => {
    const was = fs.readFileSync(overlay, "utf8"); let s = studio();
    const look = async () => { await s.list(); for (const u of ["overview", "entities", "approved", "ui", "audio"]) expect((await s.call(`/api/p/moved/${u}`)).status).toBe(404);
      expect((await s.call("/api/chat/mentions/resolve", { mentions: [{ project: "moved", type: "entity", id: "lyra", label: "x" }] })).status).toBe(400);
      expect((await s.call("/api/p/moved/entities/lyra/status", { target: "concept", state: "pending" })).status).toBe(404); };
    await look(); expect(fs.readFileSync(overlay, "utf8")).toBe(was);
    fs.mkdirSync(game, { recursive: true }); // an empty mount point: there, but nothing of the game in it
    expect((await s.list()).get("moved").unavailable).toBeUndefined(); expect(fs.readFileSync(overlay, "utf8")).toBe(was);
    put("games/moved/asset-studio/entities/lyra/concept/r1/A.png", "x"); put("games/moved/asset-studio/entities/lyra/anim/idle/v01/0001.png", "x");
    s = studio(); const ships = async () => (await s.call("/api/p/moved/approved")).json.items.map((x: any) => x.type);
    expect(await ships()).toEqual(["concept", "anim"]);
    const kept = fs.readFileSync(overlay, "utf8"); fs.renameSync(game, `${game}-2`); await look(); expect((await s.list()).get("moved").unavailableWhy).toBe("root");
    fs.renameSync(`${game}-2`, game); expect(await ships()).toEqual(["concept", "anim"]); expect(fs.readFileSync(overlay, "utf8")).toBe(kept);
    fs.rmSync(game, { recursive: true }); fs.writeFileSync(overlay, was);
  });

  it("the command line names them too, and works for the others", () => {
    const run = (...a: string[]) => spawnSync(process.execPath, [path.join(STUDIO_ROOT, "packages/cli/bin/assetcrew"), ...a], { encoding: "utf8", env: { ...process.env, ASSETCREW_DATA: data, ASSETCREW_REGISTRY: registry } });
    expect(JSON.parse(run("project", "which", "--project", "fine", "--json").stdout).id).toBe("fine");
    for (const [id, part] of [["moved", game], ["syntax", "not valid YAML, line "], ["layout", "nope"]]) { const r = run("project", "which", "--project", id); expect(r.status).toBe(1); expect(r.stderr).toContain(`project ${id} cannot open: `); expect(r.stderr).toContain(part); }
    expect(run("project", "which", "--root", os.tmpdir()).stderr).toContain("Cannot open moved: ");
  }, 60_000);
});
