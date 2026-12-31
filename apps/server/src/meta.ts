import fs from "node:fs";
import path from "node:path";
import type { MetaWarning, OrgDomain } from "../../../packages/schema/src/index.ts";
import { indexLayout, normalizeLayout } from "./adapters/native.ts";
import type { ProjectConfig } from "./config.ts";
import { readJson, readYaml } from "./util.ts";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown) => (typeof v === "string" ? undefined : "is not a text");
const RULES: Record<string, (v: unknown) => string | undefined> = {
  model: text, prompt: text, note: text, time: text, clip: text,
  cost: (v) => (finite(v) && v >= 0 ? undefined : "is not a number of US dollars, 0 or more (nothing known: leave it out)"),
  seconds: (v) => (finite(v) && v >= 0 ? undefined : "is not a number, 0 or more"),
  fps: (v) => (finite(v) && v > 0 ? undefined : "is not a number above 0"),
  loop: (v) => (typeof v === "boolean" ? undefined : "is not true or false"),
  // slightly outside 0-1 is fine: a trimmed picture can have its feet point outside the box
  anchor: (v) => (!Array.isArray(v) || v.length !== 2 || !v.every(finite) ? "is not two numbers [x, y]"
    : v.some((n) => n > 2) ? "looks like pixels: divide x by the frame width and y by the frame height" : undefined),
};
const MADE = ["model", "prompt", "note", "time", "cost"];
const PLAYS = [...MADE, "fps", "anchor", "loop", "clip"];

/** What is wrong with the given fields of one metadata object. A field that is absent or null is fine. */
export function checkMeta(meta: unknown, fields: string[]): { field: string; problem: string }[] {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return [{ field: "", problem: "is not a readable JSON object, so the studio skips it" }];
  return fields.flatMap((field) => {
    const v = (meta as Record<string, unknown>)[field]; const problem = v === undefined || v === null ? undefined : RULES[field](v);
    return problem ? [{ field, problem }] : [];
  });
}

/** Metadata files of a `native` project with values that cannot be meant (`assetcrew lint`). Only reports: what the adapter reads stays as written, because an approval covers it. */
export function metaWarnings(cfg: ProjectConfig): MetaWarning[] {
  if (cfg.adapter !== "native") return [];
  const layout = normalizeLayout(cfg.adapterConfig?.layout);
  const files = new Map<string, { fields: string[]; domain?: OrgDomain }>();
  const add = (rel: string, fields: string[], domain?: OrgDomain) => { if (!files.has(rel) && fs.existsSync(path.join(cfg.root, rel))) files.set(rel, { fields, domain }); };
  for (const m of indexLayout(cfg.root, layout, { onlyPrefixes: true }).matches) {
    const rel = path.posix.join(layout.base, m.rel); const dir = path.posix.dirname(rel); const sidecar = rel.replace(/\.[^./]+$/, "") + ".meta.json";
    if (m.rule === "conceptMeta") add(rel, MADE, "entity");
    else if (m.rule === "animMeta") add(rel, PLAYS, "entity");
    else if (m.rule === "audio") add(`${dir}/meta.json`, MADE, "audio");
    else if (m.rule === "map") add(sidecar, MADE);
    else if (m.rule === "ui") for (const f of [sidecar, `${dir}.meta.json`, `${path.posix.dirname(dir)}.meta.json`]) add(f, MADE, "ui");
  }
  return [...files].flatMap(([rel, { fields, domain }]) => {
    const file = path.join(cfg.root, rel); const meta = domain === "ui" ? readYaml(file) : readJson(file);
    const found = checkMeta(meta, fields);
    if (domain === "audio" && meta?.takes && typeof meta.takes === "object") for (const [id, take] of Object.entries(meta.takes))
      found.push(...checkMeta(take, ["model", "cost", "seconds"]).map((x) => ({ ...x, field: ["takes", id, x.field].filter(Boolean).join(".") })));
    return found.map((x) => ({ path: rel, ...(domain ? { domain } : {}), ...x }));
  });
}
