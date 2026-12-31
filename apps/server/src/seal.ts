import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { StaleApproval } from "../../../packages/schema/src/index.ts";
import type { Approved } from "../../../packages/schema/src/redo.ts";
import type { ProjectConfig } from "./config.ts";
import { designDir } from "./design.ts";

/**
 * What an approval covers (docs/contract.md "What an approval covers"): the exact files, with size, times and a hash of
 * the whole content. Checking is one stat per file. The times only say when to read a file again: a git clone or a copied
 * data folder changes every time and no content, so they never decide anything by themselves.
 */

/** What an item ships now: its files (studio paths, in order) and, for an animation, how they play. */
export interface Ship { paths: string[]; play?: string }

/** Absolute path of a studio path. The files come from the adapter or the overlay, not from a request. */
const fileAt = (cfg: ProjectConfig, p: string) =>
  p.startsWith("~overlay/") ? path.join(cfg.dataDir, p.slice(9)) : p.startsWith("~design/") ? path.join(designDir(cfg), p.slice(8)) : path.join(cfg.root, p);

/** ctime too: a copy that keeps the old mtime (utimes, `cp -p`) still changes it. */
interface Stat { size: number; mtime: number; ctime: number; ino: number }
const statOf = (file: string): Stat | undefined => { try { const s = fs.statSync(file); return s.isFile() ? { size: s.size, mtime: s.mtimeMs, ctime: s.ctimeMs, ino: s.ino } : undefined; } catch { return undefined; } };
const keyOf = (s: Stat) => `${s.size} ${s.mtime} ${s.ctime} ${s.ino}`;
const short = (text: string) => crypto.createHash("sha1").update(text).digest("hex").slice(0, 12);

const PART = 4 << 20;
const hashes = new Map<string, { key: string; hash: string }>();
/** Hash of the whole content, read in parts (a video or a model can be large) and again only when the file's times change. */
function hashOf(file: string, s: Stat): string {
  const key = keyOf(s); const hit = hashes.get(file); if (hit?.key === key) return hit.hash;
  const h = crypto.createHash("sha1"); const fd = fs.openSync(file, "r");
  try { const buf = Buffer.allocUnsafe(Math.min(PART, s.size + 1)); for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
  const hash = h.digest("hex").slice(0, 16); hashes.set(file, { key, hash }); return hash;
}
const print = (s: Stat, hash: string) => `${s.size} ${s.mtime} ${hash} ${s.ctime}`;
const hashIn = (p: string) => p.split(" ")[2] ?? "";

function printOf(file: string): string {
  const s = statOf(file); if (!s) return "";
  try { return print(s, hashOf(file, s)); } catch { return ""; }
}
/** Record the files as they are now. */
export const seal = (cfg: ProjectConfig, ship: Ship): Approved =>
  ({ files: Object.fromEntries(ship.paths.map((p) => [p, printOf(fileAt(cfg, p))])), ...(ship.play ? { play: ship.play } : {}) });

/** Short id of a file as it is on the disk now, from its size and times (no reading): the page gets it and sends it back with an approval. "" = no such file. */
export const fileRev = (cfg: ProjectConfig, p: string): string => { const s = statOf(fileAt(cfg, p)); return s ? short(keyOf(s)) : ""; };
/** The same for several files and how they play. */
export const shipRev = (cfg: ProjectConfig, ship: Ship): string => short(JSON.stringify([ship.paths.map((p) => fileRev(cfg, p)), ship.play ?? ""]));

/** Record what a version that was looked at is: its first file, by name and content. */
export const firstFile = (cfg: ProjectConfig, p: string): string => `${printOf(fileAt(cfg, p))} ${path.posix.basename(p)}`;
/** The version now has other content under the same file name than in `known[id]`. Another first file (one was added or taken out) says nothing. */
export function isOther(cfg: ProjectConfig, known: Record<string, string>, id: string, p: string): boolean {
  const [size, mtime, hash, ctime, ...name] = known[id].split(" "); const file = fileAt(cfg, p); const s = statOf(file);
  if (!s || !hash || name.join(" ") !== path.posix.basename(p)) return false;
  if (s.size !== Number(size)) return true;
  if (s.mtime === Number(mtime) && s.ctime === Number(ctime)) return false;
  try { if (hashOf(file, s) !== hash) return true; } catch { return false; }
  known[id] = `${print(s, hash)} ${name.join(" ")}`; return false; // as in `staleness`: not read again
}

/** The same files under other folders (the asset folder moved): same names and same content, one to one and in order. */
function movedTo(cfg: ProjectConfig, ok: Approved, paths: string[]): Record<string, string> | undefined {
  const was = Object.entries(ok.files); if (was.length !== paths.length) return undefined;
  const files: Record<string, string> = {};
  for (const [i, p] of paths.entries()) {
    const [old, print] = was[i]; if (path.posix.basename(old) !== path.posix.basename(p)) return undefined;
    const now = printOf(fileAt(cfg, p)); if (!hashIn(now) || hashIn(now) !== hashIn(print)) return undefined;
    files[p] = now;
  }
  return files;
}

/** Why `ship` is not what was approved; undefined = it is. */
export function staleness(cfg: ProjectConfig, ok: Approved, ship: Ship): StaleApproval | undefined {
  const now = new Set(ship.paths);
  const differ = [...ship.paths.filter((p) => !(p in ok.files)), ...Object.keys(ok.files).filter((p) => !now.has(p))];
  if (differ.length) {
    const moved = movedTo(cfg, ok, ship.paths); if (!moved) return { why: "files", files: differ };
    ok.files = moved; // the next write of the overlay keeps the new paths; until then the old ones lead here again
  }
  const edited = Object.keys(ok.files).filter((p) => {
    const file = fileAt(cfg, p); const s = statOf(file); const [size, mtime, hash, ctime] = ok.files[p].split(" ");
    if (!s || !hash) return !!s !== !!hash;
    if (s.size !== Number(size)) return true;
    if (s.mtime === Number(mtime) && s.ctime === Number(ctime)) return false;
    try { if (hashOf(file, s) !== hash) return true; } catch { return true; }
    ok.files[p] = print(s, hash); // same content: the next write of the overlay keeps the new times, so it is not read again
    return false;
  });
  if (edited.length) return { why: "content", files: edited };
  return ok.play !== undefined && ship.play !== ok.play ? { why: "playback", files: [] } : undefined;
}

/** Short id of the approved content: it changes when the same version is approved again with other files, so an importer knows to import it again. Folders do not count: moving the assets changes nothing. */
export const revision = (ok: Approved) => short(JSON.stringify([Object.entries(ok.files).map(([p, v]) => [path.posix.basename(p), hashIn(v)]).sort(), ok.play ?? ""]));
