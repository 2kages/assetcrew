import { createContext, useContext } from "react";
import type { KindDef, ProjectInfo } from "../types";

export interface ProjectCtx { projects: ProjectInfo[]; project: ProjectInfo; reload: () => void }
export const ProjectContext = createContext<ProjectCtx | null>(null);
export function useProject(): ProjectCtx {
  const c = useContext(ProjectContext);
  if (!c) throw new Error("no project");
  return c;
}
/** Kinds listed in the Entities section (`KindDef.page`; audio kinds, maps and UI have their own pages). */
export const kindPage = (k: KindDef): NonNullable<KindDef["page"]> => k.page ?? (k.representation === "audio" ? "audio" : "entities");
export const entityKinds = (p: ProjectInfo): KindDef[] => p.kinds.filter((k) => kindPage(k) === "entities");
export const kindById = (p: ProjectInfo, id: string): KindDef | undefined => p.kinds.find((k) => k.id === id);

/** Route of a kind's list page (`KindDef.page`), with optional filters kept in the query string so "back" keeps them. */
export function kindRoute(p: ProjectInfo, kindId: string, query: Record<string, string | undefined> = {}): string {
  const page = kindById(p, kindId) ? kindPage(kindById(p, kindId)!) : "entities";
  const q = { ...(page === "audio" ? { kind: kindId } : {}), ...(page === "ui" ? { tab: "components" } : {}), ...query };
  const qs = Object.entries(q).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&");
  const base = page === "maps" ? "maps" : page === "ui" ? "ui" : page === "audio" ? "audio" : `k/${encodeURIComponent(kindId)}`;
  return `/p/${p.id}/${base}${qs ? "?" + qs : ""}`;
}
/** Page of a stage that only audio kinds have (a "missing" item of such a stage is an audio item, not an entity). */
export function stageIsAudio(p: ProjectInfo, stage: string): boolean {
  const ks = p.kinds.filter((k) => k.stages.includes(stage));
  return ks.length > 0 && ks.every((k) => kindPage(k) === "audio");
}
