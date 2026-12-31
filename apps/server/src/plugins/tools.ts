// Tools from plugins: list them, resolve a target (concept option / slot version / audio take / file) to files on the
// server, run one, check its outputs, and optionally save them as a new studio-made version (edits): every output frame of
// a slot version's frames, else the first image.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { ToolInfo, ToolMedia, ToolParam, ToolRunResult, ToolTarget } from "../../../../packages/schema/src/index.ts";
import type { ToolDef, ToolInput, ToolResult } from "../../../../packages/plugin-sdk/src/types.ts";
import { resolveProjectFile } from "../files.ts";
import { HttpError, audioPickIds, type Studio } from "../studio.ts";
import { pluginName, type PluginHost } from "./host.ts";

const EXT: Record<string, ToolMedia> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image",
  ".mp4": "video", ".webm": "video", ".mov": "video",
  ".wav": "audio", ".ogg": "audio", ".mp3": "audio", ".m4a": "audio", ".flac": "audio",
  ".glb": "glb", ".gltf": "glb",
};
export const mediaOf = (file: string): ToolMedia | undefined => EXT[path.extname(file).toLowerCase()];

async function availability(def: ToolDef): Promise<{ available: boolean; reason?: string }> {
  if (!def.available) return { available: true };
  try {
    const r = await Promise.race([Promise.resolve(def.available()), new Promise<string>((res) => setTimeout(() => res("availability check timed out"), 5000))]);
    return r === true || r === undefined ? { available: true } : { available: false, reason: typeof r === "string" ? r : "unavailable" };
  } catch (e) { return { available: false, reason: (e as Error).message }; }
}

export async function listTools(host: PluginHost): Promise<ToolInfo[]> {
  return Promise.all(host.allTools().map(async ({ plugin, def }) => ({
    plugin: plugin.id, pluginName: pluginName(plugin), id: def.id, names: def.names, ...(def.description ? { description: def.description } : {}),
    accepts: def.accepts, params: def.params ?? [], canSave: !!def.canSave, ...(await availability(def)),
  })));
}

/** Files and media of a target. Throws 400 / 404 with a message the user can act on. */
export function resolveTarget(s: Studio, t: ToolTarget): { files: string[]; media: ToolMedia; rel: string[]; editTarget?: string; fps?: number; anchor?: [number, number]; loop?: boolean } {
  const pid = s.cfg.id;
  const file = (rel: string) => {
    const r = resolveProjectFile(s.cfg, rel);
    if ("status" in r) throw new HttpError(r.status === 404 ? 404 : 400, r.status === 404 ? `file not found: ${rel}` : `path not allowed: ${rel}`);
    return r.file;
  };
  const relOfUrl = (u: string) => {
    const prefix = `/files/${pid}/`;
    if (!u.startsWith(prefix)) throw new HttpError(400, `not a file of this project: ${u}`);
    return decodeURIComponent(u.slice(prefix.length).split("?")[0]);
  };
  const one = (rel: string, editTarget?: string) => {
    const media = mediaOf(rel); if (!media) throw new HttpError(400, `unsupported file type: ${path.extname(rel) || rel}`);
    return { files: [file(rel)], media, rel: [rel], editTarget };
  };
  if (t.path) return one(String(t.path));
  if (t.audio) {
    const a = s.audio().find((x) => x.id === t.audio); if (!a) throw new HttpError(404, `audio ${t.audio}`);
    // take ids repeat across versions ("A" in v01 and v02): address one as "<version>:<take>", like picks
    const ids = audioPickIds(a); const want = t.take ?? a.pick;
    const i = want ? ids.indexOf(String(want)) : -1;
    const take = i >= 0 ? a.takes.filter((x) => !x.id.startsWith("build:"))[i] : t.take ? a.takes.find((x) => x.id === t.take) : a.takes[0];
    if (!take) throw new HttpError(404, t.take ? `take ${t.take} of ${t.audio}` : `${t.audio} has no takes`);
    return one(take.path);
  }
  if (!t.entity) throw new HttpError(400, "target needs entity, audio or path");
  const d = s.detail(t.entity);
  if (t.slot) {
    const slot = d.slots.find((x) => x.id === t.slot); if (!slot) throw new HttpError(404, `slot ${t.slot}`);
    const v = t.version ? slot.versions.find((x) => x.id === t.version) : slot.versions.find((x) => x.id === slot.pick) ?? slot.versions.at(-1);
    if (!v) throw new HttpError(404, t.version ? `version ${t.version} of ${t.slot}` : `${t.slot} has no versions`);
    const m = v.media; const editTarget = `slot:${slot.id}`;
    if (m.rig || !m.urls.length) throw new HttpError(400, "this version has no files a tool can read");
    if (m.type === "frames") { const rel = m.urls.map(relOfUrl); return { files: rel.map(file), media: rel.length === 1 ? "image" : "frames", rel, editTarget, fps: m.fps, anchor: m.anchor, loop: m.loop }; }
    const r = one(relOfUrl(m.urls[0]), editTarget);
    return { ...r, fps: m.fps, anchor: m.anchor, loop: m.loop };
  }
  const rounds = d.concept.rounds;
  if (t.key !== undefined || t.round !== undefined || t.roundId !== undefined) {
    const hits = t.roundId !== undefined ? rounds.filter((r) => r.id === String(t.roundId)) : rounds.filter((r) => r.round === Number(t.round));
    const opt = hits.flatMap((r) => r.options).find((o) => o.key === String(t.key));
    if (!opt) throw new HttpError(404, `concept option ${t.roundId ?? t.round}/${t.key}`);
    return one(opt.path, "concept");
  }
  const pick = d.concept.pick;
  const opt = pick ? rounds.filter((r) => (pick.roundId ? r.id === pick.roundId : r.round === pick.round)).flatMap((r) => r.options).find((o) => o.key === pick.key) : undefined;
  if (!opt) throw new HttpError(400, `${t.entity} has no picked concept: give round + key, or slot + version`);
  return one(opt.path, "concept");
}

/** Defaults filled in; numbers clamped; selects checked. */
export function coerceParams(defs: ToolParam[], given: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of defs) {
    const raw = given[p.id] ?? p.default;
    if (raw === undefined || raw === "") continue;
    if (p.type === "number") {
      let n = Number(raw); if (!Number.isFinite(n)) throw new HttpError(400, `${p.id} must be a number`);
      if (p.min !== undefined) n = Math.max(p.min, n); if (p.max !== undefined) n = Math.min(p.max, n);
      out[p.id] = n;
    } else if (p.type === "boolean") out[p.id] = raw === true || raw === "true" || raw === "1" || raw === 1;
    else if (p.type === "select") {
      const v = String(raw); if (p.options && !p.options.some((o) => o.value === v)) throw new HttpError(400, `${p.id} must be one of ${p.options.map((o) => o.value).join(", ")}`);
      out[p.id] = v;
    } else { const v = String(raw); if (v.length > 4000) throw new HttpError(400, `${p.id} is too long`); out[p.id] = v; }
  }
  return out;
}

const anchorOf = (a: unknown): [number, number] | undefined => (Array.isArray(a) && a.length === 2 && a.every((n) => Number.isFinite(n)) ? [a[0], a[1]] : undefined);

export interface RunBody { target?: ToolTarget; params?: Record<string, unknown>; saveAs?: "edit-version" }

export async function runTool(host: PluginHost, s: Studio, pluginId: string, toolId: string, b: RunBody, by = "user"): Promise<ToolRunResult> {
  const hit = host.tool(pluginId, toolId);
  if (!hit) {
    const p = host.get(pluginId);
    throw new HttpError(404, !p ? `plugin ${pluginId}` : p.status !== "running" ? `plugin ${pluginId} is ${p.status}` : `tool ${pluginId}/${toolId}`);
  }
  const { plugin, def } = hit;
  const av = await availability(def);
  if (!av.available) throw new HttpError(409, `${def.names.en} cannot run here: ${av.reason}`);
  const target: ToolTarget = b?.target && typeof b.target === "object" ? b.target : {};
  const r = resolveTarget(s, target);
  if (!def.accepts.includes(r.media)) throw new HttpError(400, `${def.names.en} runs on ${def.accepts.join(" / ")}, this is ${r.media}`);
  const params = coerceParams(def.params ?? [], b?.params && typeof b.params === "object" ? b.params : {});
  if (b?.saveAs !== undefined && b.saveAs !== "edit-version") throw new HttpError(400, "saveAs must be \"edit-version\"");
  if (b?.saveAs && (!target.entity || !r.editTarget)) throw new HttpError(400, "only a concept option or a slot version can get a new version");

  const runId = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const rel = `plugins/${plugin.id}/${runId}`;
  const dir = path.join(s.cfg.dataDir, rel);
  fs.mkdirSync(dir, { recursive: true });
  const url = (f: string) => `/files/${s.cfg.id}/~overlay/${rel}/${path.relative(dir, path.resolve(dir, f)).split(path.sep).map(encodeURIComponent).join("/")}`;
  const anchor = anchorOf(r.anchor); // a game's meta.json is passed on as written: another form counts as none
  const input: ToolInput = { project: { id: s.cfg.id, root: s.cfg.root, dataDir: s.cfg.dataDir }, files: r.files, media: r.media, target: { ...target, fps: r.fps, anchor, loop: r.loop }, params };
  const t0 = Date.now();
  const what = `${def.id} on ${r.rel.length > 1 ? `${r.rel.length} frames of ${path.dirname(r.rel[0])}` : r.rel[0]}`;
  let res: ToolResult;
  try {
    res = await def.run(input, { dir, path: (n) => path.join(dir, n), url });
    if (!res || !Array.isArray(res.outputs)) throw new Error("run() must return { outputs: [...] }");
  } catch (e) {
    host.log(plugin, "error", `${what} failed: ${(e as Error)?.message ?? e}`);
    if (!fs.readdirSync(dir).length) fs.rmSync(dir, { recursive: true, force: true });
    throw new HttpError(422, `${def.names.en}: ${(e as Error)?.message ?? e}`);
  }
  const outputs = res.outputs.map((o) => {
    const f = path.resolve(dir, String(o?.file ?? ""));
    if (!f.startsWith(dir + path.sep)) throw new HttpError(500, `${def.names.en}: output ${o?.file} is outside its run folder`);
    let st: fs.Stats; try { st = fs.statSync(f); } catch { throw new HttpError(500, `${def.names.en}: output ${o?.file} was not written`); }
    return { file: path.relative(dir, f), url: url(f), ...(o.label ? { label: String(o.label) } : {}), ...(o.download ? { download: true } : {}), media: mediaOf(f) ?? "other" as const, bytes: st.size };
  });
  const ms = Date.now() - t0;
  const out: ToolRunResult = { runId, plugin: plugin.id, tool: def.id, media: r.media, inputs: r.rel, outputs, ...(res.note ? { note: String(res.note) } : {}), ...(typeof res.cost === "number" ? { cost: res.cost } : {}), ms };
  host.log(plugin, "info", `${what} → ${outputs.length} output${outputs.length === 1 ? "" : "s"} in ${ms} ms`);

  const save = b?.saveAs === "edit-version" || res.saveAs === "edit-version";
  if (save && target.entity && r.editTarget) {
    const images = outputs.filter((o) => o.media === "image");
    if (!images.length) throw new HttpError(422, `${def.names.en}: no image output to save as a version`);
    // frames in → frames out: every image output, in the tool's order, becomes one frames version (fps / anchor / loop of the source);
    // otherwise (a concept option, one image, or a tool that returns a single sheet) the first image is the new version. A tool that moved the anchor says so.
    const asFrames = r.editTarget.startsWith("slot:") && r.media === "frames" && images.length > 1;
    const plays = r.editTarget.startsWith("slot:") && (asFrames || r.media === "image");
    const pngs = await Promise.all((asFrames ? images : images.slice(0, 1)).map(async (img) => {
      const src = path.join(dir, img.file);
      return img.file.toLowerCase().endsWith(".png") ? fs.readFileSync(src) : await sharp(src).png().toBuffer();
    }));
    const d = s.addEditFile(target.entity, r.editTarget, asFrames ? pngs : pngs[0], { base: asFrames ? path.posix.dirname(r.rel[0]) : r.rel[0],
      note: `${def.names.en} (${pluginName(plugin).en})`, by, detail: { plugin: plugin.id, tool: def.id, runId }, ...(plays ? { fps: r.fps, anchor: anchorOf(res.anchor) ?? anchor, loop: r.loop } : {}) });
    const edits = r.editTarget === "concept" ? d.concept.rounds.filter((x) => x.model === "edit") : d.slots.find((x) => `slot:${x.id}` === r.editTarget)?.versions.filter((v) => v.model === "edit");
    const last = edits?.at(-1) as any;
    out.saved = { entity: target.entity, target: r.editTarget, key: r.editTarget === "concept" ? last?.options?.[0]?.key : last?.id, ...(asFrames ? { frames: pngs.length } : {}) };
  } else if (res.saveAs === "edit-version") out.note = [out.note, "not saved as a version: the target is not a concept option or a slot version"].filter(Boolean).join(" · ");
  s.overlay.commit("tool.run", by, target.entity, { plugin: plugin.id, tool: def.id, runId, outputs: outputs.length, ...(out.saved ? { saved: out.saved.key } : {}) });
  return out;
}
