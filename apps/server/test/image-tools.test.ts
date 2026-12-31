import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { testStudio, type TestStudio } from "../../../packages/plugin-sdk/src/testing.ts";
import { which } from "../src/plugins/runtime.ts";

// The bundled plugins/image-tools on the demo project.
let t: TestStudio;
beforeAll(async () => { t = await testStudio({ bundled: true }); });
afterAll(() => t?.cleanup());
const run = (tool: string, body: unknown) => t.call("POST", `/api/p/lanternwood/tools/image-tools/${tool}/run`, body);
const file = (r: any, i = 0) => path.join(t.tmp, "data/lanternwood", decodeURIComponent(r.outputs[i].url.split("/~overlay/")[1]));

describe("image-tools (bundled plugin)", () => {
  it("is running and lists its tools", async () => {
    const p = (await t.call("GET", "/api/plugins")).json.find((x: any) => x.id === "image-tools");
    expect(p).toMatchObject({ status: "running", source: "bundled" });
    expect(p.tools).toEqual(["webp", "png-quantize", "resize", "trim"]);
  });

  it("webp converts a concept option and reports the size change", async () => {
    const r = (await run("webp", { target: { entity: "bramble", roundId: "r1", key: "A" }, params: { quality: 60 } })).json;
    expect(r.outputs).toHaveLength(1); expect(r.note).toMatch(/KB → .*%/);
    expect((await sharp(file(r)).metadata()).format).toBe("webp");
  });

  it("resize scales every frame of a slot version, nearest for pixel art; save adds a slot version", async () => {
    const r = (await run("resize", { target: { entity: "bramble", slot: "idle", version: "v01" }, params: { scale: 25, kernel: "nearest" } })).json;
    expect(r.media).toBe("frames"); expect(r.outputs).toHaveLength(29);
    const s = await run("resize", { target: { entity: "bramble", roundId: "r1", key: "B" }, params: { scale: 50 }, saveAs: "edit-version" });
    expect(s.json.saved).toMatchObject({ entity: "bramble", target: "concept" });
  });

  it("saving a frames result keeps every frame, in order, as one frames version with the source's fps and anchor", async () => {
    const src = (await t.call("GET", "/api/p/lanternwood/entities/bramble")).json.slots.find((s: any) => s.id === "idle").versions.find((v: any) => v.id === "v01");
    expect(src.media.urls.length).toBeGreaterThan(1);
    const r = (await run("resize", { target: { entity: "bramble", slot: "idle", version: "v01" }, params: { scale: 10 }, saveAs: "edit-version" })).json;
    expect(r.saved).toMatchObject({ entity: "bramble", target: "slot:idle", frames: src.media.urls.length });
    const d = (await t.call("GET", "/api/p/lanternwood/entities/bramble")).json;
    const v = d.slots.find((s: any) => s.id === "idle").versions.find((x: any) => x.id === r.saved.key);
    expect(v).toMatchObject({ model: "edit", media: { type: "frames", fps: src.media.fps, anchor: src.media.anchor } });
    expect(v.media.loop).toBe(src.media.loop); // carried over (undefined when the source meta.json has no loop)
    expect(v.media.urls).toHaveLength(src.media.urls.length);
    expect(v.path).toMatch(new RegExp(`^~overlay/edits/bramble/slot_idle/${r.saved.key}$`));
    // frame i of the new version is output i, as a PNG at the new size
    const disk = (u: string) => path.join(t.tmp, "data/lanternwood", decodeURIComponent(u.split("/~overlay/")[1].split("?")[0]));
    for (const i of [0, v.media.urls.length - 1]) {
      const [a, b] = await Promise.all([sharp(disk(v.media.urls[i])).raw().toBuffer(), sharp(file(r, i)).raw().toBuffer()]);
      expect(a.equals(b), `frame ${i + 1}`).toBe(true);
    }
    expect((await sharp(disk(v.media.urls[0])).metadata()).format).toBe("png");
    // a tool can run on the saved version again (its frames resolve from the studio data dir)
    const again = (await run("trim", { target: { entity: "bramble", slot: "idle", version: r.saved.key } })).json;
    expect(again.media).toBe("frames"); expect(again.outputs).toHaveLength(src.media.urls.length);
  });

  it("a frames edit version keeps fps, anchor and loop", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: "#0000" } }).png().toBuffer();
    const d = t.ctx.studios.get("lanternwood")!.addEditFile("bramble", "slot:attack", [png, png, png], { fps: 8, anchor: [0.5, 0.9], loop: false });
    const v = d.slots.find((s) => s.id === "attack")!.versions.at(-1)!;
    expect(v.media).toMatchObject({ type: "frames", fps: 8, anchor: [0.5, 0.9], loop: false });
    expect(v.media.urls).toHaveLength(3);
  });

  it("trim gives every frame the same crop", async () => {
    const r = (await run("trim", { target: { entity: "bramble", slot: "attack", version: "v01" }, params: { padding: 2 } })).json;
    const sizes = new Set(await Promise.all(r.outputs.map(async (_: any, i: number) => { const m = await sharp(file(r, i)).metadata(); return `${m.width}x${m.height}`; })));
    expect(sizes.size).toBe(1); expect(r.note).toMatch(/→/);
  });

  it("trim keeps the anchor on the same body point, also when the version has none; the export of a saved version uses it", async () => {
    const st = t.ctx.studios.get("lanternwood")!; const disk = (u: string) => path.join(t.tmp, "data/lanternwood", decodeURIComponent(u.split("/~overlay/")[1].split("?")[0]));
    // 40×50 frames whose content ends at x 10..29, y 5..39; the red pixel at (20, 39) is the foot
    const frame = async () => { const b = Buffer.alloc(40 * 50 * 4); for (let y = 5; y < 40; y++) for (let x = 10; x < 30; x++) b.set(x === 20 && y === 39 ? [255, 0, 0, 255] : [0, 0, 200, 255], (y * 40 + x) * 4); return sharp(b, { raw: { width: 40, height: 50, channels: 4 } }).png().toBuffer(); };
    const add = async (n: number, anchor?: [number, number]) => { const f = await frame(); return st.addEditFile("bramble", "slot:attack", n > 1 ? Array(n).fill(f) : f, { fps: 8, loop: false, anchor }).slots.find((s) => s.id === "attack")!.versions.at(-1)!.id; };
    for (const [n, anchor, want] of [[2, [20.5 / 40, 39.5 / 50], [20.5, 39.5]], [2, undefined, [20, 50]], [1, [20.5 / 40, 39.5 / 50], [20.5, 39.5]]] as [number, [number, number] | undefined, [number, number]][]) {
      const r = (await run("trim", { target: { entity: "bramble", slot: "attack", version: await add(n, anchor) }, params: { padding: 1 }, saveAs: "edit-version" })).json;
      const v = st.detail("bramble").slots.find((s) => s.id === "attack")!.versions.find((x) => x.id === r.saved.key)!;
      const m = await sharp(disk(v.media.urls[0])).metadata(); expect([m.width, m.height]).toEqual([22, 37]);
      expect(v.media).toMatchObject({ type: n > 1 ? "frames" : "image", fps: 8, loop: false });
      const [ax, ay] = v.media.anchor!; expect(ax * 22 + 9).toBeCloseTo(want[0], 2); expect(ay * 37 + 4).toBeCloseTo(want[1], 2); // the crop starts at (9, 4)
      for (const trim of [true, false]) for (const scale of [1, 2]) {
        const e = (await t.call("POST", "/api/p/lanternwood/tools/spritesheet/export-sprite-sheet/run", { target: { entity: "bramble", slot: "attack", version: r.saved.key }, params: { trim, scale } })).json;
        const d = JSON.parse(fs.readFileSync(file(e, 2), "utf8")); const f: any = Object.values(d.frames)[0];
        expect(f.anchor.x * f.sourceSize.w / scale + 9).toBeCloseTo(want[0], 2); expect(f.anchor.y * f.sourceSize.h / scale + 4).toBeCloseTo(want[1], 2);
        expect(d.meta.anims.attack.loop).toBe(false);
      }
    }
  });

  it("an anchor in meta.json that is not [x, y] counts as none: trim and export still work", async () => {
    const root = path.join(t.tmp, "game"); const png = await sharp({ create: { width: 10, height: 10, channels: 4, background: "#00f" } }).extend({ top: 0, bottom: 10, left: 5, right: 5, background: "#0000" }).png().toBuffer();
    for (const [v, anchor] of [["v01", { x: 0.5, y: 0.8 }], ["v02", "feet"]] as [string, unknown][]) {
      const dir = path.join(root, "asset-studio/entities/lyra/anim/idle", v); fs.mkdirSync(dir, { recursive: true });
      for (const n of [1, 2]) fs.writeFileSync(path.join(dir, `000${n}.png`), png); fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ fps: 10, anchor }));
    }
    t.ctx.register({ id: "odd", names: { en: "Odd" }, adapter: "native", root, readOnly: true, kinds: [], adapterConfig: {}, dataDir: path.join(t.tmp, "data/odd") });
    for (const version of ["v01", "v02"]) for (const tool of ["image-tools/trim", "spritesheet/export-sprite-sheet"]) {
      const r = await t.call("POST", `/api/p/odd/tools/${tool}/run`, { target: { entity: "lyra", slot: "idle", version }, params: tool.endsWith("trim") ? { padding: 0 } : {}, ...(tool.endsWith("trim") ? { saveAs: "edit-version" } : {}) });
      expect(r.status, `${tool} ${version}: ${r.text}`).toBe(200);
      if (r.json.saved) expect(t.ctx.studios.get("odd")!.detail("lyra").slots.find((s) => s.id === "idle")!.versions.find((x) => x.id === r.json.saved.key)!.media.anchor).toEqual([0.5, 2]); // the default bottom centre, below the crop
    }
  });

  it.skipIf(!which("pngquant"))("png-quantize shrinks a PNG (pngquant installed)", async () => {
    const r = await run("png-quantize", { target: { entity: "bramble", roundId: "r1", key: "C" }, params: { quality: 80 } });
    expect(r.status, r.text).toBe(200); expect(r.json.outputs[0].file).toMatch(/\.png$/);
  });

  it("png-quantize reports pngquant missing instead of failing to load", async () => {
    const tools = (await t.call("GET", "/api/tools")).json;
    const q = tools.find((x: any) => x.id === "png-quantize");
    expect(q.available).toBe(!!which("pngquant"));
    if (!q.available) expect(q.reason).toMatch(/pngquant is not installed/);
  });
});
