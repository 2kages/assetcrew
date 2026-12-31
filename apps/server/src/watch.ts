import fs from "node:fs";
import path from "node:path";
import { designDir } from "./design.ts";
import { catalogFiles } from "./organize.ts";
import type { Studio } from "./studio.ts";

const MAX_OPEN = 8; // entities whose files are watched at once (least recently opened is dropped)
const RECHECK_MS = 2000; // how often layout folders are checked for having appeared or gone (one stat each)

/**
 * Watch the few small files the adapter declares (never the 33 GB work tree) plus the state files (picks.json…) of entities
 * that were recently opened. Debounced → `files.changed` events (`detail.entity` tells which entity changed).
 */
export function startWatch(studio: Studio): () => void {
  const watchers = new Map<string, fs.FSWatcher>(); const timers = new Map<string, NodeJS.Timeout>();
  const open = new Map<string, string[]>(); // entity id → rel files (insertion order = recency)
  const watch = (rel: string, entity?: string) => {
    if (watchers.has(rel)) return;
    try {
      watchers.set(rel, fs.watch(path.join(studio.cfg.root, rel), () => {
        clearTimeout(timers.get(rel));
        timers.set(rel, setTimeout(() => (studio.adapter.changed?.(rel), studio.emitExternal({ at: new Date().toISOString(), by: "watch", action: "files.changed", ...(entity ? { entity } : {}), detail: { path: rel } })), 300));
      }));
    } catch { /* file absent: nothing to watch */ }
  };
  for (const rel of studio.adapter.watchFiles()) watch(rel);
  // asset folders (native layout prefixes): recursive, so a new animation version or concept round an agent writes shows up live
  const dirWatchers = new Map<string, fs.FSWatcher>(); const dirTimers = new Map<string, NodeJS.Timeout>();
  const absent = new Set<string>(); // layout folders that do not exist (yet): checked until they appear
  const abs = (dir: string) => path.join(studio.cfg.root, dir);
  const changed = (dir: string, rel: string) => {
    clearTimeout(dirTimers.get(dir));
    dirTimers.set(dir, setTimeout(() => {
      studio.adapter.changed?.(rel);
      studio.emitExternal({ at: new Date().toISOString(), by: "watch", action: "files.changed", detail: { path: rel } });
    }, 300));
  };
  const lost = (dir: string) => { dirWatchers.get(dir)?.close(); dirWatchers.delete(dir); absent.add(dir); };
  const watchDir = (dir: string): boolean => {
    if (!fs.existsSync(abs(dir))) { absent.add(dir); return false; }
    absent.delete(dir);
    try {
      const w = fs.watch(abs(dir), { recursive: true }, (_e, f) => {
        if (!fs.existsSync(abs(dir))) lost(dir); // folder removed: its watcher is dead, wait for a new one
        changed(dir, f ? `${dir}/${String(f).split(path.sep).join("/")}` : dir);
      });
      w.on("error", () => lost(dir));
      dirWatchers.set(dir, w); return true;
    } catch { return false; /* no recursive watch here: the page still updates on reload */ }
  };
  for (const dir of studio.adapter.watchDirs?.() ?? []) watchDir(dir);
  // the first sound / map / UI part of a game creates its folder: watch it from then on, and announce what it already holds
  // the catalog (categories, what each sound is for): one stat each, so it is seen when it is created or replaced by a rename too
  const stamp = (rel: string) => { try { const s = fs.statSync(abs(rel)); return `${s.mtimeMs}:${s.size}`; } catch { return ""; } };
  const catalogs = new Map(catalogFiles(studio.cfg).map((rel) => [rel, stamp(rel)]));
  const recheck = setInterval(() => {
    for (const [rel, was] of catalogs) { const is = stamp(rel); if (is !== was) { catalogs.set(rel, is); studio.catalogChanged(); changed(rel, rel); } }
    for (const dir of [...dirWatchers.keys()]) if (!fs.existsSync(abs(dir))) { lost(dir); changed(dir, dir); }
    for (const dir of [...absent]) if (watchDir(dir)) changed(dir, dir);
  }, RECHECK_MS);
  recheck.unref();
  // the studio design folder (agents write design-system.yaml, tokens.json and ui/<group>/<name>/*.png there): recursive, created if absent
  let design: fs.FSWatcher | undefined; let designTimer: NodeJS.Timeout | undefined;
  try {
    const dir = designDir(studio.cfg); fs.mkdirSync(dir, { recursive: true });
    design = fs.watch(dir, { recursive: true }, (_e, f) => {
      clearTimeout(designTimer);
      designTimer = setTimeout(() => studio.emitExternal({ at: new Date().toISOString(), by: "watch", action: "files.changed", detail: { path: `~design/${f ?? ""}` } }), 300);
    });
  } catch { /* no recursive watch on this platform: the page still updates on reload */ }
  const unwatch = (rel: string) => { watchers.get(rel)?.close(); watchers.delete(rel); clearTimeout(timers.get(rel)); timers.delete(rel); };
  studio.onOpen = (id) => {
    if (!studio.adapter.entityFiles) return;
    const hit = open.get(id); if (hit) { open.delete(id); open.set(id, hit); return; }
    const files = studio.adapter.entityFiles(id); open.set(id, files);
    for (const f of files) watch(f, id);
    if (open.size > MAX_OPEN) {
      const [oldId, oldFiles] = open.entries().next().value!; open.delete(oldId);
      const keep = new Set([...open.values()].flat()); for (const f of oldFiles) if (!keep.has(f)) unwatch(f);
    }
  };
  return () => { studio.onOpen = undefined; watchers.forEach((w) => w.close()); timers.forEach(clearTimeout); clearInterval(recheck); dirWatchers.forEach((w) => w.close()); dirTimers.forEach(clearTimeout); design?.close(); clearTimeout(designTimer); };
}
