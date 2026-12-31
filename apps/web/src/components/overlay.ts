/** Geometry of the overlay and blink views: two pictures drawn over each other on one canvas. */
export interface Box { x: number; y: number; w: number; h: number }

/**
 * Where the subject is in a picture, as fractions of its size: the opaque part, or, on a painted backdrop, what differs from
 * the border. Rows and columns with only a few such pixels (sparks, a thin shadow) do not count. Nothing found = the whole picture.
 */
export function subjectBox(d: Uint8ClampedArray, w: number, h: number): Box {
  const all = { x: 0, y: 0, w: 1, h: 1 };
  const at = (x: number, y: number) => (y * w + x) * 4;
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(at(x, 0), at(x, h - 1));
  for (let y = 0; y < h; y++) edge.push(at(0, y), at(w - 1, y));
  const clear = edge.filter((i) => d[i + 3] < 128).length > edge.length / 2;
  const mid = (c: number) => edge.map((i) => d[i + c]).sort((a, b) => a - b)[edge.length >> 1];
  const back = [mid(0), mid(1), mid(2)];
  const on = (i: number) => (clear ? d[i + 3] > 128 : Math.max(...back.map((b, c) => Math.abs(d[i + c] - b))) > 48);
  const cols = new Array<number>(w).fill(0), rows = new Array<number>(h).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(at(x, y))) { cols[x]++; rows[y]++; }
  const span = (n: number[], other: number): [number, number] | undefined => {
    const min = Math.max(1, other * 0.03); const a = n.findIndex((v) => v >= min); if (a < 0) return undefined;
    let b = n.length - 1; while (n[b] < min) b--;
    return [a, b + 1];
  };
  const xs = span(cols, h), ys = span(rows, w);
  return xs && ys ? { x: xs[0] / w, y: ys[0] / h, w: (xs[1] - xs[0]) / w, h: (ys[1] - ys[0]) / h } : all;
}

/** The whole picture, as large as fits, centred. */
export function contain(w: number, h: number, W: number, H: number): Box {
  const s = Math.min(W / w, H / h); return { x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s };
}

/** Where to draw a picture (`w`×`h`, subject in `box`) so that its subject is as tall as the one of the picture drawn at `onto`, on the same ground line and centre. */
export function matchSubject(w: number, h: number, box: Box, onto: Box, ontoBox: Box): Box {
  const s = (onto.h * ontoBox.h) / (h * box.h); const W = w * s, H = h * s;
  return { x: onto.x + onto.w * (ontoBox.x + ontoBox.w / 2) - W * (box.x + box.w / 2), y: onto.y + onto.h * (ontoBox.y + ontoBox.h) - H * (box.y + box.h), w: W, h: H };
}

/** The picture has no see-through part, so drawn in full it hides what is below it. */
export function isSolid(d: Uint8ClampedArray): boolean {
  let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) clear++;
  return clear < d.length / 4 / 50;
}

/**
 * How strongly each side shows at a slider position: 0 = only the left, 100 = only the right. The right one is drawn on top, so
 * in the middle both are there in full, or, when the right one is `solid`, it is half see-through.
 */
export const mixAlpha = (mix: number, solid = false): [number, number] => solid ? [Math.min(1, (100 - mix) / 20), mix / 100] : [Math.min(1, (100 - mix) / 50), Math.min(1, mix / 50)];
