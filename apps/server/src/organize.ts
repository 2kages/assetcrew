import fs from "node:fs";
import path from "node:path";
import type {
  DsItem, OrgDomain, OrgFields, OrgLintDomain, OrgOrigin, OrgSuggestion, ReviewState, UiCandidate, UiComponent, UiVariant,
} from "../../../packages/schema/src/index.ts";
import type { ProjectConfig } from "./config.ts";
import { resolveProjectFile } from "./files.ts";
import { isoTime, readYaml, timeFields } from "./util.ts";

/**
 * Organisation of assets (docs/organize.md): category → feature → item, states and candidates of one item, tags.
 * Pure helpers: Studio calls them on what the adapter read, so every adapter gets the same behaviour.
 *
 * Layers, lowest first (a higher layer overrides a field it sets):
 *   path   layout tokens ({category} {feature} {tag} {state} {candidate}), set by the adapter
 *   rule   `adapterConfig.organize.rules` in project.yaml (the mapping)
 *   game   catalog file (`<base>/catalog.yaml|json`) and sidecars next to the asset (`<file>.meta.json`, `entity.json`, audio `meta.json`)
 *   studio the overlay (`org` in overlay.json), set from the UI or over HTTP
 */

/** What one layer says about one item. `null` clears a field set by a lower layer. */
export interface OrgEntry {
  category?: string | null;
  feature?: string | null;
  tags?: string[] | null;
  /** UI: id of the item this one belongs to (merge); "" = not merged (overrides a lower layer's merge) */
  item?: string;
  /** UI: candidate label when merged as a candidate */
  candidate?: string;
  /** UI: state label when merged as a state */
  state?: string;
  archived?: boolean;
  /** UI items: picked candidate */
  pick?: string | null;
}
export interface OrgRule extends OrgEntry {
  /** glob on the item id (`*` inside one segment, `**` across) */
  match?: string;
  /** glob on the item path (first file) */
  path?: string;
  domain?: OrgDomain;
}
export type WordValue = string | { category?: string; feature?: string; tags?: string[] };
export interface OrgConfig {
  rules?: OrgRule[];
  /** extra words for the suggester: word (group, name or folder token) → category, or {category, feature, tags} */
  words?: Record<string, WordValue>;
  /** extra model tokens ("pixart"): names that differ only by one of them are candidates of one item */
  models?: string[];
  /** extra state words in the game's language ("sel" → selected) */
  states?: Record<string, string> | string[];
  /** catalog files (repo-relative); default `<layout base>/catalog.yaml` and `.json` */
  catalog?: string | string[];
}
export interface Catalog {
  ui: Record<string, OrgEntry>; entity: Record<string, OrgEntry>; audio: Record<string, OrgEntry>;
  /** audio id → its whole entry as written: what the sound is for (`names`, `description`, `image`, `entity`), checked where it is used */
  about: Record<string, Record<string, unknown>>;
}

export const UI_CATEGORIES = ["screen", "component", "icon", "background", "font", "fx"] as const;

// ---- words -------------------------------------------------------------------
const CATEGORY_WORDS: Record<string, string> = Object.fromEntries(Object.entries({
  icon: "icon icons ic ico glyph emblem symbol symbols sym pictogram",
  component: "button buttons btn frame frames panel panels popup popups dialog modal bar bars tab tabs slot slots cell cells card cards banner banners ribbon pill pills chip chips toggle slider checkbox tooltip window box border divider progress meter gauge badge badges plate plates nameplate cursor",
  screen: "screen screens mockup mockups scr wireframe wireframes",
  background: "bg bgs background backgrounds backdrop backdrops wallpaper",
  font: "font fonts typeface bitmapfont",
  fx: "fx vfx effect effects particle particles sparkle",
}).flatMap(([cat, ws]) => ws.split(" ").map((w) => [w, cat])));
const MODEL_WORDS = new Set(["gpt", "nb", "nano", "banana", "mj", "midjourney", "sd", "sdxl", "flux", "imagen", "gemini", "grok", "dalle", "seedream", "ideogram", "recraft", "firefly", "qwen", "hidream", "kling", "runway"]);
const STATE_WORDS: Record<string, string> = {
  normal: "normal", default: "normal", idle: "normal", pressed: "pressed", press: "pressed", hover: "hover", over: "hover", focus: "focused", focused: "focused",
  disabled: "disabled", inactive: "disabled", selected: "selected", active: "active", checked: "checked", unchecked: "unchecked", locked: "locked", unlocked: "unlocked",
  highlight: "highlighted", highlighted: "highlighted",
};
const TRY_RE = /^(?:v|r|try|alt|take|opt|option)\d*$/i;
const EXPLORATION_DIRS = new Set(["research", "explore", "exploration", "explorations", "concept", "concepts", "draft", "drafts", "wip", "sketch", "sketches", "mockup", "mockups", "ideas", "prototype", "prototypes", "scratch"]);
const SHIPPED_DIRS = new Set(["assets", "public", "res", "resources", "runtime", "static", "release", "shipping"]);

export const nameTokens = (s: string) => s.toLowerCase().split(/[-_.\s]+/).filter(Boolean);
const isModel = (t: string, extra: Set<string>) => extra.has(t) || MODEL_WORDS.has(t.replace(/\d+$/, "")) && t.replace(/\d+$/, "").length > 0;

/** Model token in a label or file name ("chest_gpt" → "gpt"), for the `model:` facet. */
export function modelOf(label: string, extra: string[] = []): string | undefined {
  const ex = new Set(extra.map((x) => x.toLowerCase()));
  return nameTokens(label).find((t) => isModel(t, ex));
}

/** Remove one token (and the separator before it, or after it when first) from a name, keeping the other separators. */
function dropToken(name: string, token: string): string {
  const parts = name.split(/([-_.])/); // tokens at even indexes, separators at odd
  const i = parts.findIndex((p, k) => k % 2 === 0 && p.toLowerCase() === token);
  if (i < 0) return name;
  if (i > 0) parts.splice(i - 1, 2); else parts.splice(0, 2);
  return parts.join("");
}

// ---- globs (bounded, see CLAUDE.md §4) -----------------------------------------
const globCache = new Map<string, RegExp | null>();
export function globRe(glob: string): RegExp | null {
  if (globCache.has(glob)) return globCache.get(glob)!;
  let re: RegExp | null = null;
  // bounded like layout patterns: at most 8 wildcards, 2 per folder name (CLAUDE.md §4)
  if (glob.length <= 200 && (glob.match(/\*+/g) ?? []).length <= 8 && glob.split("/").every((seg) => (seg.match(/\*+/g) ?? []).length <= 2)) {
    const src = glob.split(/(\*\*|\*)/).map((p) => (p === "**" ? ".*" : p === "*" ? "[^/]*" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("");
    re = new RegExp(`^${src}$`, "i");
  }
  globCache.set(glob, re);
  return re;
}
const MAX_SUBJECT = 300;
const globTest = (glob: string | undefined, s: string | undefined) => { if (!glob) return true; if (!s || s.length > MAX_SUBJECT) return false; return !!globRe(glob)?.test(s); };

// ---- config / catalog ------------------------------------------------------------
export const orgConfig = (cfg: ProjectConfig): OrgConfig => (cfg.adapterConfig?.organize ?? {}) as OrgConfig;

/** Catalog files of a project (repo-relative). */
export function catalogFiles(cfg: ProjectConfig): string[] {
  const c = orgConfig(cfg).catalog;
  if (c) return Array.isArray(c) ? c : [c];
  const base = cfg.adapter === "native" ? String(cfg.adapterConfig?.layout?.base ?? "asset-studio").replace(/^\.\/?|\/$/g, "") : "asset-studio";
  return ["catalog.yaml", "catalog.json"].map((f) => (base && base !== "." ? `${base}/${f}` : f));
}

const asEntry = (v: any): OrgEntry | undefined => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: OrgEntry = {};
  for (const k of ["category", "feature", "item", "candidate", "state"] as const) if (typeof v[k] === "string") (out as any)[k] = v[k];
  if (Array.isArray(v.tags)) out.tags = v.tags.filter((t: unknown) => typeof t === "string");
  return out;
};
/** Read the catalog index file(s) written in the game repo by the agents that generated the assets. */
export function readCatalog(cfg: ProjectConfig): Catalog {
  const out: Catalog = { ui: {}, entity: {}, audio: {}, about: {} };
  for (const rel of catalogFiles(cfg)) {
    const r = resolveProjectFile(cfg, rel); if ("status" in r) continue;
    const y = readYaml<any>(r.file); if (!y || typeof y !== "object") continue;
    for (const [k, d] of [["ui", "ui"], ["entities", "entity"], ["entity", "entity"], ["audio", "audio"]] as const) {
      const sec = y[k]; if (!sec || typeof sec !== "object") continue;
      for (const [id, v] of Object.entries(sec)) {
        const e = asEntry(v); if (!e) continue;
        out[d][id] = { ...out[d][id], ...e };
        if (d === "audio") out.about[id] = { ...out.about[id], ...(v as object) };
      }
    }
  }
  return out;
}

/**
 * Sidecar of a UI item in the game repo: `<file>.meta.json` next to one of its files, or `<folder>.meta.json` next to the
 * folder named like the item (`ui/button/primary.meta.json` for `ui/button/primary/pressed.png`). First found wins.
 */
export function readSidecar(cfg: ProjectConfig, files: string[], itemName: string): OrgEntry | undefined {
  const tries: string[] = [];
  for (const rel of files) {
    tries.push(rel.replace(/\.[^./]+$/, "") + ".meta.json");
    const parts = rel.split("/");
    for (let i = parts.length - 2; i >= Math.max(0, parts.length - 3); i--) if (parts[i] === itemName) tries.push(parts.slice(0, i + 1).join("/") + ".meta.json");
  }
  for (const t of [...new Set(tries)]) {
    const r = resolveProjectFile(cfg, t); if ("status" in r) continue;
    const e = asEntry(readYaml<any>(r.file)); if (e) return e;
  }
  return undefined;
}

/** A metadata file (json / yaml) read as an organisation entry: audio `<item>/meta.json`. */
export function readMeta(cfg: ProjectConfig, rel: string): OrgEntry | undefined {
  const r = resolveProjectFile(cfg, rel); if ("status" in r) return undefined;
  return asEntry(readYaml<any>(r.file));
}

/**
 * When each file was generated: the `time` of its sidecar (`<file>.meta.json`, `<item folder>.meta.json`) or of the
 * `meta.json` / `round.json` in its folder, else the file's modification time (copies and checkouts reset that one).
 */
export function genTimes(cfg: ProjectConfig, rels: string[], itemName?: string): string[] {
  const out: string[] = [];
  for (const rel of rels) {
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const tries = [rel.replace(/\.[^./]+$/, "") + ".meta.json"];
    if (itemName) { const parts = rel.split("/"); for (let i = parts.length - 2; i >= Math.max(0, parts.length - 3); i--) if (parts[i] === itemName) tries.push(parts.slice(0, i + 1).join("/") + ".meta.json"); }
    for (const f of ["meta.json", "round.json"]) tries.push(dir ? `${dir}/${f}` : f);
    let t: string | undefined;
    for (const m of tries) { const r = resolveProjectFile(cfg, m); if ("status" in r) continue; t = isoTime(readYaml<any>(r.file)?.time); if (t) break; }
    if (!t) { const r = resolveProjectFile(cfg, rel); if (!("status" in r)) try { t = fs.statSync(r.file).mtime.toISOString(); } catch { /* gone */ } }
    if (t) out.push(t);
  }
  return out;
}

// ---- layering --------------------------------------------------------------------
export interface Layered extends OrgFields { item?: string; candidate?: string; state?: string; archived?: boolean; pick?: string | null }

const subst = (v: string, vars: Record<string, string>) => v.replace(/\{(group|name|id|kind)\}/g, (_, k) => vars[k] ?? "");

/** Apply one layer to an item's classification. Lower layers' tags are unioned; the studio layer replaces them. */
export function applyLayer(cur: Layered, e: OrgEntry | undefined, origin: OrgOrigin, vars: Record<string, string> = {}): Layered {
  if (!e) return cur;
  const out: Layered = { ...cur, orgFrom: { ...cur.orgFrom } };
  for (const k of ["category", "feature"] as const) {
    const v = e[k]; if (v === undefined) continue;
    if (v === null || v === "") { delete out[k]; delete out.orgFrom![k]; } else { out[k] = subst(v, vars); out.orgFrom![k] = origin; }
  }
  if (e.tags !== undefined) {
    if (e.tags === null) { delete out.tags; delete out.orgFrom!.tags; }
    else {
      const tags = e.tags.map((t) => subst(t, vars)).filter(Boolean);
      out.tags = origin === "studio" ? [...new Set(tags)] : [...new Set([...(out.tags ?? []), ...tags])];
      if (!out.tags.length) { delete out.tags; delete out.orgFrom!.tags; } else out.orgFrom!.tags = origin;
    }
  }
  if (e.item !== undefined) { if (e.item) { out.item = subst(e.item, vars); out.orgFrom!.item = origin; } else { delete out.item; delete out.orgFrom!.item; } }
  if (e.candidate !== undefined) out.candidate = e.candidate;
  if (e.state !== undefined) out.state = e.state;
  if (e.archived !== undefined) out.archived = e.archived;
  if (e.pick !== undefined) out.pick = e.pick;
  if (out.orgFrom && !Object.keys(out.orgFrom).length) delete out.orgFrom;
  return out;
}

export interface LayerCtx { domain: OrgDomain; rules: OrgRule[]; catalog: Catalog; studio: Record<string, OrgEntry> }
/** path (already on `base`) → rules → game (catalog, then the sidecar) → studio. */
export function classify(base: OrgFields, id: string, itemPath: string | undefined, ctx: LayerCtx, sidecar?: OrgEntry, extraVars: Record<string, string> = {}): Layered {
  const vars = { id, group: id.includes("/") ? id.split("/")[0] : "", name: id.split("/").slice(1).join("/") || id, ...extraVars };
  // only the classification fields of the base (an item's review `state` is not a visual state)
  let cur: Layered = { category: base.category, feature: base.feature, tags: base.tags, orgFrom: base.orgFrom };
  for (const r of ctx.rules) {
    if ((r.domain ?? "ui") !== ctx.domain) continue;
    if (!r.match && !r.path) continue;
    if (!globTest(r.match, id) || !globTest(r.path, itemPath)) continue;
    cur = applyLayer(cur, r, "rule", vars);
  }
  cur = applyLayer(cur, ctx.catalog[ctx.domain][id], "game", vars);
  cur = applyLayer(cur, sidecar, "game", vars);
  return applyLayer(cur, ctx.studio[id], "studio", vars);
}

// ---- UI items: merge members, candidates, picks ------------------------------------
export interface UiIn extends UiComponent { _item?: string; _candidate?: string; _state?: string; _pick?: string | null }

/** Group components whose `item` names another id into that item: their files become candidates (or states) of it. */
export function mergeUi(comps: UiIn[], studioState: Record<string, { state?: ReviewState; note?: string }>, models: string[] = []): UiComponent[] {
  const byId = new Map(comps.map((c) => [c.id, c]));
  const members = new Map<string, UiIn[]>();
  for (const c of comps) {
    const into = c._item;
    if (!into || into === c.id || byId.get(into)?._item) continue; // no chains: an item that is itself merged keeps its members out
    members.set(into, [...(members.get(into) ?? []), c]);
  }
  const out: UiComponent[] = [];
  for (const c of comps) {
    if (c._item && c._item !== c.id && members.get(c._item)?.includes(c)) continue; // shown inside its item
    out.push(finishItem(c, members.get(c.id) ?? [], models));
  }
  for (const [into, ms] of members) {
    if (byId.has(into)) continue;
    const g = into.includes("/") ? into.split("/")[0] : ms[0].group; const name = into.split("/").slice(1).join("/") || into;
    const first = ms[0];
    const own = studioState[into];
    const derived: ReviewState = ms.every((m) => m.state === "approved") ? "approved" : ms.some((m) => m.variants.length) ? "pending" : "missing";
    const virtual: UiIn = {
      id: into, group: g, names: { en: titleCase(name) }, state: own?.state ?? derived, ...(own?.note !== undefined ? { note: own.note } : {}),
      variants: [], path: first.path, source: first.source,
      category: first.category, feature: first.feature, tags: first.tags, orgFrom: first.orgFrom ? { ...first.orgFrom } : undefined,
      _pick: first._pick,
    };
    out.push(finishItem(virtual, ms, models));
  }
  return out;
}

function finishItem(c: UiIn, ms: UiIn[], models: string[]): UiComponent {
  const { _item: _i, _candidate: _c, _state: _s, _pick, ...base } = c;
  let variants: UiVariant[] = c.variants.map((v) => ({ ...v }));
  if (ms.length) {
    const asCand = ms.some((m) => !m._state);
    // the item's own files form one candidate next to the merged ones (named after the item) when members join as candidates
    // the item's own file is its normal state once other states join it
    if (ms.some((m) => m._state)) variants = variants.map((v) => (v.state ? v : { ...v, state: "normal", ...(v.id === "default" ? { id: "normal" } : {}) }));
    if (asCand && variants.length) variants = variants.map((v) => ({ ...v, candidate: v.candidate ?? c.id.split("/").pop()!, id: v.candidate ? v.id : `${c.id.split("/").pop()}/${v.id}` }));
    for (const m of ms) {
      const label = m._state ? undefined : (m._candidate || m.id.split("/").pop()!);
      // a member with one candidate of its own (one source folder) is one candidate here; with several, each keeps its own under the label
      const several = new Set(m.variants.map((v) => v.candidate).filter(Boolean)).size > 1;
      for (const v of m.variants) {
        const st = m._state ?? v.state;
        const cand = label ? (several && v.candidate ? `${label}·${v.candidate}` : label) : v.candidate;
        const vid = [cand, st ?? (m.variants.length > 1 ? v.id : undefined)].filter(Boolean).join("/") || m.id.split("/").pop()!;
        variants.push({ ...v, id: uniq(vid, variants), ...(st ? { state: st } : {}), ...(cand ? { candidate: cand } : {}) });
      }
    }
    base.members = ms.map((m) => m.id);
    base.tags = [...new Set([...(c.tags ?? []), ...ms.flatMap((m) => m.tags ?? [])])];
    if (!base.tags.length) delete base.tags;
    base.category ??= ms.find((m) => m.category)?.category; base.feature ??= ms.find((m) => m.feature)?.feature;
    Object.assign(base, timeFields([c.time, ...(c.times ?? []), ...ms.flatMap((m) => [m.time, ...(m.times ?? [])])]));
  }
  let ids = [...new Set(variants.map((v) => v.candidate).filter(Boolean) as string[])];
  // files without a candidate next to candidates (the first file, then tries in folders) are one candidate of their own
  if (ids.length && variants.some((v) => !v.candidate)) {
    const single = variants.filter((v) => !v.candidate).length === 1;
    variants = variants.map((v) => (v.candidate ? v : { ...v, candidate: ORIGINAL, id: single ? ORIGINAL : `${ORIGINAL}/${v.id}` }));
    ids = [ORIGINAL, ...ids];
  }
  const out: UiComponent = { ...base, variants };
  if (ids.length > 1) {
    out.candidates = ids.map((id): UiCandidate => {
      const from = ms.find((m) => !m._state && (m._candidate || m.id.split("/").pop()) === id.split("·")[0])?.id;
      const model = modelOf(id, models);
      return { id, ...(model ? { model } : {}), ...(from ? { from } : {}) };
    });
    if (_pick && ids.includes(_pick)) out.pick = _pick;
  }
  return out;
}
/** Candidate id of an item's files that carry none, once other candidates exist. */
export const ORIGINAL = "original";
const uniq = (id: string, vs: UiVariant[]) => { let x = id; let n = 2; while (vs.some((v) => v.id === x)) x = `${id}-${n++}`; return x; };
export const titleCase = (s: string) => { const w = s.replace(/[_-]+/g, " ").trim(); return w.charAt(0).toUpperCase() + w.slice(1); };

/** Files of an item the game should import: the picked candidate's, or all when there is only one candidate. undefined = needs a pick. */
export function filesToShip(c: UiComponent): UiVariant[] | undefined {
  if (!c.candidates || c.candidates.length < 2) return c.variants;
  if (!c.pick) return undefined;
  return c.variants.filter((v) => v.candidate === c.pick);
}

// ---- suggestions ---------------------------------------------------------------
export interface SuggestItem { id: string; group?: string; name: string; path?: string; category?: string; feature?: string; tags?: string[]; merged?: boolean; spec?: DsItem; kind?: string }
export interface SuggestCtx { cfg: OrgConfig; specs?: Map<string, DsItem>; dismissed?: Set<string> }

const wordOf = (cfg: OrgConfig, w: string): { category?: string; feature?: string; tags?: string[] } | undefined => {
  const own = cfg.words?.[w] ?? cfg.words?.[w.toLowerCase()];
  if (own !== undefined) return typeof own === "string" ? { category: own } : own;
  const c = CATEGORY_WORDS[w.toLowerCase()];
  return c ? { category: c } : undefined;
};
const stateWords = (cfg: OrgConfig): Record<string, string> => {
  const s = cfg.states; if (!s) return STATE_WORDS;
  return { ...STATE_WORDS, ...(Array.isArray(s) ? Object.fromEntries(s.map((x) => [x, x])) : s) };
};

/** Look-alike groups: names equal once a model / try / state token is removed. */
export function lookAlikes(items: SuggestItem[], cfg: OrgConfig, specs?: Map<string, DsItem>) {
  const models = new Set((cfg.models ?? []).map((x) => x.toLowerCase()));
  const states = stateWords(cfg);
  const ids = new Set(items.map((i) => i.id));
  const out: { into: string; reason: "model" | "try" | "state"; labels: Record<string, string>; ids: string[] }[] = [];
  const taken = new Set<string>();
  const bucket = (reason: "model" | "try" | "state", token: (t: string, i: SuggestItem) => string | undefined, needBase: boolean) => {
    const groups = new Map<string, { id: string; label: string }[]>();
    for (const it of items) {
      if (taken.has(it.id) || it.merged) continue;
      const toks = nameTokens(it.name);
      const hit = (reason === "state" ? [toks.at(-1)!] : reason === "try" ? [toks.at(-1)!] : toks).find((t) => t && token(t, it));
      if (!hit || toks.length < 2) continue;
      const base = dropToken(it.name, hit);
      if (!base || base === it.name) continue;
      const into = it.group ? `${it.group}/${base}` : base;
      groups.set(into, [...(groups.get(into) ?? []), { id: it.id, label: reason === "state" ? token(hit, it)! : hit }]);
    }
    for (const [into, ms] of groups) {
      const exists = ids.has(into) || !!specs?.has(into);
      if (needBase && !exists) continue;
      if (!exists && ms.length < 2) continue;
      if (new Set(ms.map((m) => m.label)).size < ms.length) continue; // two members with one label: not a clean set of options
      out.push({ into, reason, labels: Object.fromEntries(ms.map((m) => [m.id, m.label])), ids: ms.map((m) => m.id) });
      for (const m of ms) taken.add(m.id);
    }
  };
  bucket("model", (t) => (isModel(t, models) ? t : undefined), false);
  bucket("try", (t) => (TRY_RE.test(t) && /\d|alt/.test(t) ? t : undefined), false);
  bucket("state", (t, it) => {
    const s = states[t]; if (!s) return undefined;
    return s;
  }, true);
  return out;
}

/** Suggestions for one domain. Pure: reads nothing, writes nothing. */
export function suggest(domain: OrgDomain, items: SuggestItem[], ctx: SuggestCtx): OrgSuggestion[] {
  const out: OrgSuggestion[] = [];
  const cfg = ctx.cfg;
  // merges first (UI only): a member of a suggested merge gets no classify suggestion of its own
  const inMerge = new Set<string>();
  if (domain === "ui") for (const g of lookAlikes(items, cfg, ctx.specs)) {
    const id = `merge:ui:${g.into}`;
    if (ctx.dismissed?.has(id)) continue;
    g.ids.forEach((x) => inMerge.add(x));
    out.push({ id, domain, type: "merge", ids: g.ids, into: g.into, as: g.reason === "state" ? "state" : "candidate", labels: g.labels,
      reasons: [{ code: g.reason, detail: [...new Set(Object.values(g.labels))].join(", ") }] });
  }
  // shared id prefix → feature (entities / audio), only when 2+ items share it
  const prefixCount = new Map<string, number>();
  if (domain !== "ui") for (const it of items) { const p = nameTokens(it.name)[0]; if (p && nameTokens(it.name).length > 1) prefixCount.set(p, (prefixCount.get(p) ?? 0) + 1); }
  for (const it of items) {
    if (inMerge.has(it.id) || it.merged) continue;
    const id = `classify:${domain}:${it.id}`;
    if (ctx.dismissed?.has(id)) continue;
    const set: NonNullable<OrgSuggestion["set"]> = {}; const reasons: OrgSuggestion["reasons"] = [];
    const segs = (it.path ?? "").split("/").slice(0, -1);
    if (domain === "ui") {
      const g = it.group ? wordOf(cfg, it.group) : undefined;
      if (!it.category) {
        const spec = it.spec ?? ctx.specs?.get(it.id);
        const specCat = spec?.tags?.find((t) => t.startsWith("category:"))?.slice(9);
        let hit: { category?: string; feature?: string; tags?: string[] } | undefined; let word = "";
        if (spec) { hit = { category: specCat ?? "component" }; reasons.push({ code: "spec", detail: spec.id }); }
        else {
          for (const w of [it.group ?? "", ...nameTokens(it.name), it.name, ...segs.flatMap(nameTokens)]) { const h = w ? wordOf(cfg, w) : undefined; if (h?.category) { hit = h; word = w; break; } }
          if (hit) reasons.push({ code: "word", detail: word });
        }
        if (hit?.category) set.category = hit.category;
        if (hit?.feature && !it.feature) { set.feature = hit.feature; }
        if (hit?.tags?.length) set.tags = hit.tags.filter((t) => !(it.tags ?? []).includes(t));
      }
      if (!it.feature && !set.feature) {
        if (g?.feature) { set.feature = g.feature; reasons.push({ code: "group", detail: it.group }); }
        else if (it.group && !g?.category) { set.feature = kebab(it.group); reasons.push({ code: "group", detail: it.group }); }
        else if ((set.category ?? it.category) === "screen" && it.name) {
          set.feature = kebab(dropModels(it.name, cfg)); reasons.push({ code: "screen-name", detail: it.name });
        }
      }
    } else if (!it.feature) {
      const p = nameTokens(it.name)[0];
      if (p && (prefixCount.get(p) ?? 0) >= 2) { set.feature = p; reasons.push({ code: "group", detail: p }); }
    }
    if (!(it.tags ?? []).some((t) => t.startsWith("source:"))) {
      const dir = segs.find((s) => EXPLORATION_DIRS.has(s.toLowerCase())) ?? segs.find((s) => SHIPPED_DIRS.has(s.toLowerCase()));
      if (dir) { const v = EXPLORATION_DIRS.has(dir.toLowerCase()) ? "source:exploration" : "source:shipped"; set.tags = [...(set.tags ?? []), v]; reasons.push({ code: "path-source", detail: dir }); }
    }
    if (!set.tags?.length) delete set.tags;
    if (!Object.keys(set).length) continue;
    out.push({ id, domain, type: "classify", ids: [it.id], set, reasons });
  }
  return out;
}
export const kebab = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const dropModels = (name: string, cfg: OrgConfig) => { const ex = new Set((cfg.models ?? []).map((x) => x.toLowerCase())); let n = name; for (const t of nameTokens(name)) if (isModel(t, ex)) n = dropToken(n, t); return n; };

// ---- lint ----------------------------------------------------------------------
const BAD_ID = (id: string) => /[A-Z\s]/.test(id) || id.split("/").some((seg) => seg.includes("-") && seg.includes("_"));
/** Nothing for the agent to fix in this domain. */
export const lintOk = (d: OrgLintDomain) => !d.unclassified.length && !d.duplicates.length && !d.badIds.length && !d.undescribed?.length;
export function lintDomain(domain: OrgDomain, items: (SuggestItem & { members?: number })[], cfg: OrgConfig, suggestions: number, specs?: Map<string, DsItem>): OrgLintDomain {
  const live = items;
  const byCategory: Record<string, number> = {}; const byFeature: Record<string, number> = {};
  const unclassified: string[] = [];
  for (const it of live) {
    const cat = domain === "ui" ? it.category : it.kind ?? it.category;
    if (cat) byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    if (it.feature) byFeature[it.feature] = (byFeature[it.feature] ?? 0) + 1;
    if (!cat || !it.feature) unclassified.push(it.id);
  }
  const dup: OrgLintDomain["duplicates"] = lookAlikes(live, cfg, specs).map((g) => ({ key: g.into, ids: g.ids, reason: g.reason }));
  // same name in two groups of the same category and feature (icon/heart and ic/heart, both shop icons)
  if (domain === "ui") {
    const seen = new Map<string, string[]>();
    for (const it of live) if (it.group && it.category) { const k = `${it.category}:${it.feature ?? ""}:${it.name.toLowerCase()}`; seen.set(k, [...(seen.get(k) ?? []), it.id]); }
    for (const [k, ids] of seen) if (ids.length > 1) dup.push({ key: k, ids, reason: "same-name" });
  }
  return {
    total: live.length, classified: live.length - unclassified.length, unclassified, byCategory, byFeature, duplicates: dup,
    badIds: live.filter((i) => BAD_ID(i.id)).map((i) => i.id), merged: live.filter((i) => (i.members ?? 0) > 0).length, suggestions,
  };
}
