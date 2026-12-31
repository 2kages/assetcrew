import { createContext, useContext, useMemo } from "react";
import { useApi } from "../api/hooks";
import { pickName, seg, type AudioItem, type EntitySummary, type Lang, type MapItem, type ProjectInfo } from "../types";

/** One project file area the chat can link to: files under `path` open `route` in the studio. */
export type AssetTarget = { path: string; route: string; label: string; kind: "entity" | "audio" | "map" };

/** Repo-relative form of a path an agent printed (absolute, `file://`, `./x`), or undefined when it is outside the project. */
export function repoRelative(raw: string, root: string): string | undefined {
  let p = raw.trim().replace(/^file:\/\//, "").replace(/[),.;:]+$/, "");
  try { p = decodeURI(p); } catch { /* keep as is */ }
  const r = root.replace(/\/+$/, "");
  if (p.startsWith("/")) {
    // macOS reports /tmp as /private/tmp: compare both spellings
    const alt = (s: string) => s.replace(/^\/private\//, "/");
    if (alt(p).startsWith(alt(r) + "/")) return alt(p).slice(alt(r).length + 1);
    return undefined;
  }
  return p.replace(/^\.\//, "");
}

/** The asset a path belongs to: the longest target path that is the path itself or one of its folders. */
export function matchAsset(raw: string, root: string, targets: AssetTarget[]): AssetTarget | undefined {
  const rel = repoRelative(raw, root);
  if (!rel || !rel.includes("/")) return undefined;
  let best: AssetTarget | undefined;
  for (const t of targets) {
    if ((rel === t.path || rel.startsWith(t.path + "/")) && (!best || t.path.length > best.path.length)) best = t;
  }
  return best;
}

/** Link targets of the current project (entities, sounds, maps), loaded once per panel, plus the lists the @ suggestions search. */
export function useAssetTargets(project: ProjectInfo, lang: Lang) {
  const pid = seg(project.id);
  const name = (n: EntitySummary["names"], id: string) => pickName(n, lang, id);
  const ents = useApi<EntitySummary[]>(`/api/p/${pid}/entities?archived=all`);
  const audio = useApi<AudioItem[]>(`/api/p/${pid}/audio`);
  const maps = useApi<MapItem[]>(`/api/p/${pid}/maps`);
  const targets = useMemo(() => [
    ...(ents.data ?? []).map((e): AssetTarget => ({ path: e.path, route: `/p/${pid}/e/${seg(e.id)}`, label: name(e.names, e.id), kind: "entity" })),
    ...(audio.data ?? []).map((a): AssetTarget => ({ path: a.path, route: `/p/${pid}/audio`, label: name(a.names, a.id), kind: "audio" })),
    ...(maps.data ?? []).map((m): AssetTarget => ({ path: m.path, route: `/p/${pid}/maps`, label: name(m.names, m.id), kind: "map" })),
  ].filter((t) => t.path), [ents.data, audio.data, maps.data, pid, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  return { targets, entities: ents.data, audio: audio.data, maps: maps.data };
}

/** What chat rendering needs to turn paths into studio links; provided once by the panel. */
export type AssetLinkCtx = { root: string; targets: AssetTarget[] };
export const AssetLinks = createContext<AssetLinkCtx>({ root: "", targets: [] });
export const useAssetLink = (raw: string): AssetTarget | undefined => {
  const c = useContext(AssetLinks);
  return c.targets.length ? matchAsset(raw, c.root, c.targets) : undefined;
};

/** Relative time in the UI language: "5m ago" / "5 phút trước"; older than a week → a short date. */
export function relTime(iso: string | undefined, lang: string, now = Date.now()): string {
  if (!iso) return "";
  const t = Date.parse(iso); if (Number.isNaN(t)) return "";
  const s = Math.round((t - now) / 1000);
  const f = new Intl.RelativeTimeFormat(lang, { style: "narrow", numeric: "auto" });
  if (s > -45) return f.format(0, "second");
  if (s > -3600) return f.format(Math.round(s / 60), "minute");
  if (s > -86400) return f.format(Math.round(s / 3600), "hour");
  if (s > -7 * 86400) return f.format(Math.round(s / 86400), "day");
  return new Date(t).toLocaleDateString(lang, { month: "short", day: "numeric" });
}
