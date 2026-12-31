// Run now:  apps/server/node_modules/.bin/vitest run --root plugins/spritesheet
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { exportSheet, gridSheet, loadSharp, pack, readMeta, toGodot, toTexturePacker, toUnity, type AnimInput } from "../lib/pack.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const ENT = path.resolve(here, "../../../examples/lanternwood/asset-studio/entities");
const frames = (dir: string) => fs.readdirSync(dir).filter((f) => /^\d+\.(webp|png)$/.test(f)).sort().map((f) => path.join(dir, f));
const ATTACK = path.join(ENT, "bramble/anim/attack/v02");
const IDLE = path.join(ENT, "bramble/anim/idle/v01");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spritesheet-test-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function rgba(file: string) {
  const sharp = await loadSharp();
  return sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }) as Promise<{ data: Buffer; info: { width: number; height: number } }>;
}

describe("pack", () => {
  const attack: AnimInput = { name: "attack", frames: frames(ATTACK), ...readMeta(ATTACK), loop: false };

  it("packs bramble attack v02: rects inside the atlas, no overlap, trim offsets restore the source frame", async () => {
    const a = await pack([attack], { maxSize: 4096, padding: 2, trim: true });
    expect(a.frames).toHaveLength(attack.frames.length);
    expect(a.width).toBeLessThanOrEqual(4096);
    expect(a.height).toBeLessThanOrEqual(4096);
    for (const f of a.frames) {
      expect(f.x).toBeGreaterThanOrEqual(2);
      expect(f.y).toBeGreaterThanOrEqual(2);
      expect(f.x + f.w).toBeLessThanOrEqual(a.width - 2);
      expect(f.y + f.h).toBeLessThanOrEqual(a.height - 2);
      expect(f.offX + f.w).toBeLessThanOrEqual(f.srcW);
      expect(f.offY + f.h).toBeLessThanOrEqual(f.srcH);
    }
    for (let i = 0; i < a.frames.length; i++)
      for (let j = i + 1; j < a.frames.length; j++) {
        const p = a.frames[i], q = a.frames[j];
        // padding 2: rects stay at least 2 px apart on one axis
        const apart = p.x + p.w + 2 <= q.x || q.x + q.w + 2 <= p.x || p.y + p.h + 2 <= q.y || q.y + q.h + 2 <= p.y;
        expect(apart, `${p.name} and ${q.name} overlap`).toBe(true);
      }
    // trimming must have saved space on these frames
    expect(a.frames.some((f) => f.trimmed)).toBe(true);

    // rebuild every frame from the atlas + offsets: identical pixels to the source frame
    const atlasFile = path.join(tmp, "a.png");
    fs.writeFileSync(atlasFile, a.image);
    const atlas = await rgba(atlasFile);
    for (const f of [a.frames[0], a.frames[Math.floor(a.frames.length / 2)], a.frames[a.frames.length - 1]]) {
      const src = await rgba(f.file);
      expect([f.srcW, f.srcH]).toEqual([src.info.width, src.info.height]);
      const W = atlas.info.width;
      for (let y = 0; y < f.srcH; y++)
        for (let x = 0; x < f.srcW; x++) {
          const si = (y * f.srcW + x) * 4;
          const inside = x >= f.offX && x < f.offX + f.w && y >= f.offY && y < f.offY + f.h;
          if (!inside) { expect(src.data[si + 3], `${f.name} ${x},${y} trimmed away but not transparent`).toBe(0); continue; }
          const ai = ((f.y + y - f.offY) * W + (f.x + x - f.offX)) * 4;
          if (src.data[si + 3] === 0) { expect(atlas.data[ai + 3]).toBe(0); continue; }
          for (let c = 0; c < 4; c++) if (atlas.data[ai + c] !== src.data[si + c]) throw new Error(`${f.name} pixel ${x},${y} differs`);
        }
    }
  });

  it("respects power-of-two and fails clearly when the frames do not fit", async () => {
    const a = await pack([attack], { pot: true, maxSize: 4096 });
    expect(Math.log2(a.width) % 1).toBe(0);
    expect(Math.log2(a.height) % 1).toBe(0);
    await expect(pack([attack], { maxSize: 256 })).rejects.toThrow(/do not fit in 256/);
  });

  it("writes Phaser / Pixi, Godot and Unity data that point at the same rects", async () => {
    const idle: AnimInput = { name: "idle", frames: frames(IDLE), ...readMeta(IDLE), loop: true };
    const a = await pack([idle, attack], { padding: 1, scale: 0.5 });
    expect(a.frames.every((f) => f.srcH === 192)).toBe(true);

    const tp = toTexturePacker(a, "bramble.png") as any;
    expect(Object.keys(tp.frames)).toHaveLength(a.frames.length);
    expect(tp.animations.idle).toHaveLength(idle.frames.length);
    expect(tp.meta.size).toEqual({ w: a.width, h: a.height });
    expect(tp.meta.anims.idle).toMatchObject({ fps: 12, loop: true });
    const f0 = a.frames[0];
    expect(tp.frames[f0.name].frame).toEqual({ x: f0.x, y: f0.y, w: f0.w, h: f0.h });
    expect(tp.frames[f0.name].pivot).toEqual({ x: idle.anchor![0], y: idle.anchor![1] });

    const tres = toGodot(a, "res://art/bramble.png");
    expect(tres).toMatch(/^\[gd_resource type="SpriteFrames" load_steps=\d+ format=3\]/);
    expect(tres.match(/\[sub_resource type="AtlasTexture"/g)).toHaveLength(a.frames.length);
    expect(tres).toContain(`region = Rect2(${f0.x}, ${f0.y}, ${f0.w}, ${f0.h})`);
    expect(tres).toContain(`"name": &"attack"`);
    expect(tres).toMatch(/"loop": false,\n"name": &"attack",\n"speed": 12/);

    const u = toUnity(a, "bramble.png") as any;
    const s0 = u.sprites[0];
    expect(s0.rect).toEqual({ x: f0.x, y: a.height - f0.y - f0.h, width: f0.w, height: f0.h });
    // the pivot maps back to the anchor point of the untrimmed frame
    expect(f0.offX + s0.pivot.x * f0.w).toBeCloseTo(idle.anchor![0] * f0.srcW, 1);
    expect(f0.srcH - f0.offY - f0.h + s0.pivot.y * f0.h).toBeCloseTo((1 - idle.anchor![1]) * f0.srcH, 1);
    expect(u.animations.map((x: any) => x.name)).toEqual(["idle", "attack"]);
  });

  it("grid sheet: uniform cells, one row block per animation", async () => {
    const idle: AnimInput = { name: "idle", frames: frames(IDLE).slice(0, 5), fps: 8 };
    const g = await gridSheet([idle, { ...attack, frames: attack.frames.slice(0, 3) }], { maxSize: 1024, scale: 0.5 });
    const d = g.data as any;
    expect(d.columns * d.cellWidth).toBeLessThanOrEqual(1024);
    expect(d.animations.idle).toMatchObject({ row: 0, start: 0, count: 5, fps: 8 });
    expect(d.animations.attack.row).toBe(Math.ceil(5 / d.columns));
  });

  // WebP for one engine only: lossless WebP is several times slower than PNG.
  it("exportSheet writes the files for each engine", async () => {
    for (const engine of ["phaser", "godot", "unity", "grid"] as const) {
      const r = await exportSheet([attack], { engine, name: "bramble", outDir: path.join(tmp, engine), image: engine === "phaser" ? "webp" : "png", scale: 0.25 });
      for (const f of r.files) expect(fs.existsSync(f), f).toBe(true);
    }
  });
});

describe("Export sprite sheet tool", () => {
  it("runs on one slot version and returns preview, atlas and data", async () => {
    const { exportTool } = await import("../index.server.ts");
    const dir = fs.mkdtempSync(path.join(tmp, "run-"));
    const params = Object.fromEntries((exportTool.params ?? []).map((p) => [p.id, p.default]));
    const res = await exportTool.run(
      { project: { id: "lanternwood", root: path.resolve(ENT, "../.."), dataDir: tmp }, files: frames(IDLE), media: "frames",
        target: { entity: "bramble", slot: "idle", version: "v01" }, params: { ...params, engine: "godot", scale: 0.5 } },
      { dir, path: (n) => path.join(dir, n), url: (f) => `/files/${f}` },
    );
    expect(res.outputs.map((x) => path.basename(x.file))).toEqual(["preview.png", "bramble_idle_v01.png", "bramble_idle_v01.tres", "README.txt"]);
    for (const x of res.outputs) expect(fs.existsSync(x.file)).toBe(true);
    expect(fs.readFileSync(path.join(dir, "bramble_idle_v01.tres"), "utf8")).toMatch(/"name": &"idle",\n"speed": 12/);
    expect(res.note).toMatch(/29 frames/);
  });
});

// the script imports lib/pack.ts: Node strips types by default from 22.18 / 23.6, with a flag from 22.6
const [major, minor] = process.versions.node.split(".").map(Number);
const stripFlag = major > 23 || (major === 23 && minor >= 6) || (major === 22 && minor >= 18) ? [] : major >= 23 || (major === 22 && minor >= 6) ? ["--experimental-strip-types"] : null;
describe.skipIf(!stripFlag)("export-approved", () => {
  it("takes loop from the manifest item before meta.json and project.yaml", async () => {
    const { execFileSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs");
    const item = (id: string, loop?: boolean) => ({ type: "anim", id, kind: "hero", slot: "idle", pick: "v01", media: "frames", fps: 12, ...(loop === undefined ? {} : { loop }), files: frames(IDLE), paths: [] });
    const man = path.join(tmp, "manifest.json");
    fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items: [item("once", false), item("loops", true)], notApproved: {} }));
    const out = execFileSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "grid", "--out", path.join(tmp, "export"), "--group", "slot", "--dry-run"], { encoding: "utf8" });
    expect(out).toMatch(/once_idle: idle v01 \(\d+ f, 12 fps\)/);
    expect(out).toMatch(/loops_idle: idle v01 \(\d+ f, 12 fps, loop\)/);
  });

  it("exports again what was approved again under the same version, and takes a dropped slot out of the shared atlas", async () => {
    const { execFileSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-rev.json"); const to = path.join(tmp, "export-rev");
    const run = (slots: Record<string, string | undefined>, changed?: object[]) => {
      const items = Object.entries(slots).map(([slot, rev]) => ({ type: "anim", id: "hero", kind: "hero", slot, pick: "v01", media: "frames", fps: 12, ...(rev ? { rev } : {}), files: frames(IDLE).slice(0, 2), paths: [] }));
      fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items, notApproved: {}, ...(changed ? { changed } : {}) }));
      return execFileSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "grid", "--out", to, "--scale", "0.25"], { encoding: "utf8" });
    };
    const record = () => JSON.parse(fs.readFileSync(path.join(to, "imported.json"), "utf8"));
    expect(run({ idle: "aaa", walk: "bbb" })).toContain("1 exported"); expect(run({ idle: "aaa", walk: "bbb" })).toContain("0 exported, 1 unchanged");
    expect(run({ idle: "aaa", walk: "ccc" })).toContain("1 exported"); expect(record()["anim:hero/walk"].rev).toBe("ccc");
    const out = run({ idle: "aaa" }, [{ type: "anim", id: "hero", slot: "walk", pick: "v01", why: "content", files: [] }]);
    expect(out).toContain("waiting for review again: hero/walk v01 (files were overwritten)"); expect(out).toContain("made again without hero/walk");
    expect(Object.keys(record())).toEqual(["anim:hero/idle"]);
    expect(run({ idle: undefined })).toContain("0 exported, 1 unchanged"); // an approval from before the studio recorded files
  }, 60_000);

  it("leaves out an animation that is too big on its own, exports and records the rest", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-big.json");
    const item = (id: string, slot: string, n: number) => ({ type: "anim", id, kind: "hero", slot, pick: "v01", rev: "r", media: "frames", fps: 12, files: frames(IDLE).slice(0, n), paths: [] });
    fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items: [item("ada", "idle", 1), item("ada", "walk", 24), item("bo", "idle", 24), item("cy", "idle", 1)], notApproved: {} }));
    for (const engine of ["phaser", "grid"]) {
      const to = path.join(tmp, `export-big-${engine}`);
      const r = spawnSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", engine, "--out", to, "--scale", "0.25", "--max-size", "256", "--no-trim"], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(1); expect(r.stdout).toContain("ada: too big for one 256 px atlas, one atlas per slot"); expect(r.stdout).toContain("2 exported");
      expect(r.stderr).toMatch(/ada\/walk v01: /); expect(r.stderr).toMatch(/bo\/idle v01: /); expect(r.stderr).toContain("--max-size"); expect(r.stderr).not.toContain("    at ");
      expect(Object.keys(JSON.parse(fs.readFileSync(path.join(to, "imported.json"), "utf8"))).sort()).toEqual(["anim:ada/idle", "anim:cy/idle"]);
    }
  }, 60_000);

  it("never calls an animation unchanged that an atlas written later does not hold", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-over.json"); const to = path.join(tmp, "export-over");
    const run = (slots: Record<string, [pick: string, frames: number]>) => {
      const items = Object.entries(slots).map(([slot, [pick, k]]) => ({ type: "anim", id: "ada", kind: "hero", slot, pick, rev: pick, media: "frames", fps: 12, files: frames(IDLE).slice(0, k), paths: [] }));
      fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items, notApproved: {} }));
      return spawnSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "phaser", "--out", to, "--scale", "0.25", "--max-size", "256", "--no-trim"], { encoding: "utf8" });
    };
    const held = () => { const d = JSON.parse(fs.readFileSync(path.join(to, "ada.json"), "utf8")); return [...new Set(Object.keys(d.frames).map((f) => f.split("/")[0]))].sort(); };
    expect(run({ idle: ["v01", 1], walk: ["v01", 1] }).status).toBe(0); expect(held()).toEqual(["idle", "walk"]);
    const big = run({ idle: ["v02", 24] }); expect(big.status).toBe(1); expect(big.stdout).not.toContain("made again without"); expect(big.stdout).toContain("no longer approved"); // ada.json was not written
    expect(run({ idle: ["v01", 1], walk: ["v02", 24] }).status).toBe(1); // idle moves to its own atlas
    expect(run({ idle: ["v02", 1] }).status).toBe(0); expect(held()).toEqual(["idle"]);
    expect(run({ idle: ["v02", 1], walk: ["v01", 1] }).stdout).toContain("1 exported"); expect(held()).toEqual(["idle", "walk"]);
  }, 60_000);

  it("names the files of earlier exports that nothing uses any more, until they are gone", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-unused.json"); const to = path.join(tmp, "export-unused");
    const run = (slots: Record<string, [pick: string, frames: number]>, ...args: string[]) => {
      const items = Object.entries(slots).map(([slot, [pick, k]]) => ({ type: "anim", id: "ada", kind: "hero", slot, pick, rev: pick, media: "frames", fps: 12, files: frames(IDLE).slice(0, k), paths: [] }));
      fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items, notApproved: {} }));
      const r = spawnSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "phaser", "--out", to, "--scale", "0.25", "--max-size", "512", "--no-trim", ...args], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const names = (re: RegExp) => re.exec(r.stdout)?.[1].split(", ") ?? [];
      return { now: names(/^no longer used, left in place \(.*?\): (.*)$/m), after: names(/^no longer used after this export \(.*?\): (.*)$/m), out: r.stdout };
    };
    const record = () => JSON.parse(fs.readFileSync(path.join(to, "imported.json"), "utf8"));
    const small = { idle: ["v01", 1], walk: ["v01", 1] } satisfies Record<string, [string, number]>;
    const split = { idle: ["v01", 1], walk: ["v02", 6] } satisfies Record<string, [string, number]>;
    fs.mkdirSync(to, { recursive: true }); fs.writeFileSync(path.join(to, "mine.png"), "the game's own file");
    expect(run(small).now).toEqual([]); expect(Object.keys(record()).sort()).toEqual(["anim:ada/idle", "anim:ada/walk"]);
    // one atlas per slot, then a run that changes nothing
    const dry = run(small, "--group", "slot", "--force", "--dry-run"); expect([dry.now, dry.after]).toEqual([[], ["ada.json", "ada.png"]]);
    expect(run(small, "--group", "slot", "--force").now).toEqual(["ada.json", "ada.png"]);
    expect(run(small, "--group", "slot").now).toEqual(["ada.json", "ada.png"]); expect(record().unused).toEqual(["ada.json", "ada.png"]);
    expect(Object.entries<any>(record()).filter(([k]) => k.startsWith("anim:")).map(([, r]) => r.out)).toEqual([["ada_idle.png", "ada_idle.json"], ["ada_walk.png", "ada_walk.json"]]);
    // joined again: the first names are in use, the others are not; a dry run writes nothing
    const slots = ["ada_idle.json", "ada_idle.png", "ada_walk.json", "ada_walk.png"];
    expect(run(small, "--force").now).toEqual(slots);
    const before = fs.readFileSync(path.join(to, "imported.json"), "utf8");
    expect(run(small, "--dry-run").now).toEqual(slots); expect(fs.readFileSync(path.join(to, "imported.json"), "utf8")).toBe(before);
    // too big for one atlas: split by the exporter itself, which a dry run cannot know
    const maybe = run(split, "--dry-run", "--max-size", "256"); expect(maybe.after).toEqual([]); expect(maybe.out).toContain("A dry run packs nothing");
    const s = run(split, "--max-size", "256"); expect(s.out).toContain("one atlas per slot"); expect(s.now).toEqual(["ada.json", "ada.png"]);
    // another image format and another engine; deleted files leave the list, none is deleted here
    for (const f of ["ada.json", "ada.png"]) fs.rmSync(path.join(to, f));
    expect(run(split, "--max-size", "256").now).toEqual([]); expect(record().unused).toBeUndefined();
    expect(run(split, "--max-size", "256", "--image", "webp", "--force", "--dry-run").after).toEqual(["ada_idle.png", "ada_walk.png"]);
    expect(run(split, "--max-size", "256", "--image", "webp", "--force").now).toEqual(["ada_idle.png", "ada_walk.png"]);
    expect(run(split, "--max-size", "256", "--image", "webp", "--engine", "grid").now).toEqual(slots);
    expect(fs.readdirSync(to)).toEqual(expect.arrayContaining(["mine.png", ...slots]));
  }, 60_000);

  it("keeps track of the files of an entry it drops, and of nothing a dropped approval still names", async () => {
    const { execFileSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-drop.json"); const to = path.join(tmp, "export-drop");
    const run = (slots: string[], ...args: string[]) => {
      fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items: slots.map((slot) => ({ type: "anim", id: "ada", kind: "hero", slot, pick: "v01", rev: "r", media: "frames", fps: 12, files: frames(IDLE).slice(0, 1), paths: [] })), notApproved: {} }));
      return execFileSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "phaser", "--out", to, "--scale", "0.25", ...args], { encoding: "utf8" });
    };
    run(["idle", "walk"]);
    const out = run(["idle"], "--image", "webp"); // ada.json is written over, so the entry of walk goes; ada.png stays behind
    expect(out).toContain("made again without ada/walk"); expect(out).toMatch(/no longer used, left in place .*: ada\.png$/m);
    run(["idle", "walk"], "--group", "slot", "--force");
    const kept = run(["idle"], "--group", "slot"); expect(kept).toContain("no longer approved"); expect(kept).not.toContain("ada_walk.png"); expect(kept).toMatch(/: ada\.json, ada\.png, ada\.webp$/m);
  }, 60_000);

  it("makes an unchanged animation again when its files were deleted, and foresees in a dry run which entries go", async () => {
    const { spawnSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs"); const man = path.join(tmp, "manifest-back.json"); const to = path.join(tmp, "export-back");
    const run = (slots: Record<string, number>, ...args: string[]) => {
      fs.writeFileSync(man, JSON.stringify({ project: "t", root: tmp, items: Object.entries(slots).map(([slot, k]) => ({ type: "anim", id: "ada", kind: "hero", slot, pick: `v${k}`, rev: `r${k}`, media: "frames", fps: 12, files: frames(IDLE).slice(0, k), paths: [] })), notApproved: {} }));
      return spawnSync(process.execPath, [...(stripFlag ?? []), script, "--manifest", man, "--engine", "phaser", "--out", to, "--scale", "0.25", "--max-size", "256", "--no-trim", ...args], { encoding: "utf8" });
    };
    run({ idle: 1, walk: 1 }, "--group", "slot");
    expect(run({ idle: 1 }, "--group", "slot").stdout).toContain("remove them from the game if wanted): anim:ada/walk");
    fs.rmSync(path.join(to, "ada_walk.png")); // one of the two is enough
    expect(run({ idle: 1, walk: 1 }, "--group", "slot", "--dry-run").stdout).toContain("ada_walk: walk v1");
    expect(run({ idle: 1, walk: 1 }, "--group", "slot").stdout).toContain("1 exported, 1 unchanged"); expect(fs.existsSync(path.join(to, "ada_walk.png"))).toBe(true);
    // the shared image is written over by either engine, so the entry of walk goes and its data file is left behind
    fs.rmSync(to, { recursive: true }); run({ idle: 1, walk: 1 });
    const after = /^no longer used after this export \(if every animation fits; .*?\): (.*)$/m;
    expect(after.exec(run({ idle: 1 }, "--engine", "unity", "--dry-run").stdout)?.[1]).toBe("ada.json");
    expect(run({ idle: 1 }, "--engine", "unity").stdout).toMatch(/no longer used, left in place .*: ada\.json$/m);
    // too big on its own: the old files stay in use, which the dry run says it cannot know
    expect(run({ idle: 24 }, "--engine", "godot", "--image", "webp", "--dry-run").stdout).toContain("too big on their own: those are left out and keep their old files");
  }, 60_000);

  it("--project reads the approved manifest through the studio's own CLI", async () => {
    const { execFileSync } = await import("node:child_process");
    const script = path.resolve(here, "../scripts/export-approved.mjs");
    const out = execFileSync(process.execPath, [...(stripFlag ?? []), script, "--project", "lanternwood", "--engine", "grid", "--out", path.join(tmp, "by-project"), "--dry-run"],
      { encoding: "utf8", env: { ...process.env, ASSETCREW_DATA: fs.mkdtempSync(path.join(tmp, "data-")) } });
    expect(out).toMatch(/idle v01 \(\d+ f, 12 fps/);
  });
});
