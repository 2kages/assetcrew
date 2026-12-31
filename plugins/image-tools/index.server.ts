// Image tools: the reference plugin for contributors (docs/plugins.md).
// Each tool gets the files of one asset (a concept option, a slot version's frames, any image) and writes its results
// into `out.dir`; the studio shows them, offers downloads, and can add an image result as a new version.
import fs from "node:fs";
import path from "node:path";
import { definePlugin, run, sharp, which, type ToolDef } from "@assetcrew/plugin-sdk";

const base = (f: string) => path.basename(f).replace(/\.[^.]+$/, "");
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);
const size = (files: string[]) => files.reduce((a, f) => a + fs.statSync(f).size, 0);
const saving = (before: number, after: number) => `${kb(before)} → ${kb(after)} (${after <= before ? "−" : "+"}${Math.abs(Math.round((1 - after / before) * 100))}%)`;
/** Frames keep their order and names; a single image keeps its name. */
const outName = (f: string, ext: string) => `${base(f)}${ext}`;

const webp: ToolDef = {
  id: "webp",
  names: { en: "Convert to WebP", vi: "Chuyển sang WebP" },
  description: { en: "Smaller files for the web build. Lossless keeps every pixel.", vi: "File nhỏ hơn cho bản web. Lossless giữ nguyên từng điểm ảnh." },
  accepts: ["image", "frames"],
  params: [
    { id: "quality", label: { en: "Quality", vi: "Chất lượng" }, type: "number", default: 82, min: 1, max: 100, step: 1 },
    { id: "lossless", label: { en: "Lossless", vi: "Không nén mất dữ liệu" }, type: "boolean", default: false },
  ],
  async run(input, out) {
    const files: string[] = [];
    for (const f of input.files) {
      const name = outName(f, ".webp");
      await sharp(f).webp({ quality: Number(input.params.quality), lossless: !!input.params.lossless, alphaQuality: 100 }).toFile(out.path(name));
      files.push(name);
    }
    return { outputs: files.map((file) => ({ file, download: true })), note: saving(size(input.files), size(files.map(out.path))) };
  },
};

const quantize: ToolDef = {
  id: "png-quantize",
  names: { en: "Shrink PNG (pngquant)", vi: "Giảm dung lượng PNG (pngquant)" },
  description: { en: "Lossy palette compression, usually 60–80% smaller with no visible change.", vi: "Nén bảng màu, thường nhỏ hơn 60–80% mà mắt không thấy khác." },
  accepts: ["image", "frames"],
  params: [
    { id: "quality", label: { en: "Max quality", vi: "Chất lượng tối đa" }, type: "number", default: 90, min: 10, max: 100, step: 1 },
    { id: "colors", label: { en: "Colors", vi: "Số màu" }, type: "number", default: 256, min: 2, max: 256, step: 1 },
  ],
  available: () => !!which("pngquant") || "pngquant is not installed (macOS: brew install pngquant · Linux: apt install pngquant)",
  async run(input, out) {
    const files: string[] = [];
    const q = Number(input.params.quality);
    for (const f of input.files) {
      const name = outName(f, ".png");
      const src = f.toLowerCase().endsWith(".png") ? f : out.path(`.src-${name}`);
      if (src !== f) await sharp(f).png().toFile(src);
      try {
        await run("pngquant", [String(input.params.colors), "--quality", `${Math.max(0, q - 30)}-${q}`, "--speed", "3", "--force", "--output", out.path(name), "--", src]);
      } catch (e) {
        // exit 99: the result would be below the minimum quality; keep the original instead of failing the whole run
        if (!/99|quality/i.test(String((e as Error).message))) throw e;
        fs.copyFileSync(src, out.path(name));
      }
      if (src !== f) fs.rmSync(src);
      files.push(name);
    }
    return { outputs: files.map((file) => ({ file, download: true })), note: saving(size(input.files), size(files.map(out.path))) };
  },
};

const resize: ToolDef = {
  id: "resize",
  names: { en: "Resize", vi: "Đổi kích thước" },
  description: { en: "Scale by a percentage. Use “nearest” for pixel art.", vi: "Phóng / thu theo phần trăm. Dùng “nearest” cho pixel art." },
  accepts: ["image", "frames"],
  canSave: true,
  params: [
    { id: "scale", label: { en: "Scale (%)", vi: "Tỉ lệ (%)" }, type: "number", default: 50, min: 1, max: 800, step: 1 },
    { id: "kernel", label: { en: "Filter", vi: "Bộ lọc" }, type: "select", default: "lanczos3", options: [
      { value: "lanczos3", label: { en: "Smooth (lanczos)", vi: "Mượt (lanczos)" } }, { value: "nearest", label: { en: "Pixel art (nearest)", vi: "Pixel art (nearest)" } }] },
  ],
  async run(input, out) {
    const k = Number(input.params.scale) / 100;
    const files: string[] = []; let dims = "";
    for (const f of input.files) {
      const m = await sharp(f).metadata();
      const w = Math.max(1, Math.round((m.width ?? 1) * k)), h = Math.max(1, Math.round((m.height ?? 1) * k));
      const name = outName(f, ".png");
      await sharp(f).resize(w, h, { kernel: input.params.kernel as "lanczos3" | "nearest", fit: "fill" }).png().toFile(out.path(name));
      files.push(name); dims = `${m.width}×${m.height} → ${w}×${h}`;
    }
    return { outputs: files.map((file) => ({ file, download: true })), note: dims };
  },
};

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

const trim: ToolDef = {
  id: "trim",
  names: { en: "Trim empty edges", vi: "Cắt viền trống" },
  description: {
    en: "Crop transparent (or flat) borders. Frames of one animation get the same crop so they stay aligned.",
    vi: "Cắt viền trong suốt (hoặc một màu). Các khung của một animation được cắt cùng một vùng để không lệch nhau.",
  },
  accepts: ["image", "frames"],
  canSave: true,
  params: [
    { id: "threshold", label: { en: "Tolerance", vi: "Độ chênh màu" }, type: "number", default: 10, min: 0, max: 255, step: 1 },
    { id: "padding", label: { en: "Padding (px)", vi: "Chừa lề (px)" }, type: "number", default: 0, min: 0, max: 512, step: 1 },
  ],
  async run(input, out) {
    // union of every frame's content box, so the animation does not jump
    let box: { l: number; t: number; r: number; b: number } | undefined; let W = 0, H = 0;
    for (const f of input.files) {
      const m = await sharp(f).metadata(); W = m.width ?? 0; H = m.height ?? 0;
      try {
        const { info } = await sharp(f).trim({ threshold: Number(input.params.threshold) }).toBuffer({ resolveWithObject: true });
        const l = -(info.trimOffsetLeft ?? 0), t = -(info.trimOffsetTop ?? 0);
        const r = l + info.width, b = t + info.height;
        box = box ? { l: Math.min(box.l, l), t: Math.min(box.t, t), r: Math.max(box.r, r), b: Math.max(box.b, b) } : { l, t, r, b };
      } catch { /* a fully empty frame has nothing to trim */ }
    }
    if (!box) throw new Error("nothing to trim: the image is empty");
    const p = Number(input.params.padding);
    const l = Math.max(0, box.l - p), t = Math.max(0, box.t - p), w = Math.min(W, box.r + p) - l, h = Math.min(H, box.b + p) - t;
    const files: string[] = [];
    for (const f of input.files) {
      const name = outName(f, ".png");
      await sharp(f).extract({ left: l, top: t, width: w, height: h }).png().toFile(out.path(name));
      files.push(name);
    }
    const [ax, ay] = input.target.anchor ?? [0.5, 1]; // no anchor means bottom centre: the crop moves that point too
    return { outputs: files.map((file) => ({ file, download: true })), note: `${W}×${H} → ${w}×${h}`, anchor: [r5((ax * W - l) / w), r5((ay * H - t) / h)] };
  },
};

export default definePlugin((ctx) => {
  for (const tool of [webp, quantize, resize, trim]) ctx.addTool(tool);
});
