import type { VersionInfo } from "../types";

/** How one viewer, or both sides of a comparison, show the picture. On this screen only: never saved, never part of an approval. */
export interface View { zoom: number; /** zoom counts CSS pixels per picture pixel; off: 1 = fit, then widths of the panel */ px: boolean; bg: "checker" | "dark" | "white"; speed: number; ghost: boolean; anchor: boolean }
export const VIEW: View = { zoom: 1, px: false, bg: "checker", speed: 1, ghost: false, anchor: false };

/** Does this version repeat? Its own `loop`, else the slot's. Media outside a slot (`slotLoop` undefined, nothing known) repeats. */
export const loops = (media: VersionInfo["media"], slotLoop: boolean | undefined) => media.loop ?? slotLoop ?? true;

/** Seconds a clip that plays once holds its last frame before it starts again. */
export const PAUSE = 0.8;

/** Frame shown `t` seconds after both versions started. A shorter version loops, or holds its last frame when the slot plays once. */
export function frameAt(t: number, fps: number, frames: number, loop: boolean): number {
  const i = Math.floor(t * fps + 1e-6);
  return loop ? i % frames : Math.min(i, frames - 1);
}

/** The frame `by` steps on: around the end of a loop, held at the ends of a clip that plays once. */
export const stepFrame = (i: number, by: number, n: number, loop: boolean) => (loop ? (((i + by) % n) + n) % n : Math.min(n - 1, Math.max(0, i + by)));

/** The frames before and after this one; none past the ends of a clip that plays once. */
export function neighbours(i: number, n: number, loop: boolean): [number | undefined, number | undefined] {
  const at = (by: number) => { const x = stepFrame(i, by, n, loop); return x === i ? undefined : x; };
  return [at(-1), at(1)];
}

/** The feet point as shares of width and height. A game's meta.json is passed on as written: anything else counts as none. */
export const anchorOf = (a: unknown): [number, number] | undefined => (Array.isArray(a) && a.length === 2 && a.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ? [a[0], a[1]] : undefined);

/** CSS width of a picture of w × h pixels; `maxH` limits the fitted size. */
export const shownWidth = ({ zoom, px }: Pick<View, "zoom" | "px">, w: number, h: number, maxH: string) =>
  px ? `${w * zoom}px` : zoom > 1 ? `${zoom * 100}%` : `min(100%, ${w}px, calc(${maxH} * ${w / h}))`;

type Pic = HTMLImageElement | undefined;
const loaded = (im: Pic): im is HTMLImageElement => !!im?.complete && !!im.naturalWidth;

let scratch: HTMLCanvasElement | undefined;
function drawTinted(ctx: CanvasRenderingContext2D, im: HTMLImageElement, color: string) {
  const c = (scratch ??= document.createElement("canvas"));
  c.width = im.naturalWidth; c.height = im.naturalHeight; // also clears
  const s = c.getContext("2d"); if (!s) return;
  s.drawImage(im, 0, 0);
  s.globalCompositeOperation = "source-atop"; s.globalAlpha = 0.75; s.fillStyle = color; s.fillRect(0, 0, c.width, c.height);
  ctx.save(); ctx.globalAlpha = 0.6; ctx.drawImage(c, 0, 0); ctx.restore();
}

/** Put a loaded picture on the canvas in one go, over its tinted neighbours if given. A picture that is not there yet, or broken, leaves the last one standing: false. */
export function drawFrame(c: HTMLCanvasElement | null, im: Pic, prev?: Pic, next?: Pic): boolean {
  if (!c || !loaded(im)) return false;
  const ctx = c.getContext("2d"); if (!ctx) return false;
  if (c.width !== im.naturalWidth || c.height !== im.naturalHeight) { c.width = im.naturalWidth; c.height = im.naturalHeight; } // also clears
  else ctx.clearRect(0, 0, c.width, c.height);
  if (loaded(prev)) drawTinted(ctx, prev, "#ff2020");
  if (loaded(next)) drawTinted(ctx, next, "#00d8ff");
  ctx.drawImage(im, 0, 0);
  return true;
}
