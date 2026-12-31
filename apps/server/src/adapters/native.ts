import fs from "node:fs";
import path from "node:path";
import type {
  AnimSlot, AudioItem, ConceptRound, EntityDetail, KindDef, MapItem, OrgFields, Provenance, ReviewState, UiComponent, UiKit, UiToken, VersionInfo,
} from "../../../../packages/schema/src/index.ts";
import { readChecks } from "../checks.ts";
import type { ProjectConfig } from "../config.ts";
import { flattenTokens } from "../design.ts";
import { isoTime, natural, readJson, timeFields } from "../util.ts";
import type { RawSummary, StorageAdapter, AdapterUiKit } from "./types.ts";

/**
 * `native` adapter: the game's assets are found by path patterns (docs/import.md). The standard layout is DEFAULT_LAYOUT;
 * a game that stores files elsewhere only needs a different `layout` (data, written by hand or by the import agent), never code.
 *
 * Pattern syntax (matched against paths relative to `base`):
 *   {name}  one path segment part (no "/"), captured: id, kind, round, key, slot, version, frame, take, group, name, file, variant,
 *           and the organisation tokens category, feature, tag, state, candidate (docs/organize.md)
 *   {entity} the `entity` pattern pasted in place
 *   {img} png|webp|jpg|jpeg · {audio} ogg|mp3|wav|m4a · {video} mp4|webm · {media} img + video + glb
 *   *  any characters inside one segment · ** any number of segments
 */
export interface Layout {
  base: string;
  entity: string;
  entityMeta: string | string[];
  concept: string | string[];
  conceptMeta: string | string[];
  anim: string | string[];
  animMeta: string | string[];
  model: string | string[];
  audio: string | string[];
  map: string | string[];
  ui: string | string[];
  tokens: string | string[];
  /** the game's own design-system file (docs/design-system.md) */
  design: string | string[];
  /** captured {kind} value → kind id ("chars" → "hero"); audio kinds map to sound | music | voice */
  kindMap?: Record<string, string>;
  /** kind of entities whose kind is neither in entity.json nor captured */
  defaultKind?: string;
}

export const DEFAULT_LAYOUT: Layout = {
  base: "asset-studio",
  entity: "entities/{id}",
  entityMeta: "{entity}/entity.json",
  concept: "{entity}/concept/r{round}/{key}.{img}",
  conceptMeta: "{entity}/concept/r{round}/round.json",
  anim: "{entity}/anim/{slot}/{version}/{frame}.{media}",
  animMeta: "{entity}/anim/{slot}/{version}/meta.json",
  model: "{entity}/model/{file}.glb",
  audio: "audio/{kind}/{id}/{version}/{take}.{audio}",
  map: "maps/{id}.{img}",
  // one file per item; a folder of state files; a folder of candidates, each a folder of state files (docs/organize.md)
  ui: ["ui/{group}/{name}.{img}", "ui/{group}/{name}/{state}.{img}", "ui/{group}/{name}/{candidate}/{state}.{img}"],
  tokens: "ui/tokens.json",
  design: ["design/design-system.yaml", "design/design-system.json"],
};
export const LAYOUT_KEYS = ["entityMeta", "concept", "conceptMeta", "anim", "animMeta", "model", "audio", "map", "ui", "tokens", "design"] as const;
type Rule = (typeof LAYOUT_KEYS)[number];

const EXT = { img: "png|webp|jpe?g", audio: "ogg|mp3|wav|m4a", video: "mp4|webm" } as const;
export const ASSET_RE = new RegExp(`\\.(${EXT.img}|${EXT.audio}|${EXT.video}|glb|gltf|gif)$`, "i");
const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", "dist", "build", "target", ".venv", "venv", "__pycache__", ".next", ".cache", "DerivedData", "Pods"]);
export const MAX_FILES = 60_000;
const VARS = new Set(["id", "kind", "round", "key", "slot", "version", "frame", "take", "group", "name", "file", "variant", "category", "feature", "tag", "state", "candidate"]);

export class LayoutError extends Error {}
const MAX_WILDCARDS = 8;
const MAX_PATH = 400; // longer paths are never matched (bounds regex work per file)
const MAX_PER_SEGMENT = 2;
const MAX_SEGMENT = 120; // paths with a longer folder / file name are never matched

const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Compile one pattern to a RegExp with named groups. Throws LayoutError on unknown tokens, duplicate captures, or escapes. */
export function compilePattern(pattern: string, entity: string): RegExp {
  let p = pattern.replaceAll("{entity}", entity);
  if (p.startsWith("/") || p.split("/").includes("..")) throw new LayoutError(`pattern must stay inside the base: ${pattern}`);
  if (p.length > 300) throw new LayoutError(`pattern too long: ${pattern.slice(0, 60)}…`);
  // ReDoS guard: wildcards must be separated by literal text, and a pattern has at most MAX_WILDCARDS of them
  const toks = p.match(/\{[^}]*\}|\*\*\/?|\*/g) ?? [];
  const wild = toks.filter((t) => !(t.slice(1, -1) in EXT) && t !== "{media}");
  if (wild.length > MAX_WILDCARDS) throw new LayoutError(`too many wildcards (max ${MAX_WILDCARDS}) in ${pattern}`);
  if (/(\{[^}]*\}|\*)(\{[^}]*\}|\*)/.test(p.replace(/\*\*\/?/g, "*"))) throw new LayoutError(`two wildcards next to each other in ${pattern}: put literal text between them`);
  if ((p.match(/\*\*/g) ?? []).length > 1) throw new LayoutError(`only one ** per pattern: ${pattern}`);
  // wildcards cannot cross "/", so capping them per segment (and segment length at match time) bounds the backtracking per segment to O(n²)
  for (const segm of p.split("/")) {
    if (segm === "**") continue; // "(?:.*/)?": whole folders, checked by the one-** rule
    const isWild = (t: string) => t === "*" || (t !== "{media}" && !(t.slice(1, -1) in EXT)); // fixed extension lists are not wildcards
    const n = (segm.match(/\{[^}]*\}|\*/g) ?? []).filter(isWild).length;
    if (n > MAX_PER_SEGMENT) throw new LayoutError(`at most ${MAX_PER_SEGMENT} wildcards per folder / file name in ${pattern}`);
  }
  const seen = new Set<string>(); let re = "";
  for (let i = 0; i < p.length;) {
    const c = p[i];
    if (c === "{") {
      const end = p.indexOf("}", i); if (end < 0) throw new LayoutError(`unclosed { in ${pattern}`);
      const name = p.slice(i + 1, end); i = end + 1;
      if (name in EXT) { re += `(?:${EXT[name as keyof typeof EXT]})`; continue; }
      if (name === "media") { re += `(?:${EXT.img}|${EXT.video}|glb)`; continue; }
      if (!VARS.has(name)) throw new LayoutError(`unknown token {${name}} in ${pattern}`);
      if (seen.has(name)) throw new LayoutError(`{${name}} appears twice in ${pattern}`);
      seen.add(name); re += `(?<${name}>[^/]+?)`; continue;
    }
    if (c === "*") {
      if (p[i + 1] === "*") { re += p[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += p[i + 2] === "/" ? 3 : 2; } else { re += "[^/]*"; i++; }
      continue;
    }
    re += c.replace(/[.+?^$()|[\]\\]/g, "\\$&"); i++;
  }
  return new RegExp(`^${re}$`, "i");
}

/** Literal directory prefix of a pattern (walk only there). */
const prefixOf = (pattern: string, entity: string) => {
  const p = pattern.replaceAll("{entity}", entity); const segs = p.split("/"); const out: string[] = [];
  for (const s of segs.slice(0, -1)) { if (/[{*]/.test(s)) break; out.push(s); }
  return out.join("/");
};

/** Folders to watch for new files: the literal prefixes of the layout patterns under the base. Never the repo root. */
export function layoutWatchDirs(layout: Layout): string[] {
  const prefixes = [...new Set(LAYOUT_KEYS.flatMap((k) => list(layout[k])).map((p) => prefixOf(p, layout.entity)))].sort();
  const roots = prefixes.filter((p, i) => !prefixes.slice(0, i).some((q) => q === "" || p.startsWith(q + "/")));
  return roots.map((p) => [layout.base === "." ? "" : layout.base, p].filter(Boolean).join("/")).filter((d) => d !== "");
}

export function normalizeLayout(l: Partial<Layout> | undefined): Layout {
  const out = { ...DEFAULT_LAYOUT, ...(l ?? {}) } as Layout;
  out.base = (out.base ?? ".").replace(/^\.\/?|\/$/g, "") || ".";
  if (out.base.startsWith("/") || out.base.split("/").includes("..")) throw new LayoutError("base must be a path inside the repo");
  if (typeof out.entity !== "string" || !out.entity.includes("{id}")) throw new LayoutError("entity must be a pattern with {id}");
  for (const k of LAYOUT_KEYS) for (const p of list(out[k])) {
    if (typeof p !== "string") throw new LayoutError(`${k}: patterns must be strings`);
    compilePattern(p, out.entity);
  }
  compilePattern(out.entity, out.entity);
  return out;
}

export interface Match { rule: Rule; rel: string; v: Record<string, string> }
export interface LayoutIndex { matches: Match[]; files: string[]; assetFiles: number; unmatched: string[]; truncated: boolean }

/** Walk the base (only the literal prefixes of the patterns when `onlyPrefixes`) and match every file. */
export function indexLayout(root: string, layout: Layout, opts: { onlyPrefixes?: boolean } = {}): LayoutIndex {
  const baseAbs = layout.base === "." ? root : path.join(root, layout.base);
  const rules = LAYOUT_KEYS.flatMap((rule) => list(layout[rule]).map((p) => ({ rule, re: compilePattern(p, layout.entity), prefix: prefixOf(p, layout.entity) })));
  const files: string[] = []; let truncated = false;
  const walk = (rel: string, depth: number) => {
    if (files.length >= MAX_FILES) { truncated = true; return; }
    let ents: fs.Dirent[]; try { ents = fs.readdirSync(rel ? path.join(baseAbs, rel) : baseAbs, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => natural(a.name, b.name));
    for (const e of ents) {
      if (e.name.startsWith(".") || files.length >= MAX_FILES) { if (files.length >= MAX_FILES) truncated = true; continue; }
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && depth < 14) walk(r, depth + 1); }
      else if (e.isFile()) files.push(r);
    }
  };
  if (opts.onlyPrefixes) {
    const prefixes = [...new Set(rules.map((r) => r.prefix))].sort();
    const roots = prefixes.filter((p, i) => !prefixes.slice(0, i).some((q) => q === "" || p.startsWith(q + "/")));
    for (const p of roots) walk(p, p ? p.split("/").length : 0);
  } else walk("", 0);
  const matches: Match[] = []; const unmatched: string[] = []; let assetFiles = 0;
  for (const rel of files) {
    const isAsset = ASSET_RE.test(rel); if (isAsset) assetFiles++;
    let hit = false;
    const matchable = rel.length <= MAX_PATH && rel.split("/").every((x) => x.length <= MAX_SEGMENT);
    for (const r of rules) {
      const m = matchable ? r.re.exec(rel) : null; if (!m) continue;
      matches.push({ rule: r.rule, rel, v: { ...(m.groups ?? {}) } }); hit = true; break;
    }
    if (!hit && isAsset) unmatched.push(rel);
  }
  return { matches, files, assetFiles, unmatched, truncated };
}

// ---------------------------------------------------------------------------------------------------------------------

const AUDIO_KINDS: Record<string, AudioItem["kind"]> = { sound: "sound", sounds: "sound", sfx: "sound", music: "music", bgm: "music", voice: "voice", voices: "voice", vo: "voice" };
const titleCase = (s: string) => s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Classification read by the adapter: layout tokens (origin "path"), then the item's own metadata file (`entity.json`: origin "game"). */
function orgOf(tok: Record<string, string>, meta?: any): OrgFields {
  const out: OrgFields = {}; const from: NonNullable<OrgFields["orgFrom"]> = {};
  if (tok.category) { out.category = tok.category; from.category = "path"; }
  if (tok.feature) { out.feature = tok.feature; from.feature = "path"; }
  if (tok.tag) { out.tags = [tok.tag]; from.tags = "path"; }
  if (meta && typeof meta === "object") {
    if (typeof meta.category === "string" && meta.category) { out.category = meta.category; from.category = "game"; }
    if (typeof meta.feature === "string" && meta.feature) { out.feature = meta.feature; from.feature = "game"; }
    if (Array.isArray(meta.tags)) { const t = meta.tags.filter((x: unknown) => typeof x === "string"); if (t.length) { out.tags = [...new Set([...(out.tags ?? []), ...t])]; from.tags = "game"; } }
  }
  if (Object.keys(from).length) out.orgFrom = from;
  return out;
}
const stripExt = (f: string) => f.replace(/\.[^./]+$/, "");
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** model / cost / prompt / note / time of a meta.json or sidecar (unknown keys and wrong types dropped). */
function provenance(m: any): Provenance {
  if (!m || typeof m !== "object") return {};
  const out: Provenance = {};
  const model = str(m.model), cost = num(m.cost), prompt = str(m.prompt), note = str(m.note), time = str(m.time);
  if (model) out.model = model; if (cost !== undefined) out.cost = cost; if (prompt) out.prompt = prompt; if (note) out.note = note; if (time) out.time = time;
  return out;
}
const ext = (f: string) => (/\.([^./]+)$/.exec(f)?.[1] ?? "").toLowerCase();

interface EntityAcc { id: string; kind: string; meta?: any; metaRel?: string; dir: string; org: Record<string, string>;
  concept: Map<number, { files: Match[]; meta?: any; dir: string }>; anim: Map<string, Map<string, { files: Match[]; meta?: any; dir: string }>>; model: string[] }

/** Build entity / audio / map / ui maps from an index. Pure: used by the adapter and by the import report. */
export function buildCatalog(root: string, layout: Layout, idx: LayoutIndex) {
  const baseRel = (rel: string) => (layout.base === "." ? rel : `${layout.base}/${rel}`);
  const kindMap = layout.kindMap ?? {};
  const entities = new Map<string, EntityAcc>();
  const ent = (m: Match): EntityAcc | undefined => {
    const id = m.v.id; if (!id) return undefined;
    let e = entities.get(id);
    if (!e) {
      const dirRe = compilePattern(layout.entity, layout.entity);
      const segs = m.rel.split("/"); let dir = "";
      for (let i = 1; i <= segs.length; i++) { const d = segs.slice(0, i).join("/"); if (dirRe.test(d)) { dir = d; break; } }
      e = { id, kind: "", dir: baseRel(dir || path.posix.dirname(m.rel)), concept: new Map(), anim: new Map(), model: [], org: {} };
      entities.set(id, e);
    }
    if (m.v.kind && !e.kind) e.kind = kindMap[m.v.kind] ?? m.v.kind;
    for (const k of ["category", "feature", "tag"]) if (m.v[k] && !e.org[k]) e.org[k] = m.v[k];
    return e;
  };
  const audio = new Map<string, { id: string; kind: AudioItem["kind"]; category?: string; takes: Match[]; org: Record<string, string> }>();
  const maps = new Map<string, Match[]>(); const ui = new Map<string, Match[]>(); let tokens: string | undefined; let design: string | undefined;
  for (const m of idx.matches) {
    switch (m.rule) {
      case "entityMeta": { const e = ent(m); if (e) { e.metaRel = baseRel(m.rel); e.meta = readJson(path.join(root, e.metaRel)); } break; }
      case "concept": case "conceptMeta": {
        const e = ent(m); if (!e) break;
        const n = Number(m.v.round ?? 1); const round = Number.isFinite(n) ? n : 1;
        const r = e.concept.get(round) ?? { files: [], dir: baseRel(path.posix.dirname(m.rel)) }; e.concept.set(round, r);
        if (m.rule === "concept") r.files.push(m); else r.meta = readJson(path.join(root, baseRel(m.rel)));
        break;
      }
      case "anim": case "animMeta": {
        const e = ent(m); if (!e || !m.v.slot) break;
        const slot = e.anim.get(m.v.slot) ?? new Map(); e.anim.set(m.v.slot, slot);
        const vid = m.v.version ?? "v01";
        const v = slot.get(vid) ?? { files: [], dir: baseRel(path.posix.dirname(m.rel)) }; slot.set(vid, v);
        if (m.rule === "anim") v.files.push(m); else v.meta = readJson(path.join(root, baseRel(m.rel)));
        break;
      }
      case "model": { const e = ent(m); if (e) e.model.push(baseRel(m.rel)); break; }
      case "audio": {
        const raw = (m.v.kind ?? "sound").toLowerCase(); const mapped = kindMap[raw] ?? raw;
        const kind = AUDIO_KINDS[mapped] ?? "sound";
        const id = m.v.id ?? stripExt(path.posix.basename(m.rel));
        const key = `${kind}:${id}`;
        const a = audio.get(key) ?? { id, kind, category: AUDIO_KINDS[mapped] ? undefined : raw, takes: [], org: {} }; audio.set(key, a);
        for (const k of ["category", "feature", "tag"]) if (m.v[k] && !a.org[k]) a.org[k] = m.v[k];
        a.takes.push(m); break;
      }
      case "map": { const id = m.v.id ?? stripExt(path.posix.basename(m.rel)); maps.set(id, [...(maps.get(id) ?? []), m]); break; }
      case "ui": { const g = m.v.group ?? "ui"; const id = `${g}/${m.v.name ?? stripExt(path.posix.basename(m.rel))}`; ui.set(id, [...(ui.get(id) ?? []), m]); break; }
      case "tokens": tokens = baseRel(m.rel); break;
      case "design": design ??= baseRel(m.rel); break;
    }
  }
  for (const e of entities.values()) {
    const k = e.meta?.kind; e.kind = (typeof k === "string" && k) || e.kind || layout.defaultKind || "asset";
  }
  return { entities, audio, maps, ui, tokens, design, baseRel };
}
export type Catalog = ReturnType<typeof buildCatalog>;

/** Kinds the catalog needs that the project does not declare yet (so a new game shows up without hand-written kinds). */
export function inferKinds(cat: Catalog, declared: KindDef[]): KindDef[] {
  const have = new Set(declared.map((k) => k.id)); const out: KindDef[] = [];
  const byKind = new Map<string, EntityAcc[]>();
  for (const e of cat.entities.values()) byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e]);
  for (const [kind, es] of byKind) {
    if (have.has(kind)) continue;
    const anyModel = es.some((e) => e.model.length); const slots = [...new Set(es.flatMap((e) => [...e.anim.keys()]))].sort(natural);
    const anyVideoOnly = es.every((e) => [...e.anim.values()].every((s) => [...s.values()].every((v) => v.files.every((f) => /\.(mp4|webm)$/i.test(f.rel)))));
    out.push({ id: kind, names: { en: titleCase(kind) }, icon: "▫️", representation: anyModel && !slots.length ? "glb" : slots.length && !anyVideoOnly ? "frames" : "image",
      stages: ["concept", ...(anyModel ? ["model"] : []), ...(slots.length ? ["animation"] : [])], cardFields: [],
      animSlots: slots.map((s) => ({ id: s, names: { en: titleCase(s) } })) });
  }
  const page = (id: string, names: KindDef["names"], icon: string, p: KindDef["page"], rep: KindDef["representation"]) => {
    if (!have.has(id) && !declared.some((k) => k.page === p && p !== "audio")) out.push({ id, names, icon, page: p, representation: rep, stages: rep === "audio" ? ["audio"] : ["concept"], cardFields: [], animSlots: [] });
  };
  page("sound", { en: "Sound effects", vi: "Âm thanh" }, "🔊", "audio", "audio");
  page("music", { en: "Music", vi: "Nhạc" }, "🎵", "audio", "audio");
  if ([...cat.audio.values()].some((a) => a.kind === "voice")) page("voice", { en: "Voice", vi: "Giọng nói" }, "🗣️", "audio", "audio");
  page("map", { en: "Maps", vi: "Bản đồ" }, "🗺️", "maps", "image");
  page("ui", { en: "Game UI", vi: "UI game" }, "🎛️", "ui", "image");
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------

export function nativeAdapter(cfg: ProjectConfig): StorageAdapter {
  const layout = normalizeLayout(cfg.adapterConfig?.layout);
  const pid = cfg.id; const root = cfg.root;
  const url = (rel: string) => `/files/${pid}/${rel.split("/").map(encodeURIComponent).join("/")}`;
  let cache: { at: number; cat: Catalog } | undefined;
  const cat = (): Catalog => {
    if (cache && Date.now() - cache.at < 3000) return cache.cat;
    const c = buildCatalog(root, layout, indexLayout(root, layout, { onlyPrefixes: true }));
    for (const k of inferKinds(c, cfg.kinds)) cfg.kinds.push(k); // new kinds appear without a restart
    // Every visual kind can be animated: "animation" is on by default (adds the "＋ Add animation" block), even if the yaml / agent mapping omitted it.
    for (const k of cfg.kinds) if (k.representation !== "audio" && k.page !== "audio" && !k.stages.includes("animation")) k.stages = [...k.stages, "animation"];
    cache = { at: Date.now(), cat: c }; return c;
  };
  cat();
  const kindDef = (id: string) => cfg.kinds.find((k) => k.id === id);

  const rounds = (e: EntityAcc): ConceptRound[] => [...e.concept].sort((a, b) => a[0] - b[0]).filter(([, r]) => r.files.length).map(([n, r]) => ({
    id: `r${n}`, round: n, path: r.dir, prompt: r.meta?.prompt, model: r.meta?.model, cost: num(r.meta?.cost), note: r.meta?.note, time: r.meta?.time,
    options: r.files.sort((a, b) => natural(a.rel, b.rel)).map((f) => {
      const rel = cache!.cat.baseRel(f.rel); return { key: f.v.key ?? stripExt(path.posix.basename(f.rel)), url: url(rel), path: rel };
    }),
  }));

  type VAcc = { files: Match[]; meta?: any; dir: string };
  const versions = (e: EntityAcc, slot: string): VersionInfo[] => [...(e.anim.get(slot) ?? new Map<string, VAcc>())].sort((a, b) => natural(a[0], b[0])).filter(([, v]) => v.files.length).map(([id, v]) => {
    const rels = v.files.map((f) => cache!.cat.baseRel(f.rel)).sort(natural);
    const kinds = new Set(rels.map(ext));
    const type: VersionInfo["media"]["type"] = kinds.has("glb") ? "glb" : kinds.has("mp4") || kinds.has("webm") ? "video" : rels.length > 1 ? "frames" : "image";
    const pickUrls = type === "glb" ? rels.filter((r) => ext(r) === "glb") : type === "video" ? rels.filter((r) => /^(mp4|webm)$/.test(ext(r))) : rels;
    const checks = readChecks(v.meta?.checks);
    return { id, model: v.meta?.model, note: v.meta?.note, time: v.meta?.time, cost: num(v.meta?.cost), path: v.dir, ...(checks ? { checks } : {}),
      media: { type, urls: pickUrls.map(url), fps: v.meta?.fps ?? (type === "frames" ? 12 : undefined), anchor: v.meta?.anchor,
        ...(typeof v.meta?.loop === "boolean" ? { loop: v.meta.loop } : {}) } };
  });

  const baseState = (has: boolean): ReviewState => (has ? "pending" : "missing");
  const conceptThumb = (id: string, pick: { round: number; key: string } | null) => {
    const e = cat().entities.get(id); if (!e) return undefined;
    const rs = rounds(e);
    const o = pick ? rs.find((r) => r.round === pick.round)?.options.find((x) => x.key === pick.key) : rs.at(-1)?.options[0];
    if (o) return o.url;
    const v = [...e.anim.keys()].flatMap((s) => versions(e, s)).find((x) => x.media.type !== "video");
    return v?.media.urls[0];
  };

  /** newest modification time of some files (repo-relative), for generations without a `time` in their meta */
  const newestMtime = (rels: string[]) => {
    let best = 0;
    for (const rel of rels) try { best = Math.max(best, fs.statSync(path.join(root, rel)).mtimeMs); } catch { /* gone */ }
    return best ? new Date(best).toISOString() : undefined;
  };
  /** one time per generation: each concept round and animation version (its meta `time`, else its newest file), each model file */
  const entityTimes = (e: EntityAcc) => {
    const rel = (f: Match) => cache!.cat.baseRel(f.rel);
    const groups = [...e.concept.values(), ...[...e.anim.values()].flatMap((vs) => [...vs.values()])].filter((g) => g.files.length);
    return [...groups.map((g) => isoTime(g.meta?.time) ?? newestMtime(g.files.map(rel))), ...e.model.map((m) => newestMtime([m]))];
  };

  function summary(e: EntityAcc): RawSummary {
    const def = kindDef(e.kind);
    const slotIds = [...new Set([...(def?.animSlots ?? []).map((s) => s.id), ...e.anim.keys()])];
    // An optional slot (the kind marks others `required`) that has no version yet does not make the stage "missing".
    const defSlots = def?.animSlots ?? []; const marksRequired = defSlots.some((s) => s.required);
    const counts = (s: string) => !!e.anim.get(s)?.size || !marksRequired || !!defSlots.find((d) => d.id === s)?.required;
    const slotStates = Object.fromEntries(slotIds.filter(counts).map((s) => [s, baseState(!!e.anim.get(s)?.size)]));
    const st: Record<string, ReviewState> = { concept: baseState(e.concept.size > 0), model: baseState(e.model.length > 0),
      animation: Object.keys(slotStates).length ? (Object.values(slotStates).includes("missing") ? "missing" : "pending") : "missing" };
    const want = def?.stages ?? ["concept"];
    const m = e.meta ?? {};
    return { id: e.id, kind: e.kind, names: m.names ?? { en: titleCase(e.id) }, group: m.group, level: m.level, upgradeOf: m.upgradeOf, parent: m.parent, ...orgOf(e.org, e.meta), ...timeFields(entityTimes(e)),
      thumb: conceptThumb(e.id, null), stages: Object.fromEntries(want.map((s) => [s, st[s] ?? "missing"])), path: e.dir, slotStates };
  }

  function detail(id: string): EntityDetail | undefined {
    const e = cat().entities.get(id); if (!e) return undefined;
    const { slotStates, ...sum } = summary(e);
    const def = kindDef(e.kind);
    const slotIds = Object.keys(slotStates);
    const slots: AnimSlot[] = slotIds.map((s) => {
      const d = def?.animSlots.find((x) => x.id === s); const vs = versions(e, s);
      return { ...(d ?? { id: s, names: { en: titleCase(s) } }), custom: d ? undefined : true, state: slotStates[s], pick: e.meta?.picks?.[s] ?? vs.at(-1)?.id, versions: vs };
    });
    const glb = e.model.find((r) => ext(r) === "glb");
    return { ...sum, fields: { ...(e.meta?.fields ?? {}) }, concept: { state: sum.stages.concept ?? "missing", rounds: rounds(e) },
      model: glb ? { state: "pending", media: { type: "glb", urls: [url(glb)] }, path: glb } : undefined, slots, children: [], family: [] };
  }

  function audio(): AudioItem[] {
    return [...cat().audio.values()].map((a) => {
      const versions = new Map<string, Provenance>();
      const takes = a.takes.sort((x, y) => natural(x.rel, y.rel)).map((t) => {
        const rel = cat().baseRel(t.rel); const id = t.v.take ?? stripExt(path.posix.basename(t.rel));
        // the version's meta.json (written by generators): version-level provenance, plus per-take model / cost / seconds
        const dir = path.posix.dirname(rel); const meta = readJson<any>(path.join(root, dir, "meta.json"));
        const tm = meta?.takes && typeof meta.takes === "object" ? meta.takes[id] : undefined;
        const vid = path.posix.basename(dir);
        if (meta && typeof meta === "object" && !versions.has(vid)) { const p = provenance(meta); if (Object.keys(p).length) versions.set(vid, { id: vid, ...p }); }
        const model = str(tm?.model) ?? str(meta?.model); const cost = num(tm?.cost); const seconds = num(tm?.seconds); const checks = readChecks(tm?.checks);
        return { id, url: url(rel), path: rel, ...(model ? { model } : {}), ...(cost !== undefined ? { cost } : {}), ...(seconds !== undefined ? { seconds } : {}), ...(checks ? { checks } : {}) };
      });
      return { id: a.id, kind: a.kind, category: a.category, ...orgOf(a.org), names: { en: titleCase(a.id) }, state: baseState(takes.length > 0), takes,
        ...(versions.size ? { versions: [...versions.values()] } : {}),
        path: takes[0] ? path.posix.dirname(path.posix.dirname(takes[0].path)) : "" };
    });
  }
  const maps = (): MapItem[] => [...cat().maps].map(([id, ms]) => {
    const rel = cat().baseRel(ms[0].rel);
    // optional sidecar next to the image: maps/<id>.meta.json {model, cost, prompt, note, time}
    const made = provenance(readJson<any>(path.join(root, rel.replace(/\.[^./]+$/, "") + ".meta.json")));
    return { id, names: { en: titleCase(id) }, state: "pending" as ReviewState, image: url(rel), thumb: url(rel), path: rel, ...(Object.keys(made).length ? { made } : {}) };
  });
  function ui(): AdapterUiKit {
    const c = cat();
    const components: UiComponent[] = [...c.ui].map(([id, ms]) => {
      const variants = ms.map((m) => {
        const rel = c.baseRel(m.rel); const { state, candidate } = m.v;
        const vid = state || candidate ? [candidate, state ?? m.v.variant].filter(Boolean).join("/") : m.v.variant ?? (ms.length > 1 ? stripExt(path.posix.basename(m.rel)) : "default");
        return { id: vid, url: url(rel), path: rel, ...(state ? { state } : {}), ...(candidate ? { candidate } : {}) };
      });
      // two files with one id (same candidate and state from two folders): keep both, numbered
      for (let i = 0; i < variants.length; i++) { let n = 2; const base = variants[i].id; while (variants.slice(0, i).some((v) => v.id === variants[i].id)) variants[i].id = `${base}-${n++}`; }
      const tok = Object.assign({}, ...ms.map((m) => Object.fromEntries(["category", "feature", "tag"].filter((k) => m.v[k]).map((k) => [k, m.v[k]]))).reverse());
      return { id, group: id.split("/")[0], names: { en: titleCase(id.split("/").slice(1).join("/")) }, state: "pending" as ReviewState, variants, path: variants[0].path, ...orgOf(tok) };
    });
    const raw = c.tokens ? readJson<any>(path.join(root, c.tokens)) : undefined;
    const tokens: UiToken[] = raw === undefined ? [] : flattenTokens(raw, c.tokens!);
    return { tokens, components };
  }

  return {
    entities: () => [...cat().entities.values()].map(summary), detail, audio, maps, ui, conceptThumb, designFile: () => cat().design,
    watchFiles: () => [], watchDirs: () => layoutWatchDirs(layout), changed: () => { cache = undefined; }, entityFiles: (id) => { const m = cat().entities.get(id)?.metaRel; return m ? [m] : []; },
  };
}
