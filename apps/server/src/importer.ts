import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import YAML from "yaml";
import type { ImportReport, KindDef, Names } from "../../../packages/schema/src/index.ts";
import type { AppCtx } from "./app.ts";
import { buildCatalog, indexLayout, LAYOUT_KEYS, LayoutError, normalizeLayout, type Layout } from "./adapters/native.ts";
import { normalizeKinds, projectFromYaml, REGISTRY_DIR, type ProjectConfig } from "./config.ts";
import { HttpError } from "./studio.ts";
import { DATA_DIR, HOME, STUDIO_ROOT, expandHome, now, onDisk, within } from "./util.ts";

export const COVERAGE_MIN = 0.9;
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const ENTITY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/;
const MAPPING_FILE = "layout.yaml";

export interface ImportOpts { registryDir?: string; sandboxDir?: string; dataRoot?: string }

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const title = (s: string) => s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Absolute real path of a game folder the studio may serve, or a 400 explaining why not. `data`: folders with the studio's
 * own state (plugin keys, chats), which can live outside the repo (ASSETCREW_DATA, the npm package).
 */
export function validateRoot(input: unknown, data: string[] = [DATA_DIR, REGISTRY_DIR]): string {
  if (typeof input !== "string" || !input.trim()) throw new HttpError(400, "root (folder path) required");
  const raw = expandHome(input.trim());
  if (!path.isAbsolute(raw)) throw new HttpError(400, "root must be an absolute path or start with ~/");
  let real: string;
  try { real = fs.realpathSync.native(raw); } catch { throw new HttpError(400, `folder not found: ${input}`); }
  if (!fs.statSync(real).isDirectory()) throw new HttpError(400, "root must be a folder");
  const home = onDisk(HOME); const studio = onDisk(STUDIO_ROOT);
  const inside = within;
  if (inside(home, real)) throw new HttpError(400, "root is the home folder or one of its parents; pick the game's own folder");
  if (inside(real, studio) || inside(studio, real)) throw new HttpError(400, "root must not contain or be inside the AssetCrew repo");
  if (data.map(onDisk).some((d) => inside(real, d) || inside(d, real))) throw new HttpError(400, "root must not contain or be inside AssetCrew's data folder");
  for (const p of [".config", ".ssh", ".gnupg", "Library", ".aws", ".claude", ".paseo"]) if (inside(real, path.join(home, p))) throw new HttpError(400, `root is inside ~/${p}`);
  return real;
}

/** Layout to use for a repo: its own asset-studio/project.yaml `layout`, else the standard one (base "asset-studio", or "." when the standard folders sit at the root). */
export function repoLayout(root: string): { layout: Layout; source: ImportReport["layoutSource"]; kinds?: KindDef[]; names?: Names } {
  const own = path.join(root, "asset-studio", "project.yaml");
  if (fs.existsSync(own)) {
    const y = YAML.parse(fs.readFileSync(own, "utf8")) ?? {};
    return { layout: normalizeLayout({ base: "asset-studio", ...(y.layout ?? {}) }), source: "repo", kinds: y.kinds, names: y.names };
  }
  const atRoot = !fs.existsSync(path.join(root, "asset-studio")) && fs.existsSync(path.join(root, "entities"));
  return { layout: normalizeLayout({ base: atRoot ? "." : "asset-studio" }), source: "standard" };
}

/** Check a folder against a layout. Read-only. */
export function detect(root: string, layout: Layout, source: ImportReport["layoutSource"]): ImportReport {
  const errors: string[] = [];
  const baseAbs = layout.base === "." ? root : path.join(root, layout.base);
  const baseOk = fs.existsSync(baseAbs) && fs.statSync(baseAbs).isDirectory();
  let idx: ReturnType<typeof indexLayout> = { matches: [], files: [], assetFiles: 0, unmatched: [], truncated: false };
  try { idx = indexLayout(root, layout); } catch (e) { if (e instanceof LayoutError) errors.push(e.message); else throw e; }
  // when the standard folder is missing, still count the repo's asset files so the report says what an agent must map
  let assetFiles = idx.assetFiles; let unmatched = idx.unmatched; let truncated = idx.truncated;
  if (!baseOk) { const all = indexLayout(root, { ...layout, base: "." }); assetFiles = all.assetFiles; unmatched = all.unmatched; truncated = all.truncated; }
  const cat = buildCatalog(root, layout, idx);
  const byKind: Record<string, number> = {};
  for (const e of cat.entities.values()) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  const matchedAssets = new Set(idx.matches.filter((m) => !/\.(json|ya?ml)$/i.test(m.rel)).map((m) => m.rel)).size;
  const coverage = assetFiles ? Math.min(1, matchedAssets / assetFiles) : 0;
  const badIds = [...cat.entities.keys(), ...[...cat.audio.values()].map((a) => a.id), ...cat.maps.keys()].filter((id) => !ENTITY_ID_RE.test(id));
  const noKind = [...cat.entities.values()].filter((e) => e.kind === (layout.defaultKind ?? "asset") && !layout.defaultKind).map((e) => e.id);
  const top = new Map<string, number>();
  for (const u of unmatched) { const d = u.split("/").slice(0, -1).slice(0, 2).join("/") || "."; top.set(d, (top.get(d) ?? 0) + 1); }
  const counts = {
    entities: cat.entities.size, byKind,
    conceptImages: [...cat.entities.values()].reduce((n, e) => n + [...e.concept.values()].reduce((m, r) => m + r.files.length, 0), 0),
    animVersions: [...cat.entities.values()].reduce((n, e) => n + [...e.anim.values()].reduce((m, s) => m + s.size, 0), 0),
    models: [...cat.entities.values()].reduce((n, e) => n + e.model.length, 0),
    audio: cat.audio.size, maps: cat.maps.size, ui: cat.ui.size,
  };
  const found = counts.entities + counts.audio + counts.maps + counts.ui > 0;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const rules: ImportReport["rules"] = [
    { id: "layout", ok: !errors.length, detail: errors.length ? errors.join("; ") : source === "standard" ? "standard layout" : source === "repo" ? "layout from asset-studio/project.yaml in the repo" : "layout from the import agent's mapping" },
    { id: "base", ok: baseOk, detail: layout.base === "." ? "standard folders at the repo root" : `${layout.base}/ ${baseOk ? "found" : "missing"}` },
    { id: "found", ok: found, detail: `${counts.entities} entities, ${counts.audio} sounds, ${counts.maps} maps, ${counts.ui} UI parts` },
    { id: "coverage", ok: coverage >= COVERAGE_MIN, detail: `${matchedAssets} / ${assetFiles} asset files matched (${pct(coverage)}, need ${pct(COVERAGE_MIN)})` },
    { id: "ids", ok: !badIds.length, detail: badIds.length ? `bad ids: ${badIds.slice(0, 5).join(", ")}` : "ids use letters, digits, _ . -" },
    { id: "kinds", ok: !noKind.length, detail: noKind.length ? `${noKind.length} entities without a kind (entity.json "kind" or {kind} in the pattern): ${noKind.slice(0, 5).join(", ")}` : `kinds: ${Object.keys(byKind).join(", ") || "none"}` },
  ];
  const standard = !errors.length && baseOk && found && coverage >= COVERAGE_MIN && !badIds.length;
  return {
    root, base: layout.base, layoutSource: source, standard, rules, counts, assetFiles, matchedAssets, coverage,
    unmatched: { count: unmatched.length, sample: unmatched.slice(0, 20), topDirs: [...top].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([dir, files]) => ({ dir, files })) },
    truncated, errors,
  };
}

/** Mapping written by the import agent: `{layout: {...}, kinds?: [...], organize?: {...}}` (or the layout keys at the top level). */
export function readMapping(file: string): { layout: Layout; kinds?: KindDef[]; organize?: Record<string, unknown> } | undefined {
  if (!fs.existsSync(file)) return undefined;
  let y: any;
  try { y = YAML.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch (e: any) { throw new HttpError(422, `${MAPPING_FILE} is not valid YAML: ${e.message}`); }
  const raw = y.layout ?? Object.fromEntries(Object.entries(y).filter(([k]) => k !== "kinds" && k !== "organize"));
  const known = new Set<string>(["base", "entity", "kindMap", "defaultKind", ...LAYOUT_KEYS]);
  const unknown = Object.keys(raw).filter((k) => !known.has(k));
  if (unknown.length) throw new HttpError(422, `${MAPPING_FILE}: unknown layout keys ${unknown.join(", ")} (allowed: ${[...known].join(", ")})`);
  const organize = y.organize && typeof y.organize === "object" && !Array.isArray(y.organize) ? y.organize : undefined; // classification rules (docs/organize.md)
  try { return { layout: normalizeLayout(raw), kinds: Array.isArray(y.kinds) ? y.kinds : undefined, ...(organize ? { organize } : {}) }; }
  catch (e) { if (e instanceof LayoutError) throw new HttpError(422, `${MAPPING_FILE}: ${e.message}`); throw e; }
}

function brief(cfg: ProjectConfig, r: ImportReport, mappingFile: string): string {
  const port = process.env.PORT || 8790;
  const dirs = r.unmatched.topDirs.slice(0, 6).map((d) => `${d.dir} (${d.files})`).join(", ");
  return [
    `Import the game "${cfg.names.en}" (${cfg.root}) into AssetCrew, project id \`${cfg.id}\`.`,
    `Its files do not follow the standard layout: ${r.matchedAssets}/${r.assetFiles} asset files matched (${Math.round(r.coverage * 100)}%).${dirs ? ` Most unmatched files are in: ${dirs}.` : ""}`,
    `1. Read ${path.join(STUDIO_ROOT, "docs/import.md")} (sections "Standard layout" and "Import by agent").`,
    `2. Look through the game repo READ-ONLY. Never write, move or rename anything inside ${cfg.root}.`,
    `3. Write the mapping (path patterns, optional kinds) to ${mappingFile}.`,
    `4. Check it: curl -s http://127.0.0.1:${port}/api/import/${cfg.id}/check  — repeat 3–4 until coverage ≥ ${COVERAGE_MIN * 100}% or every unmatched folder is explained (not a game asset).`,
    `5. Apply it: curl -s -X POST http://127.0.0.1:${port}/api/import/${cfg.id}/apply  — then reply with the counts per kind and any folder you left out and why.`,
    `6. Then build the game's design system (the style and the rules its UI is made by): get the brief with curl -s -X POST http://127.0.0.1:${port}/api/p/${cfg.id}/design/brief -H 'content-type: application/json' -d '{}' and follow it.`,
  ].join("\n");
}

export function importRoutes(app: Hono, ctx: AppCtx, opts: ImportOpts = {}) {
  const registryDir = opts.registryDir ?? REGISTRY_DIR;
  const sandboxDir = opts.sandboxDir ?? path.join(DATA_DIR, "sandbox");
  const dataRoot = opts.dataRoot ?? DATA_DIR;
  const body = async (c: any) => { try { return await c.req.json(); } catch { throw new HttpError(400, "invalid JSON body"); } };
  const mappingFile = (id: string) => path.join(sandboxDir, id, MAPPING_FILE);
  const imported = (id: string) => {
    const cfg = ctx.projects.get(id);
    if (!cfg) throw new HttpError(404, `project ${id}`);
    if (!cfg.file?.startsWith(path.resolve(registryDir) + path.sep)) throw new HttpError(400, `project ${id} was not imported from the studio`);
    return cfg;
  };
  const write = (y: Record<string, unknown>) => {
    const file = path.join(registryDir, String(y.id), "project.yaml");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `# Imported by AssetCrew (${now()}). Edit the layout here or re-run the import agent.\n${YAML.stringify(y)}`);
    fs.renameSync(tmp, file);
    const cfg = projectFromYaml(y, file, dataRoot)!;
    ctx.register(cfg);
    return ctx.studios.get(cfg.id)!.info();
  };
  /** Also one that cannot open now: it holds the reviews of this folder. */
  const sameRoot = (root: string) => [...ctx.projects.values(), ...ctx.waiting.values(), ...ctx.broken.values()].find((p) => { try { return !!p.root && fs.realpathSync.native(p.root) === root; } catch { return false; } });

  /**
   * Folder picker: subfolders of `path` (default ~), hidden ones skipped, for choosing a game root in the web UI
   * (a browser can't hand over a real path). `standard` marks folders that have an asset-studio/ folder.
   */
  app.get("/api/import/dirs", (c) => {
    const input = c.req.query("path")?.trim() || "~";
    const raw = expandHome(input);
    if (!path.isAbsolute(raw)) throw new HttpError(400, "path must be absolute or start with ~/");
    let real: string;
    try { real = fs.realpathSync.native(raw); } catch { throw new HttpError(400, `folder not found: ${input}`); }
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(real, { withFileTypes: true }); } catch { throw new HttpError(400, `cannot read folder: ${input}`); }
    const dirs = entries
      .filter((e) => !e.name.startsWith(".") && (e.isDirectory() || (e.isSymbolicLink() && (() => { try { return fs.statSync(path.join(real, e.name)).isDirectory(); } catch { return false; } })())))
      .map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })).slice(0, 2000)
      .map((name) => ({ name, standard: fs.existsSync(path.join(real, name, "asset-studio")) }));
    const parent = path.dirname(real);
    return c.json({ path: real, home: HOME, parent: parent === real ? null : parent, dirs });
  });

  /** Dry run: report only, nothing registered. */
  app.post("/api/import/scan", async (c) => {
    const b = await body(c); const root = validateRoot(b?.root);
    const l = repoLayout(root);
    const r = detect(root, l.layout, l.source);
    const clash = sameRoot(root);
    return c.json({ ...r, suggestedId: slug(path.basename(root)) || "game", suggestedNames: l.names ?? { en: title(path.basename(root)) }, existing: clash?.id });
  });

  /**
   * Register a game. mode "auto" (default): only when the folder follows the standard layout, else 422 with the report.
   * "force": register whatever the standard layout finds. "agent": register as a draft and return the agent brief.
   */
  app.post("/api/import", async (c) => {
    const b = await body(c); const root = validateRoot(b?.root);
    const mode = b.mode ?? "auto"; if (!["auto", "force", "agent"].includes(mode)) throw new HttpError(400, "mode must be auto|force|agent");
    const id = String(b.id ?? slug(path.basename(root)));
    if (!ID_RE.test(id)) throw new HttpError(400, "id: lowercase letters, digits, - or _ (max 41)");
    // also one that cannot open now: importing over it would replace its project.yaml and take over its reviews
    if ([ctx.projects, ctx.waiting, ctx.broken].some((m) => m.has(id)) || fs.existsSync(path.join(registryDir, id, "project.yaml"))) throw new HttpError(409, `project id ${id} already exists`);
    const clash = sameRoot(root); if (clash) { const why = ctx.broken.get(clash.id)?.reason; throw new HttpError(409, `this folder is already project ${clash.id}${why ? `, which cannot open: ${why}` : ""}`); };
    const l = repoLayout(root);
    const r = detect(root, l.layout, l.source);
    if (mode === "auto" && !r.standard) return c.json({ error: "not standard", report: r }, 422);
    const names: Names = typeof b.names === "string" ? { en: b.names } : b.names?.en ? { en: String(b.names.en), vi: b.names.vi ? String(b.names.vi) : undefined } : l.names ?? { en: title(path.basename(root)) };
    const kinds = normalizeKinds(l.kinds);
    const y: Record<string, unknown> = {
      id, names, adapter: "native", root, importState: mode === "agent" ? "draft" : "active", imported: now(),
      adapterConfig: { layout: l.layout }, kinds,
    };
    if (mode === "agent") { fs.mkdirSync(path.dirname(mappingFile(id)), { recursive: true }); }
    const info = write(y);
    const cfg = ctx.projects.get(id)!;
    const report: ImportReport = mode === "agent" ? { ...r, brief: brief(cfg, r, mappingFile(id)), mappingFile: mappingFile(id) } : r;
    ctx.studios.get(id)!.overlay.commit("project.import", "user", undefined, { root, mode, coverage: r.coverage });
    return c.json({ project: info, report }, 201);
  });

  /** Report for an imported project: with the agent's mapping when it exists, else with the current layout. */
  app.get("/api/import/:id/check", (c) => {
    const cfg = imported(c.req.param("id"));
    const m = readMapping(mappingFile(cfg.id));
    const r = m ? detect(cfg.root, m.layout, "mapping") : detect(cfg.root, normalizeLayout(cfg.adapterConfig.layout), "standard");
    const draft = cfg.importState === "draft";
    const b = draft ? brief(cfg, m ? r : detect(cfg.root, normalizeLayout(cfg.adapterConfig.layout), "standard"), mappingFile(cfg.id)) : undefined;
    return c.json({ ...r, mappingFile: mappingFile(cfg.id), hasMapping: !!m, importState: cfg.importState ?? "active", brief: b });
  });

  /** Activate the agent's mapping: valid patterns and at least one asset found, else 422 with the report. */
  app.post("/api/import/:id/apply", (c) => {
    const cfg = imported(c.req.param("id"));
    const m = readMapping(mappingFile(cfg.id));
    if (!m) throw new HttpError(422, `no mapping yet: write ${mappingFile(cfg.id)}`);
    const r = detect(cfg.root, m.layout, "mapping");
    if (r.errors.length || !r.rules.find((x) => x.id === "found")?.ok) return c.json({ error: "mapping finds no assets", report: r }, 422);
    const y = YAML.parse(fs.readFileSync(cfg.file!, "utf8"));
    const mapped = normalizeKinds(m.kinds);
    const kinds: KindDef[] = [...mapped, ...normalizeKinds(y.kinds).filter((k) => !mapped.some((x) => x.id === k.id))];
    const info = write({ ...y, importState: "active", applied: now(), adapterConfig: { ...(y.adapterConfig ?? {}), layout: m.layout, ...(m.organize ? { organize: m.organize } : {}) }, kinds });
    ctx.studios.get(cfg.id)!.overlay.commit("project.mapping", "user", undefined, { coverage: r.coverage, entities: r.counts.entities });
    return c.json({ project: info, report: r });
  });

  /** Remove an imported project from the studio (the registry entry moves to .removed/, game files and overlay stay). */
  app.delete("/api/import/:id", (c) => {
    const cfg = imported(c.req.param("id"));
    const dir = path.dirname(cfg.file!);
    const to = path.join(registryDir, ".removed", `${cfg.id}-${Date.now()}`);
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(dir, to);
    ctx.unregister(cfg.id);
    return c.json({ ok: true });
  });
}

