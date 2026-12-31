// Where a paid call is logged, and what the line says. The studio sums every costs*.jsonl under the game root for its
// weekly spend, so the default file sits in the game's asset folder. One log only: two copies would count twice.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LAYOUT = ["entities", "audio", "maps", "ui", "design", "catalog.yaml"];

/** `<game root>/asset-studio` at or above `from`. It must look like the layout: a folder that only shares the name is skipped. */
function gameBase(from) {
  for (let d = path.resolve(from); d !== os.homedir() && d !== path.dirname(d); d = path.dirname(d)) {
    const base = path.join(d, "asset-studio");
    if (LAYOUT.some((f) => fs.existsSync(path.join(base, f)))) return base;
    if (fs.existsSync(path.join(d, ".git"))) return undefined;
  }
}

/** The explicit file (--costs, ASSETCREW_COST_LOG), else costs.jsonl in the game's asset folder, else in the work folder. */
export function costLogPath({ file, entityDir, out, cwd = process.cwd() }) {
  if (file) return file;
  const entities = entityDir && path.dirname(path.resolve(entityDir));
  const base = entities && path.basename(entities) === "entities" ? path.dirname(entities)
    : (entities && gameBase(entities)) ?? gameBase(out) ?? gameBase(cwd) ?? out;
  return path.join(base, "costs.jsonl");
}

/** True when the log already has the line of this paid call. */
export function isLogged(file, { at, model }) {
  if (!fs.existsSync(file)) return false;
  return fs.readFileSync(file, "utf8").split("\n").some((l) => { try { const r = JSON.parse(l); return r.at === at && r.model === model; } catch { return false; } });
}

/** Append {at, model, out, cost}. `out` is relative to the current folder, never absolute. */
export function logCost(file, { at, model, out, cost }) {
  const abs = path.resolve(out), rel = path.relative(process.cwd(), abs);
  const name = rel.startsWith("..") || path.isAbsolute(rel) ? path.join(path.basename(path.dirname(abs)), path.basename(abs)) : rel;
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at, model, out: name.split(path.sep).join("/"), cost }) + "\n");
}
