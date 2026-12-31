import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveProjectFile } from "../src/files.ts";
import { validateRoot } from "../src/importer.ts";
import { DATA_DIR, isStudioData } from "../src/util.ts";
import { createApp } from "../src/app.ts";
import { loadProjects } from "../src/config.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-import-"));
const put = (rel: string, data: string | Buffer = PNG) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };

// a game that follows the standard layout
put("std/asset-studio/entities/lyra/entity.json", JSON.stringify({ kind: "hero", names: { en: "Lyra", vi: "Lyra" }, fields: { role: "archer" } }));
put("std/asset-studio/entities/lyra/concept/r1/A.png"); put("std/asset-studio/entities/lyra/concept/r1/B.png");
put("std/asset-studio/entities/lyra/concept/r2/A.png");
put("std/asset-studio/entities/lyra/anim/idle/v01/0001.png"); put("std/asset-studio/entities/lyra/anim/idle/v01/0002.png");
put("std/asset-studio/entities/lyra/anim/idle/v01/meta.json", JSON.stringify({ fps: 8, model: "grok" }));
put("std/asset-studio/entities/orc/entity.json", JSON.stringify({ kind: "enemy" }));
put("std/asset-studio/entities/orc/concept/r1/A.webp");
put("std/asset-studio/audio/sound/hit/v01/a.ogg", "x"); put("std/asset-studio/audio/music/theme/v01/a.mp3", "x");
put("std/asset-studio/maps/level1.png"); put("std/asset-studio/ui/buttons/play.png");
// a game with its own folders
put("odd/art/chars/knight/sheet_1.png"); put("odd/art/chars/knight/sheet_2.png"); put("odd/art/chars/mage/sheet_1.png");
put("odd/sfx/swing.wav", "x"); put("odd/src/main.ts", "// code");

const registryDir = path.join(tmp, "registry"); const sandboxDir = path.join(tmp, "sandbox"); const dataRoot = path.join(tmp, "data");
const { app, ctx } = createApp(loadProjects(path.join(tmp, "empty-registry")), undefined, { registryDir, sandboxDir, dataRoot });
const call = async (method: string, url: string, body?: unknown) => {
  const res = await app.request(`http://localhost:8790${url}`, { method, headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => undefined) as any };
};
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("import a game", () => {
  it("scans a standard folder: every rule passes, nothing registered", async () => {
    const r = await call("POST", "/api/import/scan", { root: path.join(tmp, "std") });
    expect(r.status).toBe(200);
    expect(r.json.standard).toBe(true);
    expect(r.json.counts).toMatchObject({ entities: 2, byKind: { hero: 1, enemy: 1 }, conceptImages: 4, animVersions: 1, audio: 2, maps: 1, ui: 1 });
    expect(r.json.coverage).toBe(1);
    expect(r.json.suggestedId).toBe("std");
    expect(ctx.projects.has("std")).toBe(false);
  });

  it("imports a standard folder automatically and lists its assets", async () => {
    const r = await call("POST", "/api/import", { root: path.join(tmp, "std"), id: "std-game", names: { en: "Std Game" } });
    expect(r.status).toBe(201);
    expect(r.json.project).toMatchObject({ id: "std-game", adapter: "native", importState: "active" });
    expect(r.json.project.kinds.map((k: any) => k.id)).toEqual(expect.arrayContaining(["hero", "enemy", "sound", "music", "map", "ui"]));
    expect(fs.existsSync(path.join(registryDir, "std-game", "project.yaml"))).toBe(true);
    const list = await call("GET", "/api/p/std-game/entities");
    expect(list.json.map((e: any) => e.id).sort()).toEqual(["lyra", "orc"]);
    const lyra = await call("GET", "/api/p/std-game/entities/lyra");
    expect(lyra.json.names.en).toBe("Lyra");
    expect(lyra.json.concept.rounds.map((x: any) => x.options.length)).toEqual([2, 1]);
    const idle = lyra.json.slots.find((s: any) => s.id === "idle");
    expect(idle.versions[0]).toMatchObject({ id: "v01", model: "grok", media: { type: "frames", fps: 8 } });
    expect(idle.versions[0].media.urls).toHaveLength(2);
    const pick = await call("POST", "/api/p/std-game/entities/lyra/concept/pick", { roundId: "r2", key: "A" });
    expect(pick.status).toBe(200);
    const audio = await call("GET", "/api/p/std-game/audio");
    expect(audio.json.map((a: any) => `${a.kind}:${a.id}`).sort()).toEqual(["music:theme", "sound:hit"]);
    expect((await call("GET", "/api/p/std-game/maps")).json[0].id).toBe("level1");
    expect((await call("GET", "/api/p/std-game/ui")).json.components[0].id).toBe("buttons/play");
    // survives a restart: the registry is loaded again
    expect(loadProjects(registryDir).get("std-game")?.adapter).toBe("native");
  });

  it("refuses the same folder or id twice", async () => {
    expect((await call("POST", "/api/import", { root: path.join(tmp, "std"), id: "other" })).status).toBe(409);
  });

  it("does not auto-import a non-standard folder; reports what is unmatched", async () => {
    const r = await call("POST", "/api/import", { root: path.join(tmp, "odd") });
    expect(r.status).toBe(422);
    expect(r.json.report.standard).toBe(false);
    expect(r.json.report.assetFiles).toBe(4);
    expect(r.json.report.unmatched.topDirs[0]).toEqual({ dir: "art/chars", files: 3 });
    expect(ctx.projects.has("odd")).toBe(false);
  });

  it("agent import: draft project + brief, mapping checked then applied", async () => {
    const r = await call("POST", "/api/import", { root: path.join(tmp, "odd"), mode: "agent" });
    expect(r.status).toBe(201);
    expect(r.json.project.importState).toBe("draft");
    expect(r.json.report.brief).toContain("/api/import/odd/check");
    expect(r.json.report.mappingFile).toBe(path.join(sandboxDir, "odd", "layout.yaml"));
    expect((await call("POST", "/api/import/odd/apply")).status).toBe(422); // no mapping yet

    fs.writeFileSync(r.json.report.mappingFile, "layout:\n  base: .\n  entity: art/{kind}/{id}\n  concept: '{entity}/sheet_{round}.{img}'\n  audio: sfx/{id}.{audio}\n  kindMap: { chars: hero }\n");
    const chk = await call("GET", "/api/import/odd/check");
    expect(chk.json).toMatchObject({ layoutSource: "mapping", hasMapping: true, standard: true, counts: { entities: 2, byKind: { hero: 2 }, audio: 1 } });

    const ap = await call("POST", "/api/import/odd/apply");
    expect(ap.status).toBe(200);
    expect(ap.json.project.importState).toBe("active");
    const knight = await call("GET", "/api/p/odd/entities/knight");
    expect(knight.json.kind).toBe("hero");
    expect(knight.json.concept.rounds.map((x: any) => x.round)).toEqual([1, 2]);
  });

  it("a kind may leave out every field but its id", async () => {
    put("short/asset-studio/entities/ember/entity.json", JSON.stringify({ kind: "hero" })); put("short/asset-studio/entities/ember/concept/r1/A.png");
    put("short/asset-studio/project.yaml", "kinds:\n  - id: hero\n  - tower\n  - { id: golem, representation: glb, animSlots: [idle, { id: big-hit }] }\n  - { names: { en: No id } }\n");
    const r = await call("POST", "/api/import", { root: path.join(tmp, "short"), id: "short-game" });
    expect(r.status).toBe(201);
    const kinds = Object.fromEntries(r.json.project.kinds.map((k: any) => [k.id, k]));
    expect(kinds.hero).toMatchObject({ names: { en: "Hero" }, representation: "frames", stages: ["concept", "animation"], cardFields: [], animSlots: [] });
    expect(kinds.tower).toMatchObject({ names: { en: "Tower" }, stages: ["concept", "animation"] });
    expect(kinds.golem).toMatchObject({ stages: ["concept", "model", "animation"], animSlots: [{ id: "idle", names: { en: "Idle" } }, { id: "big-hit", names: { en: "Big hit" } }] });
    expect(r.json.project.kinds.every((k: any) => k.id)).toBe(true);
    expect((await call("GET", "/api/p/short-game/overview")).status).toBe(200);
    // a project.yaml registered before this rule, or edited by hand, opens after a restart too
    fs.writeFileSync(path.join(registryDir, "short-game/project.yaml"), `id: short-game\nroot: ${JSON.stringify(path.join(tmp, "short"))}\nkinds: [{ id: hero }]\n`);
    expect(loadProjects(registryDir).get("short-game")!.kinds[0]).toMatchObject({ id: "hero", stages: ["concept"], cardFields: [], animSlots: [] });
  });

  it("rejects a mapping with bad patterns", async () => {
    fs.writeFileSync(path.join(sandboxDir, "odd", "layout.yaml"), "layout:\n  entity: '../{id}'\n");
    const bad = await call("GET", "/api/import/odd/check");
    expect(bad.status).toBe(422); expect(bad.json.error).toMatch(/inside the base/);
    for (const bad of ["a/{id}{key}.png", "**/x/**/{id}", "{id}/*{key}", "{id}/{key}-{round}-*.png"]) {
      fs.writeFileSync(path.join(sandboxDir, "odd", "layout.yaml"), `layout:\n  entity: '${bad}'\n`);
      expect((await call("GET", "/api/import/odd/check")).status, bad).toBe(422);
    }
    fs.writeFileSync(path.join(sandboxDir, "odd", "layout.yaml"), "layout:\n  bogus: x\n");
    expect((await call("GET", "/api/import/odd/check")).status).toBe(422);
  });

  it("rejects bad roots", async () => {
    for (const root of ["", "relative/path", path.join(tmp, "nope"), os.homedir(), "/", path.join(os.homedir(), ".ssh"), path.resolve(import.meta.dirname, "../../..")]) {
      expect((await call("POST", "/api/import/scan", { root })).status, root).toBe(400);
    }
  });

  it("removes an imported project but never an example project", async () => {
    expect((await call("DELETE", "/api/import/std-game")).status).toBe(200);
    expect(ctx.projects.has("std-game")).toBe(false);
    expect(fs.existsSync(path.join(tmp, "std/asset-studio/entities/lyra/entity.json"))).toBe(true);
    const ex = [...ctx.projects.keys()].find((id) => id !== "odd");
    if (ex) expect((await call("DELETE", `/api/import/${ex}`)).status).toBe(400);
  });
});

describe("the studio's own data folder", () => {
  it("is no game, wherever it is: neither it, nor a folder in it, nor one that holds it", () => {
    const own = path.join(tmp, "elsewhere/AssetCrew"); fs.mkdirSync(path.join(own, "chat"), { recursive: true }); fs.writeFileSync(path.join(own, "plugin-settings.json"), "{}");
    const link = path.join(tmp, "looks-like-a-game"); fs.symlinkSync(own, link); const game = path.join(tmp, "elsewhere/game"); fs.mkdirSync(game);
    for (const root of [own, path.join(own, "chat"), path.join(tmp, "elsewhere"), link]) expect(() => validateRoot(root, [own]), root).toThrow(/data folder/);
    expect(validateRoot(game, [own])).toBe(fs.realpathSync.native(game));
    expect(validateRoot(game, [path.join(tmp, "not-made-yet")])).toBe(fs.realpathSync.native(game));
  });
  it("the demo the npm package keeps in the data folder is a game, the rest of that folder is not", () => {
    const d = path.join(tmp, "pkg-data"); const ex = path.join(d, "examples"); fs.mkdirSync(path.join(ex, "demo"), { recursive: true });
    expect([path.join(ex, "demo"), ex, d, path.join(d, "chat"), path.join(tmp, "other")].map((p) => isStudioData(p, d, ex))).toEqual([false, true, true, true, false]);
    for (const odd of [d, tmp]) expect(isStudioData(path.join(d, "chat"), d, odd)).toBe(true); // an examples folder that is, or holds, the data folder opens nothing
  });
  it("is not served through a game registered by hand around it", () => {
    fs.mkdirSync(DATA_DIR, { recursive: true }); const f = path.join(DATA_DIR, "guard-test.json"); fs.writeFileSync(f, "{}");
    try {
      for (const [root, rel] of [[path.dirname(DATA_DIR), `${path.basename(DATA_DIR)}/guard-test.json`], [DATA_DIR, "guard-test.json"]])
        expect(resolveProjectFile({ id: "x", root, dataDir: path.join(DATA_DIR, "x") } as never, rel), root).toEqual({ status: 403 });
      const reg = path.join(tmp, "old-registry");
      for (const [id, root] of [["is-data", DATA_DIR], ["in-data", path.join(DATA_DIR, "chat")], ["holds-data", path.dirname(DATA_DIR)], ["fine", tmp]]) {
        fs.mkdirSync(path.join(reg, id), { recursive: true }); fs.writeFileSync(path.join(reg, id, "project.yaml"), JSON.stringify({ id, root }));
      }
      const all = loadProjects(reg); expect([...all.keys()].sort()).toEqual(["fine", "lanternwood"]);
      expect(all.broken!.map((b) => b.id).sort()).toEqual(["holds-data", "in-data", "is-data"]); for (const b of all.broken!) expect(b.reason).toContain("data folder");
    } finally { fs.rmSync(f); }
  });
});

describe("folder picker", () => {
  it("lists visible subfolders and marks standard ones", async () => {
    fs.mkdirSync(path.join(tmp, ".hidden"), { recursive: true });
    const r = await call("GET", `/api/import/dirs?path=${encodeURIComponent(tmp)}`);
    expect(r.status).toBe(200);
    expect(r.json.path).toBe(fs.realpathSync.native(tmp));
    const names = r.json.dirs.map((d: any) => d.name);
    expect(names).toContain("std"); expect(names).toContain("odd"); expect(names).not.toContain(".hidden");
    expect(r.json.dirs.find((d: any) => d.name === "std").standard).toBe(true);
    expect(r.json.dirs.find((d: any) => d.name === "odd").standard).toBe(false);
  });
  it("rejects relative and missing paths", async () => {
    expect((await call("GET", "/api/import/dirs?path=rel/x")).status).toBe(400);
    expect((await call("GET", `/api/import/dirs?path=${encodeURIComponent(path.join(tmp, "nope"))}`)).status).toBe(400);
  });
});
