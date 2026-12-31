// Pure helpers of the tool runner: which tools fit an asset, the request target, and the param form values.
import type { ToolInfo, ToolMedia, ToolParam, ToolTarget, VersionInfo } from "../types";

/** One asset a tool can run on, as the UI knows it. */
export type ToolRef =
  | { kind: "concept"; entity: string; round: number; roundId?: string; key: string }
  | { kind: "version"; entity: string; slot: string; version: string }
  | { kind: "take"; audio: string; take: string }
  | { kind: "file"; path: string };

/** The `target` of POST …/tools/<plugin>/<tool>/run. */
export function toolTarget(r: ToolRef): ToolTarget {
  switch (r.kind) {
    case "concept": return r.roundId !== undefined ? { entity: r.entity, roundId: r.roundId, key: r.key } : { entity: r.entity, round: r.round, key: r.key };
    case "version": return { entity: r.entity, slot: r.slot, version: r.version };
    case "take": return { audio: r.audio, take: r.take };
    case "file": return { path: r.path };
  }
}

/** Stable id of a ref (selection, React keys). */
export function refKey(r: ToolRef): string {
  switch (r.kind) {
    case "concept": return `c:${r.entity}:${r.roundId ?? r.round}:${r.key}`;
    case "version": return `v:${r.entity}:${r.slot}:${r.version}`;
    case "take": return `t:${r.audio}:${r.take}`;
    case "file": return `f:${r.path}`;
  }
}

/** Only a concept option or a slot version can get the output as a new version. */
export const canSaveTo = (r: ToolRef | null | undefined): boolean => r?.kind === "concept" || r?.kind === "version";

const EXT: Record<string, ToolMedia> = {
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image",
  mp4: "video", webm: "video", mov: "video",
  wav: "audio", ogg: "audio", mp3: "audio", m4a: "audio", flac: "audio",
  glb: "glb", gltf: "glb",
};
/** Media of a file by its extension (same table as the server); undefined = no tool reads it. */
export function mediaOfPath(p: string): ToolMedia | undefined {
  const ext = /\.([a-z0-9]+)$/i.exec(p.split("?")[0])?.[1]?.toLowerCase();
  return ext ? EXT[ext] : undefined;
}

/** What a tool would get from a slot version (mirrors the server): several frames = "frames", one = "image"; rigs have no file. */
export function versionMedia(m: VersionInfo["media"]): ToolMedia | undefined {
  if (m.rig || !m.urls.length) return undefined;
  if (m.type === "frames") return m.urls.length === 1 ? "image" : "frames";
  return mediaOfPath(m.urls[0]) ?? (m.type === "image" || m.type === "video" || m.type === "glb" || m.type === "audio" ? m.type : undefined);
}

export const toolKey = (t: Pick<ToolInfo, "plugin" | "id">) => `${t.plugin}/${t.id}`;
export const toolsFor = (tools: ToolInfo[], media: ToolMedia | undefined) => (media ? tools.filter((t) => t.accepts.includes(media)) : []);

/** Tools grouped by plugin, keeping the server's order. */
export function groupByPlugin(tools: ToolInfo[]): Array<{ plugin: string; name: ToolInfo["pluginName"]; tools: ToolInfo[] }> {
  const out: Array<{ plugin: string; name: ToolInfo["pluginName"]; tools: ToolInfo[] }> = [];
  for (const t of tools) {
    const g = out.find((x) => x.plugin === t.plugin);
    if (g) g.tools.push(t); else out.push({ plugin: t.plugin, name: t.pluginName, tools: [t] });
  }
  return out;
}

/** Form value of a param: numbers stay text while typed, booleans are booleans. */
export type FormValue = string | boolean;

export function defaultValue(p: ToolParam): FormValue {
  if (p.type === "boolean") return p.default === true || p.default === "true";
  if (p.type === "select") return String(p.default ?? p.options?.[0]?.value ?? "");
  if (p.type === "number") return p.default !== undefined && p.default !== null ? String(p.default) : p.min !== undefined ? String(p.min) : "0";
  return p.default !== undefined && p.default !== null ? String(p.default) : "";
}
export const defaultValues = (ps: ToolParam[]): Record<string, FormValue> => Object.fromEntries(ps.map((p) => [p.id, defaultValue(p)]));

/** Why a value cannot be sent (key + params for t()), or undefined when it is fine. */
export function paramProblem(p: ToolParam, v: FormValue | undefined): { key: string; params?: Record<string, string | number> } | undefined {
  if (p.type === "number") {
    const s = String(v ?? "").trim();
    if (s === "" || !Number.isFinite(Number(s))) return { key: "tools.errNumber" };
    const n = Number(s);
    if (p.min !== undefined && n < p.min) return { key: "tools.errMin", params: { n: p.min } };
    if (p.max !== undefined && n > p.max) return { key: "tools.errMax", params: { n: p.max } };
  }
  if (p.type === "select" && p.options?.length && !p.options.some((o) => o.value === v)) return { key: "tools.errOption" };
  return undefined;
}

/** The `params` sent to the server: numbers as numbers, booleans as booleans, missing values from the defaults. */
export function paramsBody(ps: ToolParam[], values: Record<string, FormValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of ps) {
    const v = values[p.id] ?? defaultValue(p);
    if (p.type === "number") {
      const n = Number(String(v).trim());
      out[p.id] = Number.isFinite(n) && String(v).trim() !== "" ? n : Number(defaultValue(p));
    } else if (p.type === "boolean") out[p.id] = v === true || v === "true";
    else out[p.id] = String(v);
  }
  return out;
}

/** A slider fits a bounded number param with a reasonable number of steps. */
export const sliderFits = (p: ToolParam) => p.type === "number" && p.min !== undefined && p.max !== undefined && (p.max - p.min) / (p.step || 1) <= 1000;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}
export const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`);
/** Last path segment of a /files URL, decoded. */
export const fileName = (url: string) => decodeURIComponent(url.split("?")[0].split("/").pop() ?? url);

/** The pick id the server accepts for an audio take: "<version>:<take>" when the take sits in a version folder (same rule as the server's audioPickIds; take ids repeat across versions). */
export function takePick(tk: { id: string; path: string }): { pid: string; v?: string } {
  const v = /(?:^|\/)(v\d+)\/[^/]+$/.exec(tk.path)?.[1];
  return { pid: v ? `${v}:${tk.id}` : tk.id, v };
}
