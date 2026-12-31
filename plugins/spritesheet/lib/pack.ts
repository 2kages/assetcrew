// Pack animation frames into a texture atlas and write the data files game engines read:
// TexturePacker JSON hash (Phaser 3, PixiJS), Godot 4 SpriteFrames (.tres), Unity (per-sprite rect JSON), plain grid.
// Runs inside the studio server (tool) and from scripts/export-approved.mjs (Node 22.18+ strips the types).
// Only erasable TypeScript syntax here, so plain `node` can load it.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Engine = "phaser" | "pixi" | "godot" | "unity" | "grid";
export const ENGINES: Engine[] = ["phaser", "pixi", "godot", "unity", "grid"];

export interface AnimInput {
  /** animation name in the data files (e.g. "idle", or "bramble_idle" when several entities share one atlas) */
  name: string;
  /** frame files in play order (png / webp / anything sharp reads) */
  frames: string[];
  fps?: number;
  loop?: boolean;
  /** feet / pivot point as a fraction of the (untrimmed) frame: [0.5, 1] = bottom centre */
  anchor?: [number, number];
}

export interface PackOptions {
  /** largest atlas side in px (default 2048) */
  maxSize?: number;
  /** transparent px between frames and around the atlas border (default 2) */
  padding?: number;
  /** cut each frame to its opaque box and keep the offset (default true) */
  trim?: boolean;
  /** scale every frame first (default 1) */
  scale?: number;
  /** atlas sides are powers of two (default false) */
  pot?: boolean;
  /** atlas image format (default png) */
  image?: "png" | "webp";
  /** webp quality, 100 = lossless (default 100) */
  quality?: number;
}

export interface PackedFrame {
  /** "<anim>/<0001>" */
  name: string;
  anim: string;
  index: number;
  file: string;
  /** rect in the atlas */
  x: number; y: number; w: number; h: number;
  /** where the trimmed rect sits inside the untrimmed source frame */
  offX: number; offY: number;
  /** untrimmed (scaled) source frame size */
  srcW: number; srcH: number;
  trimmed: boolean;
}

export interface AnimInfo { name: string; fps: number; loop: boolean; anchor: [number, number]; frames: string[] }

export interface Atlas {
  width: number; height: number;
  /** encoded atlas image */
  image: Buffer;
  ext: "png" | "webp";
  frames: PackedFrame[];
  anims: AnimInfo[];
}

// ------------------------------------------------------------------------------------------------ sharp

let sharpP: Promise<any> | undefined;
/** sharp lives in the studio server's node_modules; plugins have none of their own. */
export function loadSharp(): Promise<any> {
  return (sharpP ??= (async () => {
    const name = "sharp";
    try { return (await import(name)).default; } catch { /* not resolvable from this folder */ }
    const here = path.dirname(fileURLToPath(import.meta.url));
    const dirs = [process.env.ASSETCREW_SERVER_DIR, path.resolve(here, "../../../apps/server"), process.cwd()].filter(Boolean) as string[];
    for (const d of dirs) {
      try { return createRequire(path.join(d, "package.json"))(name); } catch { /* next */ }
    }
    throw new Error("sharp not found: run `pnpm install` in apps/server, or set ASSETCREW_SERVER_DIR to a folder whose node_modules has sharp");
  })());
}

// ------------------------------------------------------------------------------------------------ frames

/** `meta.json` next to a version's frames: fps, anchor, loop (written by the studio's generators). */
export function readMeta(dir: string): { fps?: number; anchor?: [number, number]; loop?: boolean } {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
    return { fps: typeof m.fps === "number" ? m.fps : undefined, anchor: Array.isArray(m.anchor) ? m.anchor : undefined,
      loop: typeof m.loop === "boolean" ? m.loop : undefined };
  } catch { return {}; }
}

interface Loaded { anim: string; index: number; file: string; data: Buffer; w: number; h: number; offX: number; offY: number; srcW: number; srcH: number; trimmed: boolean }

async function loadFrame(file: string, scale: number, trim: boolean): Promise<Omit<Loaded, "anim" | "index" | "file">> {
  const sharp = await loadSharp();
  let img = sharp(file).ensureAlpha();
  if (scale !== 1) {
    const meta = await sharp(file).metadata();
    img = img.resize(Math.max(1, Math.round(meta.width * scale)), Math.max(1, Math.round(meta.height * scale)), { kernel: "lanczos3" });
  }
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const srcW = info.width, srcH = info.height;
  if (!trim) return { data, w: srcW, h: srcH, offX: 0, offY: 0, srcW, srcH, trimmed: false };
  let x0 = srcW, y0 = srcH, x1 = -1, y1 = -1;
  for (let y = 0; y < srcH; y++) {
    const row = y * srcW * 4;
    for (let x = 0; x < srcW; x++) {
      if (data[row + x * 4 + 3] !== 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return { data: Buffer.alloc(4), w: 1, h: 1, offX: 0, offY: 0, srcW, srcH, trimmed: true }; // empty frame
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w === srcW && h === srcH) return { data, w, h, offX: 0, offY: 0, srcW, srcH, trimmed: false };
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) data.copy(out, y * w * 4, ((y0 + y) * srcW + x0) * 4, ((y0 + y) * srcW + x0 + w) * 4);
  return { data: out, w, h, offX: x0, offY: y0, srcW, srcH, trimmed: true };
}

// ------------------------------------------------------------------------------------------------ MaxRects (best short side fit)

interface Rect { x: number; y: number; w: number; h: number }

function maxRects(binW: number, binH: number, sizes: Array<{ w: number; h: number }>): Rect[] | null {
  let free: Rect[] = [{ x: 0, y: 0, w: binW, h: binH }];
  const placed: Rect[] = [];
  for (const s of sizes) {
    let best: Rect | null = null, bestShort = Infinity, bestLong = Infinity;
    for (const f of free) {
      if (s.w <= f.w && s.h <= f.h) {
        const short = Math.min(f.w - s.w, f.h - s.h), long = Math.max(f.w - s.w, f.h - s.h);
        if (short < bestShort || (short === bestShort && long < bestLong)) { best = { x: f.x, y: f.y, w: s.w, h: s.h }; bestShort = short; bestLong = long; }
      }
    }
    if (!best) return null;
    placed.push(best);
    const next: Rect[] = [];
    for (const f of free) {
      if (best.x >= f.x + f.w || best.x + best.w <= f.x || best.y >= f.y + f.h || best.y + best.h <= f.y) { next.push(f); continue; }
      if (best.x > f.x) next.push({ x: f.x, y: f.y, w: best.x - f.x, h: f.h });
      if (best.x + best.w < f.x + f.w) next.push({ x: best.x + best.w, y: f.y, w: f.x + f.w - best.x - best.w, h: f.h });
      if (best.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: best.y - f.y });
      if (best.y + best.h < f.y + f.h) next.push({ x: f.x, y: best.y + best.h, w: f.w, h: f.y + f.h - best.y - best.h });
    }
    free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y)));
  }
  return placed;
}

/** Copy a frame's pixels into the atlas buffer as they are (compositing would round semi-transparent colours). */
function blit(canvas: Buffer, W: number, f: { data: Buffer; w: number; h: number }, x: number, y: number): void {
  for (let r = 0; r < f.h; r++) f.data.copy(canvas, ((y + r) * W + x) * 4, r * f.w * 4, (r + 1) * f.w * 4);
}

function encode(sharp: any, canvas: Buffer, W: number, H: number, opt: PackOptions): Promise<Buffer> {
  const img = sharp(canvas, { raw: { width: W, height: H, channels: 4 } });
  const q = opt.quality ?? 100;
  return (opt.image === "webp" ? img.webp({ quality: q, lossless: q >= 100, alphaQuality: 100, exact: true }) : img.png({ compressionLevel: 9 })).toBuffer();
}

const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** Smallest atlas (by area) that holds every rect; null when it does not fit in maxSize. */
function layout(sizes: Array<{ w: number; h: number }>, pad: number, maxSize: number, pot: boolean): { W: number; H: number; rects: Rect[] } | null {
  // each frame takes w+pad × h+pad; the bin starts at (pad, pad), so every frame has `pad` clear px on all sides
  const inflated = sizes.map((s) => ({ w: s.w + pad, h: s.h + pad }));
  const order = inflated.map((s, i) => i).sort((a, b) => Math.max(inflated[b].w, inflated[b].h) - Math.max(inflated[a].w, inflated[a].h) || inflated[b].w * inflated[b].h - inflated[a].w * inflated[a].h);
  const area = inflated.reduce((a, s) => a + s.w * s.h, 0);
  const minW = Math.max(...inflated.map((s) => s.w)) + pad;
  const widths = new Set<number>();
  if (pot) for (let w = pow2(minW); w <= maxSize; w *= 2) widths.add(w);
  else {
    const step = Math.max(16, Math.round((maxSize - minW) / 48));
    for (let w = Math.max(minW, Math.floor(Math.sqrt(area) * 0.7)); w < maxSize; w += step) widths.add(w);
    widths.add(maxSize);
  }
  let best: { W: number; H: number; rects: Rect[] } | null = null;
  for (const W of widths) {
    if (W > maxSize || W < minW) continue;
    const placed = maxRects(W - pad, maxSize - pad, order.map((i) => inflated[i]));
    if (!placed) continue;
    const rects: Rect[] = new Array(sizes.length);
    order.forEach((i, k) => { rects[i] = { x: placed[k].x + pad, y: placed[k].y + pad, w: sizes[i].w, h: sizes[i].h }; });
    let usedW = Math.max(...rects.map((r) => r.x + r.w)) + pad, usedH = Math.max(...rects.map((r) => r.y + r.h)) + pad;
    if (pot) { usedW = pow2(usedW); usedH = pow2(usedH); }
    if (usedW > maxSize || usedH > maxSize) continue;
    // smallest area, with a mild preference for square-ish atlases (long strips are awkward for GPUs and viewers)
    const score = (w: number, h: number) => w * h * (1 + 0.15 * Math.abs(Math.log(w / h)));
    if (!best || score(usedW, usedH) < score(best.W, best.H)) best = { W: usedW, H: usedH, rects };
  }
  return best;
}

// ------------------------------------------------------------------------------------------------ pack

export function animInfo(a: AnimInput): AnimInfo {
  return { name: a.name, fps: a.fps && a.fps > 0 ? a.fps : 12, loop: a.loop ?? true, anchor: a.anchor ?? [0.5, 1], frames: [] };
}

const frameName = (anim: string, i: number) => `${anim}/${String(i + 1).padStart(4, "0")}`;

export async function pack(anims: AnimInput[], opt: PackOptions = {}): Promise<Atlas> {
  const maxSize = opt.maxSize ?? 2048, pad = opt.padding ?? 2, trim = opt.trim ?? true, scale = opt.scale ?? 1;
  if (!anims.length || anims.some((a) => !a.frames.length)) throw new Error("nothing to pack: every animation needs frames");
  if (new Set(anims.map((a) => a.name)).size !== anims.length) throw new Error("animation names must be unique");
  const loaded: Loaded[] = [];
  for (const a of anims) {
    for (let i = 0; i < a.frames.length; i++) loaded.push({ anim: a.name, index: i, file: a.frames[i], ...(await loadFrame(a.frames[i], scale, trim)) });
  }
  const fit = layout(loaded.map((l) => ({ w: l.w, h: l.h })), pad, maxSize, !!opt.pot);
  if (!fit) {
    const area = loaded.reduce((s, l) => s + (l.w + pad) * (l.h + pad), 0);
    throw new DoesNotFit(`${loaded.length} frames (~${Math.ceil(Math.sqrt(area))} px square) do not fit in ${maxSize}×${maxSize}: raise the max size, lower the scale, or export fewer animations per atlas`);
  }
  const sharp = await loadSharp();
  const ext = opt.image ?? "png";
  const canvas = Buffer.alloc(fit.W * fit.H * 4);
  loaded.forEach((l, i) => blit(canvas, fit.W, l, fit.rects[i].x, fit.rects[i].y));
  const image = await encode(sharp, canvas, fit.W, fit.H, opt);
  const frames: PackedFrame[] = loaded.map((l, i) => ({
    name: frameName(l.anim, l.index), anim: l.anim, index: l.index, file: l.file,
    x: fit.rects[i].x, y: fit.rects[i].y, w: l.w, h: l.h, offX: l.offX, offY: l.offY, srcW: l.srcW, srcH: l.srcH, trimmed: l.trimmed,
  }));
  const infos = anims.map((a) => ({ ...animInfo(a), frames: frames.filter((f) => f.anim === a.name).map((f) => f.name) }));
  return { width: fit.W, height: fit.H, image, ext, frames, anims: infos };
}

/** The frames need more room than `maxSize` allows. Not a broken file: a bigger atlas, a smaller scale or fewer animations in one atlas solve it. */
export class DoesNotFit extends Error {}

// ------------------------------------------------------------------------------------------------ data formats

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** TexturePacker "JSON (Hash)": Phaser 3 `load.atlas`, PixiJS `Assets.load` (+ `animations` for AnimatedSprite). */
export function toTexturePacker(a: Atlas, imageFile: string): object {
  const anchorOf = new Map(a.anims.map((x) => [x.name, x.anchor]));
  const frames: Record<string, object> = {};
  for (const f of a.frames) {
    const [ax, ay] = anchorOf.get(f.anim)!;
    frames[f.name] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h }, rotated: false, trimmed: f.trimmed,
      spriteSourceSize: { x: f.offX, y: f.offY, w: f.w, h: f.h }, sourceSize: { w: f.srcW, h: f.srcH },
      pivot: { x: ax, y: ay }, anchor: { x: ax, y: ay },
    };
  }
  return {
    frames,
    animations: Object.fromEntries(a.anims.map((x) => [x.name, x.frames])),
    meta: {
      app: "AssetCrew spritesheet plugin", version: "1.0", image: imageFile, format: "RGBA8888",
      size: { w: a.width, h: a.height }, scale: "1",
      // not part of the TexturePacker format: what the game needs to build the animations
      anims: Object.fromEntries(a.anims.map((x) => [x.name, { fps: x.fps, loop: x.loop, anchor: x.anchor, frames: x.frames.length }])),
    },
  };
}

const gdStr = (s: string) => JSON.stringify(s);
const gdNum = (n: number) => (Number.isInteger(n) ? `${n}` : `${r3(n)}`);

/** Godot 4 SpriteFrames resource. `texturePath` is the atlas as Godot sees it, e.g. "res://art/bramble.png". */
export function toGodot(a: Atlas, texturePath: string): string {
  const subs: string[] = [];
  const idOf = new Map<string, string>();
  a.frames.forEach((f, i) => {
    const id = `AtlasTexture_${i + 1}`;
    idOf.set(f.name, id);
    // margin: x, y = where the trimmed rect sits; w, h = what trimming removed, so the drawn size is the source size
    subs.push(`[sub_resource type="AtlasTexture" id="${id}"]\natlas = ExtResource("1_atlas")\nregion = Rect2(${f.x}, ${f.y}, ${f.w}, ${f.h})\n` +
      (f.trimmed ? `margin = Rect2(${f.offX}, ${f.offY}, ${f.srcW - f.w}, ${f.srcH - f.h})\n` : ""));
  });
  const size = (anim: string) => { const f = a.frames.find((x) => x.anim === anim)!; return [f.srcW, f.srcH]; };
  const anims = a.anims.map((x) => `{\n"frames": [${x.frames.map((n) => `{\n"duration": 1.0,\n"texture": SubResource("${idOf.get(n)}")\n}`).join(", ")}],\n"loop": ${x.loop},\n"name": &${gdStr(x.name)},\n"speed": ${gdNum(x.fps)}\n}`);
  // AnimatedSprite2D is centred on the frame; this offset puts the anchor (feet) on the node's origin
  const offsets = a.anims.map((x) => { const [w, h] = size(x.name); return `${gdStr(x.name)}: Vector2(${gdNum(w * (0.5 - x.anchor[0]))}, ${gdNum(h * (0.5 - x.anchor[1]))})`; });
  return `[gd_resource type="SpriteFrames" load_steps=${a.frames.length + 2} format=3]\n\n` +
    `[ext_resource type="Texture2D" path=${gdStr(texturePath)} id="1_atlas"]\n\n` +
    subs.join("\n") + "\n" +
    `[resource]\nanimations = [${anims.join(", ")}]\nmetadata/offsets = {\n${offsets.join(",\n")}\n}\n`;
}

/** Unity: one rect per sprite (origin bottom-left, as Unity's sprite editor), pivot per sprite, animations with fps.
 *  Import with the editor script in the README (slices the texture and builds AnimationClips). */
export function toUnity(a: Atlas, imageFile: string, pixelsPerUnit = 100): object {
  const anim = new Map(a.anims.map((x) => [x.name, x]));
  return {
    texture: imageFile, width: a.width, height: a.height, pixelsPerUnit,
    sprites: a.frames.map((f) => {
      const [ax, ay] = anim.get(f.anim)!.anchor;
      return {
        name: f.name.replace("/", "_"),
        rect: { x: f.x, y: a.height - f.y - f.h, width: f.w, height: f.h },
        // pivot of the trimmed rect that keeps the source frame's anchor in place (may lie outside 0..1)
        pivot: { x: r5((ax * f.srcW - f.offX) / f.w), y: r5(((1 - ay) * f.srcH - (f.srcH - f.offY - f.h)) / f.h) },
      };
    }),
    animations: a.anims.map((x) => ({ name: x.name, fps: x.fps, loop: x.loop, frames: x.frames.map((n) => n.replace("/", "_")) })),
  };
}

// ------------------------------------------------------------------------------------------------ grid sheet

export interface Grid { image: Buffer; ext: "png" | "webp"; width: number; height: number; data: object }

/** Plain grid: one cell per frame (untrimmed, all cells the size of the largest frame), each animation starts a new row. */
export async function gridSheet(anims: AnimInput[], opt: PackOptions = {}, imageFile = "sheet.png"): Promise<Grid> {
  const maxSize = opt.maxSize ?? 2048, pad = opt.padding ?? 0, scale = opt.scale ?? 1;
  const sharp = await loadSharp();
  const all: Array<{ anim: string; f: Awaited<ReturnType<typeof loadFrame>> }> = [];
  for (const a of anims) for (const file of a.frames) all.push({ anim: a.name, f: await loadFrame(file, scale, false) });
  const cw = Math.max(...all.map((x) => x.f.srcW)), ch = Math.max(...all.map((x) => x.f.srcH));
  const cols = Math.max(1, Math.min(Math.max(...anims.map((a) => a.frames.length)), Math.floor((maxSize - pad) / (cw + pad))));
  if (cols < 1 || cw + 2 * pad > maxSize) throw new DoesNotFit(`a ${cw}×${ch} frame does not fit in ${maxSize}`);
  const cells: Array<{ f: { data: Buffer; w: number; h: number }; x: number; y: number }> = [];
  const info: Record<string, object> = {};
  let row = 0;
  for (const a of anims) {
    const frames = all.filter((x) => x.anim === a.name);
    const ai = animInfo(a);
    info[a.name] = { row, start: row * cols, count: frames.length, fps: ai.fps, loop: ai.loop, anchor: ai.anchor, frameSize: { w: frames[0].f.srcW, h: frames[0].f.srcH } };
    frames.forEach((x, i) => {
      const c = i % cols, r = row + Math.floor(i / cols);
      cells.push({ f: x.f, x: pad + c * (cw + pad), y: pad + r * (ch + pad) });
    });
    row += Math.ceil(frames.length / cols);
  }
  const W = pad + cols * (cw + pad), H = pad + row * (ch + pad);
  if (H > maxSize) throw new DoesNotFit(`the grid needs ${W}×${H}, more than ${maxSize}: raise the max size or lower the scale`);
  const canvas = Buffer.alloc(W * H * 4);
  for (const c of cells) blit(canvas, W, c.f, c.x, c.y);
  return { image: await encode(sharp, canvas, W, H, opt), ext: opt.image ?? "png", width: W, height: H,
    data: { image: imageFile, width: W, height: H, cellWidth: cw, cellHeight: ch, columns: cols, padding: pad, animations: info } };
}

// ------------------------------------------------------------------------------------------------ files

export interface ExportOptions extends PackOptions {
  engine: Engine;
  /** base file name (no extension), e.g. "bramble" */
  name: string;
  outDir: string;
  /** Godot: folder of the atlas inside the Godot project (default "res://") */
  resPath?: string;
  /** Unity: pixels per unit (default 100) */
  pixelsPerUnit?: number;
}

export interface ExportResult { files: string[]; image: string; data: string; width: number; height: number; frames: number }

/** Pack + write the atlas image and the engine's data file. Returns absolute paths. */
export async function exportSheet(anims: AnimInput[], opt: ExportOptions): Promise<ExportResult> {
  fs.mkdirSync(opt.outDir, { recursive: true });
  const ext = opt.image ?? "png";
  const imageName = `${opt.name}.${ext}`;
  const image = path.join(opt.outDir, imageName);
  let data: string, w: number, h: number, frames: number;
  if (opt.engine === "grid") {
    const g = await gridSheet(anims, opt, imageName);
    fs.writeFileSync(image, g.image);
    data = path.join(opt.outDir, `${opt.name}.grid.json`);
    fs.writeFileSync(data, JSON.stringify(g.data, null, 1) + "\n");
    w = g.width; h = g.height; frames = anims.reduce((s, a) => s + a.frames.length, 0);
  } else {
    const a = await pack(anims, opt);
    fs.writeFileSync(image, a.image);
    w = a.width; h = a.height; frames = a.frames.length;
    if (opt.engine === "godot") {
      data = path.join(opt.outDir, `${opt.name}.tres`);
      const res = (opt.resPath ?? "res://").replace(/\/?$/, "/");
      fs.writeFileSync(data, toGodot(a, res + imageName));
    } else if (opt.engine === "unity") {
      data = path.join(opt.outDir, `${opt.name}.unity.json`);
      fs.writeFileSync(data, JSON.stringify(toUnity(a, imageName, opt.pixelsPerUnit), null, 1) + "\n");
    } else {
      data = path.join(opt.outDir, `${opt.name}.json`);
      fs.writeFileSync(data, JSON.stringify(toTexturePacker(a, imageName), null, 1) + "\n");
    }
  }
  return { files: [image, data], image, data, width: w, height: h, frames };
}

/** Atlas over a checkerboard, at most `max` px wide: the preview the studio shows. */
export async function previewImage(atlasFile: string, outFile: string, max = 1024): Promise<string> {
  const sharp = await loadSharp();
  const meta = await sharp(atlasFile).metadata();
  const k = Math.min(1, max / Math.max(meta.width, meta.height));
  const W = Math.max(1, Math.round(meta.width * k)), H = Math.max(1, Math.round(meta.height * k));
  const s = 8;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><pattern id="c" width="${2 * s}" height="${2 * s}" patternUnits="userSpaceOnUse"><rect width="${2 * s}" height="${2 * s}" fill="#d0d0d0"/><rect width="${s}" height="${s}" fill="#a8a8a8"/><rect x="${s}" y="${s}" width="${s}" height="${s}" fill="#a8a8a8"/></pattern></defs><rect width="100%" height="100%" fill="url(#c)"/></svg>`;
  const atlas = await sharp(atlasFile).resize(W, H).png().toBuffer();
  await sharp(Buffer.from(svg)).composite([{ input: atlas }]).png().toFile(outFile);
  return outFile;
}
