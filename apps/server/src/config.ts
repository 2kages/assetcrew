import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { KindDef, ProjectInfo } from "../../../packages/schema/src/index.ts";
import type { ProjectConfig } from "../../../packages/plugin-sdk/src/types.ts";
import { EXAMPLES_DIR, expandHome, isStudioData, ls, onDisk, within, DATA_DIR } from "./util.ts";

export type { ProjectConfig } from "../../../packages/plugin-sdk/src/types.ts";

/** Projects imported from the studio UI live here (one `<id>/project.yaml` each); `examples/` holds the hand-written ones. */
export const REGISTRY_DIR = process.env.ASSETCREW_REGISTRY || path.join(DATA_DIR, "projects");

const title = (id: string) => id.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
const isMap = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const namesOf = (names: unknown, id: string) => (typeof names === "string" && names ? { en: names } : isMap(names) && (names.en || names.vi) ? { ...names, en: String(names.en ?? names.vi) } : { en: title(id) });
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/**
 * Kinds are written by hand or by an agent, so a field may be left out. Every reader (adapters, overview, CLI, web) counts on
 * all of them: fill the gaps here, once. An entry without an id is left out.
 */
export function normalizeKinds(kinds: unknown): KindDef[] {
  return list(kinds).flatMap((raw): KindDef[] => {
    const k: Record<string, any> = isMap(raw) ? raw : { id: raw };
    if ((typeof k.id !== "string" && typeof k.id !== "number") || k.id === "") return [];
    const id = String(k.id), audio = k.page === "audio" || k.representation === "audio";
    const representation = k.representation ?? (audio ? "audio" : k.page ? "image" : "frames");
    return [{
      ...k, id, names: namesOf(k.names, id), representation,
      stages: Array.isArray(k.stages) ? k.stages.map(String) : audio ? ["audio"] : representation === "glb" ? ["concept", "model"] : ["concept"],
      cardFields: list(k.cardFields).map(String),
      animSlots: list(k.animSlots).flatMap((s) => {
        const a: Record<string, any> = isMap(s) ? s : { id: s };
        return a.id === undefined || a.id === null || a.id === "" ? [] : [{ ...a, id: String(a.id), names: namesOf(a.names, String(a.id)) }];
      }),
    }];
  });
}

export function projectFromYaml(y: any, file: string, dataRoot = DATA_DIR): ProjectConfig | undefined {
  if (!y?.id || !y?.root) return undefined;
  return {
    id: y.id,
    names: y.names ?? { en: y.id },
    adapter: y.adapter ?? "native",
    // a relative root is relative to the project.yaml (examples/demo keeps its game next to its config)
    root: path.resolve(path.dirname(file), expandHome(y.root)),
    readOnly: y.readOnly ?? true,
    kinds: normalizeKinds(y.kinds),
    paseo: y.paseo,
    adapterConfig: y.adapterConfig ?? {},
    skills: y.skills,
    importState: y.importState,
    dataDir: path.join(dataRoot, y.id),
    file,
  };
}

/** A registered project that cannot open: listed with its reason, never served. `root` is empty when the file does not tell it. */
export type BrokenProject = Pick<ProjectInfo, "id" | "names" | "adapter" | "root"> & { why: NonNullable<ProjectInfo["unavailableWhy"]>; reason: string };
/** The projects that can be opened, by id, and those whose project.yaml cannot be used. */
export type Projects = Map<string, ProjectConfig> & { broken?: BrokenProject[] };

/** Why a project whose game folder is not there cannot open, and what to do. */
export const noRoot = (cfg: ProjectConfig): BrokenProject => ({ id: cfg.id, names: cfg.names, adapter: cfg.adapter, root: cfg.root, why: "root",
  reason: `the game folder ${cfg.root} was not found. If it was moved or renamed, correct \`root\` in ${cfg.file ?? "its project.yaml"}` });

export function loadProjects(registryDir = REGISTRY_DIR): Projects {
  const out = new Map<string, ProjectConfig>(); const bad: BrokenProject[] = [];
  for (const dir of [EXAMPLES_DIR, registryDir]) for (const d of ls(dir)) {
    const file = path.join(dir, d, "project.yaml");
    let y: any, error: string | undefined;
    try { y = YAML.parse(fs.readFileSync(file, "utf8")); }
    catch (e: any) {
      if (e?.code === "ENOENT" || e?.code === "ENOTDIR") continue; // not a project folder
      const at = e?.linePos?.[0]; const what = String(e?.message ?? e).split("\n")[0].replace(/( at line \d+, column \d+)?:?$/, "");
      error = at ? `${file} is not valid YAML, line ${at.line}, column ${at.col}: ${what}` : `${file} cannot be read: ${what}`;
    }
    const m = isMap(y) ? y : {}; const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    const fail = (reason: string) => { bad.push({ id: text(m.id) ?? d, names: namesOf(m.names, text(m.id) ?? d), adapter: text(m.adapter) ?? "native", root: text(m.root) ? path.resolve(path.dirname(file), expandHome(m.root)) : "", why: "config", reason }); };
    if (typeof m.id === "number") m.id = String(m.id);
    const lacks = ["id", "root"].filter((k) => !text(m[k]));
    if (error || lacks.length) { fail(error ?? `${file} needs ${lacks.map((k) => `\`${k}\``).join(" and ")} (text)`); continue; }
    const cfg = projectFromYaml(m, file)!;
    const twin = out.get(cfg.id); if (twin) { fail(`the id "${cfg.id}" in ${file} is already used by ${twin.file}`); continue; }
    // registered before the rule existed, or by hand: the studio's own state is never a game
    if (isStudioData(cfg.root) || within(onDisk(DATA_DIR), onDisk(cfg.root))) { fail(`the root ${cfg.root} in ${file} is, or holds, AssetCrew's data folder`); continue; }
    out.set(cfg.id, cfg);
  }
  // every entry of the list needs an id of its own
  const ids = new Set(out.keys());
  for (const b of bad) { while (ids.has(b.id)) b.id += "-broken"; ids.add(b.id); }
  return Object.assign(out, { broken: bad });
}
