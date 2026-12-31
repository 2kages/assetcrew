// Sprite sheets: the "Export sprite sheet" tool. Runs on the frames of one slot version (or any image) and writes an
// atlas + the engine's data file into the run folder, plus a preview over a checkerboard.
import fs from "node:fs";
import path from "node:path";
import { ENGINES, exportSheet, previewImage, readMeta, type Engine } from "./lib/pack.ts";
import type { PluginServerContext, ToolDef } from "@assetcrew/plugin-sdk";

const safeName = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "") || "sheet";

export const exportTool: ToolDef = {
  id: "export-sprite-sheet",
  names: { en: "Export sprite sheet", vi: "Xuất sprite sheet" },
  description: {
    en: "Pack the frames into one atlas with the data file your engine reads: Phaser 3 / PixiJS (TexturePacker JSON), Godot 4 (SpriteFrames .tres), Unity (rect JSON) or a plain grid. Keeps fps, loop and the anchor.",
    vi: "Gộp các khung hình vào một atlas kèm file dữ liệu cho engine: Phaser 3 / PixiJS (TexturePacker JSON), Godot 4 (SpriteFrames .tres), Unity (JSON toạ độ) hoặc lưới đơn giản. Giữ fps, lặp và điểm neo.",
  },
  accepts: ["frames", "image"],
  params: [
    { id: "engine", label: { en: "Format", vi: "Định dạng" }, type: "select", default: "phaser", options: [
      { value: "phaser", label: "Phaser 3 / PixiJS (TexturePacker JSON)" },
      { value: "godot", label: "Godot 4 (SpriteFrames .tres)" },
      { value: "unity", label: "Unity (sprite rects JSON)" },
      { value: "grid", label: { en: "Plain grid sheet", vi: "Lưới đơn giản" } },
    ] },
    { id: "maxSize", label: { en: "Max atlas size (px)", vi: "Cỡ atlas tối đa (px)" }, type: "number", default: 4096, min: 256, max: 16384, step: 256 },
    { id: "padding", label: { en: "Padding (px)", vi: "Khoảng cách (px)" }, type: "number", default: 2, min: 0, max: 32, step: 1 },
    { id: "trim", label: { en: "Trim transparent edges", vi: "Cắt viền trong suốt" }, type: "boolean", default: true },
    { id: "scale", label: { en: "Scale", vi: "Tỉ lệ" }, type: "number", default: 1, min: 0.05, max: 4, step: 0.05 },
    { id: "pot", label: { en: "Power-of-two size", vi: "Cạnh là luỹ thừa của 2" }, type: "boolean", default: false },
    { id: "loop", label: { en: "Loop", vi: "Lặp" }, type: "boolean", default: true },
    { id: "image", label: { en: "Atlas image", vi: "Ảnh atlas" }, type: "select", default: "png", options: [
      { value: "png", label: "PNG" }, { value: "webp", label: "WebP (quality 90)" }, { value: "webp-lossless", label: "WebP (lossless)" },
    ] },
  ],
  async run(input, out) {
    if (!input.files.length) throw new Error("no frames to pack");
    const p = input.params;
    const engine = (ENGINES.includes(p.engine as Engine) ? p.engine : "phaser") as Engine;
    const t = input.target ?? {};
    const anim = safeName(t.slot ?? "anim");
    const name = safeName([t.entity, t.slot, t.version].filter(Boolean).join("_") || path.basename(path.dirname(input.files[0])));
    const meta = readMeta(path.dirname(input.files[0]));
    const fps = t.fps ?? meta.fps ?? 12, anchor = t.anchor ?? meta.anchor; // a studio-made version has no meta.json: the target says how it plays
    const res = await exportSheet([{ name: anim, frames: input.files, fps, loop: t.loop ?? meta.loop ?? !!p.loop, anchor }], {
      engine, name, outDir: out.dir, maxSize: Number(p.maxSize), padding: Number(p.padding), trim: !!p.trim,
      scale: Number(p.scale), pot: !!p.pot, image: String(p.image).startsWith("webp") ? "webp" : "png", quality: p.image === "webp" ? 90 : 100,
    });
    const preview = await previewImage(res.image, path.join(out.dir, "preview.png"));
    if (engine === "godot") fs.writeFileSync(path.join(out.dir, "README.txt"),
      `Copy ${path.basename(res.image)} and ${path.basename(res.data)} into the same folder of your Godot project, then fix the\n` +
      `res:// path on the ext_resource line of the .tres if that folder is not the project root.\n`);
    return {
      outputs: [
        { file: preview, label: "Preview" },
        { file: res.image, label: `Atlas ${res.width}×${res.height}`, download: true },
        { file: res.data, label: engine === "grid" ? "Grid data" : `${engine} data`, download: true },
        ...(engine === "godot" ? [{ file: path.join(out.dir, "README.txt"), label: "Import note", download: true }] : []),
      ],
      note: `${res.frames} frames → ${res.width}×${res.height}, ${fps} fps${anchor ? `, anchor ${anchor.join(", ")}` : ""}.`,
      cost: 0,
    };
  },
};

export default function contribute(ctx: PluginServerContext): void {
  ctx.addTool(exportTool);
}
