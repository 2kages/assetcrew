import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";

export const HOME = os.homedir();
export const STUDIO_ROOT = path.resolve(import.meta.dirname, "../../..");
export const DATA_DIR = process.env.ASSETCREW_DATA || path.join(STUDIO_ROOT, ".data");
export const EXAMPLES_DIR = process.env.ASSETCREW_EXAMPLES || path.join(STUDIO_ROOT, "examples");

export function expandHome(p: string): string {
  return p.startsWith("~/") ? path.join(HOME, p.slice(2)) : p === "~" ? HOME : p;
}

/** Path as stored on disk (links followed, letter case as on disk). What does not exist yet keeps its name below the nearest folder that does. */
export function onDisk(p: string): string {
  const full = path.resolve(p);
  try { return fs.realpathSync.native(full); } catch { const up = path.dirname(full); return up === full ? full : path.join(onDisk(up), path.basename(full)); }
}
export const within = (a: string, b: string) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
/**
 * Is this the studio's own state (plugin keys, chats, reviews)? The npm package keeps the bundled demo inside the data
 * folder: what is below the examples folder is a game, nothing else in there is.
 */
export function isStudioData(p: string, data = DATA_DIR, examples = EXAMPLES_DIR): boolean {
  const f = onDisk(p), d = onDisk(data), ex = onDisk(examples);
  return within(f, d) && !(f !== ex && within(f, ex) && ex !== d && within(ex, d));
}

const cache = new Map<string, { mtime: number; size: number; value: unknown }>();

/** Parse a file once per (mtime,size). Returns undefined when missing/unparseable. */
export function readCached<T>(file: string, parse: (text: string) => T): T | undefined {
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { cache.delete(file); return undefined; }
  const hit = cache.get(file);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.value as T;
  try {
    const value = parse(fs.readFileSync(file, "utf8"));
    cache.set(file, { mtime: st.mtimeMs, size: st.size, value });
    return value;
  } catch { return undefined; }
}
export const readJson = <T = any>(file: string) => readCached<T>(file, (t) => JSON.parse(t));
export const readYaml = <T = any>(file: string) => readCached<T>(file, (t) => YAML.parse(t));
export function readJsonl(file: string): any[] {
  return readCached(file, (t) => t.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } })) ?? [];
}

export function ls(dir: string): string[] {
  try { return fs.readdirSync(dir).sort(); } catch { return []; }
}
export const exists = (p: string) => fs.existsSync(p);
export const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** Natural sort: v2 < v10, r2 < r10. */
export const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** `mode`: 0o600 for what only this person should read (commands, transcripts). */
export function writeJsonAtomic(file: string, data: unknown, mode?: number) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode });
  fs.renameSync(tmp, file);
}

/** Resolve rel under root; null if it escapes (.., absolute, symlink out). */
export function safeJoin(root: string, rel: string): string | null {
  if (rel.includes("\0")) return null;
  const base = path.resolve(root);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  try {
    const real = fs.realpathSync(full);
    const realBase = fs.realpathSync(base);
    if (real !== realBase && !real.startsWith(realBase + path.sep)) return null;
  } catch { /* not found: caller handles */ }
  return full;
}

export const STATE_ORDER = ["missing", "redo", "pending", "approved"] as const;
export function worst<T extends string>(states: T[], fallback: T): T {
  if (!states.length) return fallback;
  return [...states].sort((a, b) => STATE_ORDER.indexOf(a as any) - STATE_ORDER.indexOf(b as any))[0];
}
export const now = () => new Date().toISOString();

/** A `time` value from a meta / sidecar file as an ISO instant (no zone = this machine's local time); undefined when it is not a date. */
export function isoTime(v: unknown): string | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString(); // unquoted YAML timestamps
  if (typeof v !== "string" || !v.trim()) return undefined;
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? `${v.trim()}T00:00` : v); // a bare date is local midnight too, not UTC
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}
/** Distinct times, oldest first, to the minute (frames of one generation collapse to one entry). */
export function timeList(times: (string | undefined)[]): string[] {
  return [...new Set(times.filter(Boolean).map((t) => `${t!.slice(0, 16)}:00.000Z`))].sort();
}
/** Item time fields: `time` = newest generation, `times` = every generation of its files (date filters match any of them). */
export function timeFields(times: (string | undefined)[]): { time?: string; times?: string[] } {
  const ts = times.filter(Boolean) as string[]; if (!ts.length) return {};
  return { time: ts.sort().at(-1), times: timeList(ts) };
}
