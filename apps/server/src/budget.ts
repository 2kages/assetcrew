import fs from "node:fs";
import path from "node:path";
import type { Overview } from "../../../packages/schema/src/index.ts";

/**
 * Weekly limit in USD from ASSETCREW_WEEK_BUDGET, read at call time. `0` or `off` turns the budget off (undefined);
 * null = the person set none (unset or not a number): spend is shown without a limit nobody chose.
 */
export function weekLimit(): number | null | undefined {
  const raw = (process.env.ASSETCREW_WEEK_BUDGET ?? "").trim(); const n = Number(raw);
  if (raw.toLowerCase() === "off" || (raw && n <= 0)) return undefined;
  return raw && Number.isFinite(n) ? n : null;
}
const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; value?: Overview["budget"]; busy?: Promise<unknown> }>();

/** Monday 00:00 local time of the week containing `d`. */
export function weekStart(d = new Date()): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

const PRUNE = new Set(["node_modules", ".git"]);
const SCAN_MS = 60_000; // a huge or slow tree: give up, keep the last value
/** costs*.jsonl files under `root` changed since `since`. Async, one folder at a time; linked folders are not followed. */
async function costLogs(root: string, since: Date): Promise<{ file: string; mtime: Date }[]> {
  const out: { file: string; mtime: Date }[] = []; const stop = Date.now() + SCAN_MS;
  for (const todo = [root]; todo.length;) {
    if (Date.now() > stop) throw new Error(`cost log scan of ${root} took too long`);
    const dir = todo.pop()!;
    let ents: fs.Dirent[]; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; } // unreadable folder
    for (const e of ents) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) { if (!PRUNE.has(e.name)) todo.push(file); continue; }
      if (!/^costs.*\.jsonl$/.test(e.name)) continue;
      const st = await fs.promises.stat(file).catch(() => undefined);
      if (st?.isFile() && st.mtime >= since) out.push({ file, mtime: st.mtime });
    }
  }
  return out;
}

/** Sum of `cost` in costs*.jsonl lines dated this week (Mon–Sun, local) under `root` (node_modules and .git skipped), against the weekly limit. */
export async function readWeekBudget(root: string, now = new Date()): Promise<NonNullable<Overview["budget"]>> {
  const since = weekStart(now);
  const seen = new Set<string>(); let spent = 0;
  for (const { file, mtime } of await costLogs(root, since)) {
    let text = ""; try { text = await fs.promises.readFile(file, "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let r: any; try { r = JSON.parse(line); } catch { continue; }
      if (typeof r?.cost !== "number") continue;
      const t = r.at ? new Date(String(r.at)) : mtime;
      if (!(t >= since) || t > now) continue;
      const key = `${r.at}|${r.model}|${r.out}`; if (seen.has(key)) continue; seen.add(key);
      spent += r.cost;
    }
  }
  return { weekLimit: weekLimit() ?? null, weekSpent: +spent.toFixed(4) };
}

/** What the overview shows: nothing when the budget is off, or when no limit is set and nothing was spent. Non-blocking: returns the last computed value (undefined until the first scan finishes) and refreshes in the background after 5 min. */
export function cachedBudget(root: string): Overview["budget"] {
  const limit = weekLimit(); if (limit === undefined) return undefined; // off: no scan either
  const c = cache.get(root) ?? { at: 0 }; cache.set(root, c);
  if (!c.busy && Date.now() - c.at > TTL) {
    c.busy = readWeekBudget(root).then((v) => { c.value = v; }).catch(() => {}).finally(() => { c.at = Date.now(); c.busy = undefined; });
  }
  return c.value && (limit !== null || c.value.weekSpent > 0) ? { ...c.value, weekLimit: limit } : undefined;
}
export const pendingBudget = (root: string) => cache.get(root)?.busy;
