/**
 * Generation-date filter of the organisation lists (docs/organize.md). The URL keeps the filter as written, so a kept
 * link stays true tomorrow: `today`, `yesterday`, `7d`, `30d`, one day `2026-12-20`, or a range `2026-12-01..2026-12-20`
 * (either side may be empty). Days are the viewer's local days; item times are ISO instants.
 */

export const DATE_PRESETS = ["today", "yesterday", "7d", "30d"] as const;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Local calendar day "YYYY-MM-DD" of an instant. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Local midnight of a "YYYY-MM-DD" day, `plus` days later (calendar days, so DST changes stay correct). */
function dayStart(day: string, plus = 0): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + plus).getTime();
}

/** [from, to) in ms for a filter value; null = no filter (empty or not understood). */
export function dateRange(spec: string, now: number): { from: number; to: number } | null {
  const today = dayKey(now);
  switch (spec) {
    case "": return null;
    case "today": return { from: dayStart(today), to: dayStart(today, 1) };
    case "yesterday": return { from: dayStart(today, -1), to: dayStart(today) };
    case "7d": return { from: dayStart(today, -6), to: dayStart(today, 1) };
    case "30d": return { from: dayStart(today, -29), to: dayStart(today, 1) };
  }
  const [a, b] = spec.includes("..") ? spec.split("..", 2) : [spec, spec];
  if ((a && !DAY_RE.test(a)) || (b && !DAY_RE.test(b)) || (!a && !b)) return null;
  const r = { from: a ? dayStart(a) : -Infinity, to: b ? dayStart(b, 1) : Infinity };
  return r.from < r.to ? r : { from: dayStart(b), to: dayStart(a, 1) }; // reversed range (both sides set): read it from b to a
}

/** The `from..to` parts of a range value (presets and empty give empty parts). */
export function rangeParts(spec: string): [string, string] {
  if (!spec || (DATE_PRESETS as readonly string[]).includes(spec)) return ["", ""];
  const [a, b] = spec.includes("..") ? spec.split("..", 2) : [spec, spec];
  return [a, b];
}
/** Range value from two day inputs ("" when both are empty; one day when both are the same). */
export function rangeSpec(from: string, to: string): string {
  if (!from && !to) return "";
  return from === to ? from : `${from}..${to}`;
}

/** Generation times of an item: `times` when the server sent them, else the newest `time`. */
export function timesOf(t: { time?: string; times?: string[] }): string[] {
  return t.times?.length ? t.times : t.time ? [t.time] : [];
}
/** True when any generation of the item falls in the range. */
export function inRange(times: string[], r: { from: number; to: number }): boolean {
  return times.some((x) => { const ms = Date.parse(x); return ms >= r.from && ms < r.to; });
}
/** Newest generation of the item inside the range (or overall without one), as ms; undefined when it has no time. */
export function newestIn(times: string[], r: { from: number; to: number } | null): number | undefined {
  let best: number | undefined;
  for (const x of times) { const ms = Date.parse(x); if (Number.isNaN(ms) || (r && (ms < r.from || ms >= r.to))) continue; if (best === undefined || ms > best) best = ms; }
  return best;
}

/** How many items had a generation on each local day, newest day first. */
export function dayCounts(items: { time?: string; times?: string[] }[]): [string, number][] {
  const m = new Map<string, number>();
  for (const t of items) for (const d of new Set(timesOf(t).map(Date.parse).filter((ms) => !Number.isNaN(ms)).map(dayKey))) m.set(d, (m.get(d) ?? 0) + 1);
  return [...m].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}
