import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { Async, Field, Modal, slugId } from "../components/common";
import { EntityCard } from "../components/EntityCard";
import { useT } from "../i18n";
import { act } from "../store";
import { pickName, REVIEW_STATES, seg, type EntitySummary, type ReviewState } from "../types";
import { entityKinds, kindById, useProject } from "../layout/project";
import { useQueryParam } from "../layout/urlState";
import { BulkBar, grouped, Inbox, OrgChips, OrgFilters, OrgTree, OrgViewSwitch, SelectBox, useOrgLabel, useOrgView } from "../components/Organize";

/** Same order as the grid: by group, then level. */
export const entityOrder = (a: EntitySummary, b: EntitySummary) =>
  (a.group ?? a.id).localeCompare(b.group ?? b.id) || String(a.level ?? "").localeCompare(String(b.level ?? ""), undefined, { numeric: true });

export function EntitiesPage() {
  const { kind: kindId = "" } = useParams();
  const { project, reload } = useProject();
  const { t, lang } = useT();
  const [q, setQ] = useQueryParam("q");
  const [stateQ, setState] = useQueryParam("state");
  const state = stateQ as ReviewState | "";
  const [stage] = useQueryParam("stage");
  const [archivedQ, setArchivedQ] = useQueryParam("archived");
  const archived = archivedQ === "1";
  const [adding, setAdding] = useState(false);
  const kind = kindById(project, kindId);
  const list = useApi<EntitySummary[]>(`/api/p/${seg(project.id)}/entities?kind=${seg(kindId)}${archived ? "&archived=true" : ""}`);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list.data ?? [])
      .filter((e) => !!e.archived === archived && e.kind === kindId)
      .filter((e) => !state || (stage ? (e.stages[stage] ?? "missing") === state : Object.values(e.stages).includes(state)))
      .filter((e) => !needle || e.id.toLowerCase().includes(needle) || Object.values(e.names).some((n) => n?.toLowerCase().includes(needle)))
      .sort(entityOrder);
  }, [list.data, q, state, stage, archived, kindId]);

  const v = useOrgView<EntitySummary>({ pid: project.id, domain: "entity", items: shown, level1: (e) => e.feature, text: (e) => e.id, listKey: `entity:${kindId}`, ownFilters: false });
  const label = useOrgLabel();
  const card = (e: EntitySummary) => (
    <div key={e.id} className={`org-ecard${v.sel.has(e.id) ? " org-selected" : ""}`}>
      <SelectBox on={v.sel.has(e.id)} onChange={() => v.toggle(e.id)} label={t("org.selectItem", { name: pickName(e.names, lang, e.id) })} />
      <EntityCard e={e} kind={kind} pid={project.id} onRestore={() => restore(e.id)}><OrgChips x={e} catLabel={false} /></EntityCard>
    </div>);
  const restore = (id: string) => act(t("app.saving"), t("app.saved"), async () => { await api.post(`/api/p/${seg(project.id)}/entities/${seg(id)}/restore`); list.reload(); reload(); });

  return (
    <div className="page">
      <div className="kind-strip" role="tablist">
        {entityKinds(project).map((k) => (
          <Link key={k.id} to={`/p/${project.id}/k/${k.id}`} role="tab" aria-selected={k.id === kindId} className={`chip ${k.id === kindId ? "on" : ""}`}>
            {k.icon} {pickName(k.names, lang, k.id)} <em>{project.counts[k.id] ?? 0}</em>
          </Link>
        ))}
      </div>
      <div className="toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />
        <select value={state} onChange={(e) => setState(e.target.value as ReviewState | "")} aria-label={t("app.all")}>
          <option value="">{t("app.all")}</option>
          {REVIEW_STATES.map((s) => <option key={s} value={s}>{t("state." + s)}</option>)}
        </select>
        {stage && state && <span className="chip on">{t("stage." + stage) === "stage." + stage ? stage : t("stage." + stage)} · {t("state." + state)}</span>}
        <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchivedQ(e.target.checked ? "1" : "")} /> {t("entity.showArchived")}</label>
        <span className="grow" />
        <button className="btn btn-primary" onClick={() => setAdding(true)}>＋ {t("entity.add")}</button>
      </div>
      {!kind ? <div className="callout callout-error">{t("entity.noMatch")}</div> : (
        <Async state={list}>{() => (
          <div className="org-layout">
            <aside className="org-side"><OrgTree v={v} title={t("org.feature")} /></aside>
            <div className="org-main">
              <div className="toolbar org-top"><OrgViewSwitch v={v} />
                <details className="org-side-mobile"><summary className="chip">☰ {v.l1 ? label(v.l1, "feat") : t("org.feature")}</summary><OrgTree v={v} title={t("org.feature")} /></details></div>
              <OrgFilters v={v} own={false} />
              {v.view === "inbox" ? <Inbox v={v} thumb={(id) => shown.find((e) => e.id === id)?.thumb} name={(id) => id} render={(l) => <div className="grid">{l.map(card)}</div>} />
                : v.shown.length === 0 ? <div className="empty">{t("entity.noMatch")}</div>
                : grouped(v).map((g) => (
                  <section key={g.key} className="org-subsec">
                    {(grouped(v).length > 1 || g.key !== "_none") && <h3 className="org-subhead">▸ {label(g.key, "feat")} <em className="muted small">{g.items.length}</em></h3>}
                    <div className="grid">{g.items.map(card)}</div>
                  </section>))}
              <BulkBar v={v} actions={["tag", "move", "archive"]} levelNames={{ cat: t("org.category"), feat: t("org.feature") }} />
            </div>
          </div>)}</Async>
      )}
      {adding && <AddEntity kindId={kindId} onClose={() => setAdding(false)} onDone={() => { list.reload(); reload(); }} />}
    </div>
  );
}

function AddEntity({ kindId, onClose, onDone }: { kindId: string; onClose: () => void; onDone: () => void }) {
  const { t, lang } = useT();
  const { project } = useProject();
  const nav = useNavigate();
  const [f, setF] = useState({ id: "", en: "", vi: "", kind: kindId, group: "", level: "" });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = slugId(f.en, "-");
    if (!f.en.trim()) { setErr(t("entity.name")); return; }
    if (!/^[a-z0-9_-]+$/i.test(id)) { setErr(t("entity.id") + " [a-z0-9_-]"); return; }
    setErr("");
    const r = await act(t("app.saving"), t("app.saved"), () => api.post(`/api/p/${seg(project.id)}/entities`, {
      id, kind: f.kind, names: { en: f.en.trim() }, group: f.group || undefined, level: f.level ? (isNaN(+f.level) ? f.level : +f.level) : undefined,
    }));
    if (r) { onDone(); onClose(); nav(`/p/${project.id}/e/${id}`); }
  };
  return (
    <Modal title={t("entity.add")} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label={t("entity.kind")}><select value={f.kind} onChange={set("kind")}>{entityKinds(project).map((k) => <option key={k.id} value={k.id}>{pickName(k.names, lang, k.id)}</option>)}</select></Field>
        <Field label={t("entity.name")}><input value={f.en} onChange={set("en")} autoFocus /></Field>
        <div className="row"><Field label={t("entity.group")}><input value={f.group} onChange={set("group")} /></Field><Field label={t("entity.level")}><input value={f.level} onChange={set("level")} /></Field></div>
        {err && <div className="callout callout-error">{err}</div>}
        <div className="row end"><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button><button className="btn btn-primary" type="submit">{t("app.create")}</button></div>
      </form>
    </Modal>
  );
}
