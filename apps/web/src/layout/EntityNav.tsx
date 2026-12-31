import { useMemo, useState } from "react";
import { NavLink, useMatch } from "react-router-dom";
import { useApi } from "../api/hooks";
import { useT } from "../i18n";
import { pickName, seg, type EntitySummary } from "../types";
import { entityKinds, type ProjectCtx } from "./project";
import { entityOrder } from "../pages/Entities";

const KEY = "assetcrew:nav-open";
const load = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } };

/** Sidebar entity tree: search by name + each kind expands into its entities. */
export function EntityNav({ project }: { project: ProjectCtx["project"] }) {
  const { t, lang } = useT();
  const all = useApi<EntitySummary[]>(`/api/p/${seg(project.id)}/entities`);
  const [open, setOpen] = useState(load);
  const [q, setQ] = useState("");
  const cur = useMatch("/p/:pid/e/:id")?.params.id;
  const curKind = all.data?.find((e) => e.id === cur)?.kind;
  const label = (e: EntitySummary) => pickName(e.names, lang, e.id);

  const byKind = useMemo(() => {
    const m = new Map<string, EntitySummary[]>();
    for (const e of [...(all.data ?? [])].filter((x) => !x.archived).sort(entityOrder)) (m.get(e.kind) ?? m.set(e.kind, []).get(e.kind)!).push(e);
    return m;
  }, [all.data]);

  const toggle = (id: string) => setOpen((o) => { const n = { ...o, [id]: !(o[id] ?? id === curKind) }; localStorage.setItem(KEY, JSON.stringify(n)); return n; });
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? (all.data ?? []).filter((e) => !e.archived && (e.id.toLowerCase().includes(needle) || Object.values(e.names).some((n) => n?.toLowerCase().includes(needle)))).sort(entityOrder).slice(0, 40)
    : [];
  const item = (e: EntitySummary) => <NavLink key={e.id} to={`e/${e.id}`} className="nav-ent" title={e.id}>{label(e)}</NavLink>;

  return (
    <>
      <input className="nav-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />
      {needle ? (
        hits.length ? hits.map((e) => (
          <NavLink key={e.id} to={`e/${e.id}`} className="nav-ent" title={e.id}>
            <span>{label(e)}</span><em>{pickName(entityKinds(project).find((k) => k.id === e.kind)?.names, lang, e.kind)}</em>
          </NavLink>
        )) : <div className="nav-empty muted small">{t("app.empty")}</div>
      ) : entityKinds(project).map((k) => {
        const isOpen = open[k.id] ?? k.id === curKind;
        const items = byKind.get(k.id) ?? [];
        return (
          <div key={k.id}>
            <div className="nav-kind-row">
              <button className="nav-chev" onClick={() => toggle(k.id)} aria-expanded={isOpen} aria-label={pickName(k.names, lang, k.id)}>{isOpen ? "▾" : "▸"}</button>
              <NavLink to={`k/${k.id}`} className="nav-kind">
                <span>{k.icon ?? "▫️"} {pickName(k.names, lang, k.id)}</span><em>{project.counts[k.id] ?? 0}</em>
              </NavLink>
            </div>
            {isOpen && <div className="nav-ents">{items.map(item)}</div>}
          </div>
        );
      })}
    </>
  );
}
