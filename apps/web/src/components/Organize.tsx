import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { useT } from "../i18n";
import { useQueryParam } from "../layout/urlState";
import { useStudio } from "../store";
import { seg, thumbUrl, type OrgApplyResult, type OrgDomain, type OrgOp, type OrgOrigin, type OrgSuggestion, type ReviewState, type Shown } from "../types";
import { Field, Modal } from "./common";
import { dateRange, dayCounts, dayKey, inRange, newestIn, rangeParts, rangeSpec, timesOf } from "./dateFilter";

/**
 * Organisation UI shared by Game UI components, entity lists and audio (docs/organize.md):
 * tree (level 1 → level 2), facet filters, generation-date filter, Inbox (suggestions, unclassified, new since last visit), bulk select and actions.
 * Every filter lives in the URL; every write goes through POST /org/apply and reports "n done, m failed".
 */

export interface OrgThing {
  id: string; category?: string; feature?: string; tags?: string[]; time?: string; times?: string[]; archived?: boolean; state?: ReviewState; /** a version nobody has looked at, beside an approved one */ newer?: string | string[];
  orgFrom?: Partial<Record<string, OrgOrigin>>;
}
export const NONE = "_none";

/** Post ops; the toast says what happened (done / failed with the first reason). The server event reloads the lists. */
export async function applyOps(pid: string, ops: OrgOp[], t: (k: string, v?: Record<string, string | number>) => string): Promise<OrgApplyResult | undefined> {
  const { setSave } = useStudio.getState();
  setSave({ kind: "saving", text: t("app.saving") });
  try {
    const r = await api.post<OrgApplyResult>(`/api/p/${seg(pid)}/org/apply`, { ops });
    if (r.failed) setSave({ kind: "error", text: t("org.partial", { done: r.done, failed: r.failed, err: r.results.find((x) => !x.ok)?.error ?? "" }) });
    else setSave({ kind: "saved", text: t("org.done", { n: r.done }) });
    return r;
  } catch (e) { setSave({ kind: "error", text: (e as Error).message }); return undefined; }
}

/** Last time the person marked this list seen (per project and list). First visit = now, so nothing old shows as new. */
function useLastVisit(key: string): [string, () => void] {
  const k = `assetcrew:seen:${key}`;
  const [v, setV] = useState(() => localStorage.getItem(k) ?? "");
  useEffect(() => { const cur = localStorage.getItem(k); if (!cur) { const n = new Date().toISOString(); localStorage.setItem(k, n); setV(n); } else setV(cur); }, [k]);
  const mark = useCallback(() => { const n = new Date().toISOString(); localStorage.setItem(k, n); setV(n); }, [k]);
  return [v, mark];
}

export interface OrgViewOpts<T extends OrgThing> {
  pid: string; domain: OrgDomain; items: T[];
  /** level 1 and (optional) level 2 of the tree */
  level1: (t: T) => string | undefined;
  level2?: (t: T) => string | undefined;
  /** facet tags the page derives (UI: model:, state:) on top of the item's own tags */
  extraTags?: (t: T) => string[];
  /** free-text match */
  text: (t: T) => string;
  /** a list key for "new since last visit" (defaults to the domain) */
  listKey?: string;
  /** false: the page filters search and review state itself (its own URL keys `q` / `state`); the view does not filter them again */
  ownFilters?: boolean;
}

/** Filters (URL), selection, tree and facet counts for one list. */
export function useOrgView<T extends OrgThing>(o: OrgViewOpts<T>) {
  const [q, setQ] = useQueryParam("q");
  const [l1, setL1] = useQueryParam("cat");
  const [l2, setL2] = useQueryParam("feat");
  const [tagQ, setTagQ] = useQueryParam("tag");
  const [state, setState] = useQueryParam("state");
  const [newQ, setNewQ] = useQueryParam("new");
  const [view, setView] = useQueryParam("view", "all");
  const [dateQ, setDateQ] = useQueryParam("date");
  const [groupBy, setGroupBy] = useQueryParam("group");
  const [arch, setArch] = useQueryParam("archived");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [lastVisit, markSeen] = useLastVisit(`${o.pid}:${o.listKey ?? o.domain}`);
  const sugg = useApi<OrgSuggestion[]>(`/api/p/${seg(o.pid)}/org/suggest?domain=${o.domain}`);
  const tagSel = useMemo(() => (tagQ ? tagQ.split(",") : []), [tagQ]);
  const tagsOf = useCallback((t: T) => [...(t.tags ?? []), ...(o.extraTags?.(t) ?? [])], [o.extraTags]);
  const isNew = useCallback((t: T) => !!(lastVisit && t.time && t.time > lastVisit), [lastVisit]);
  // read "now" with the items, so "today" moves on when the list reloads after midnight
  const range = useMemo(() => dateRange(dateQ, Date.now()), [dateQ, o.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useMemo(() => o.items.filter((t) => !!t.archived === (arch === "1")), [o.items, arch]);
  const own = o.ownFilters !== false;
  const needle = own ? q.trim().toLowerCase() : "";
  const unclassified = useCallback((t: T) => !o.level1(t) || (!!o.level2 && !o.level2(t)), [o]);

  // filter everything except the tree position (so the tree counts follow facets / search), then the tree position
  const base = useMemo(() => live.filter((t) => {
    if (needle && !o.text(t).toLowerCase().includes(needle)) return false;
    if (own && state && t.state !== state) return false;
    if (newQ === "1" && !isNew(t)) return false;
    if (range && !inRange(timesOf(t), range)) return false;
    if (tagSel.length) {
      const have = tagsOf(t); const byFacet = new Map<string, string[]>();
      for (const x of tagSel) { const k = x.includes(":") ? x.split(":")[0] : "#"; byFacet.set(k, [...(byFacet.get(k) ?? []), x]); }
      for (const vals of byFacet.values()) if (!vals.some((v) => have.includes(v))) return false; // AND across facets, OR inside one
    }
    return true;
  }), [live, needle, state, newQ, isNew, range, tagSel, tagsOf, o]);
  const shown = useMemo(() => base.filter((t) => {
    const a = o.level1(t) ?? NONE; const b = o.level2?.(t) ?? NONE;
    if (l1 && a !== l1) return false;
    if (l2 && b !== l2) return false;
    return true;
  }), [base, l1, l2, o]);

  const tree = useMemo(() => {
    const m = new Map<string, { n: number; sub: Map<string, number> }>();
    for (const t of base) {
      const a = o.level1(t) ?? NONE; const b = o.level2?.(t) ?? NONE;
      const e = m.get(a) ?? { n: 0, sub: new Map() }; m.set(a, e); e.n++; if (o.level2) e.sub.set(b, (e.sub.get(b) ?? 0) + 1);
    }
    const sortKeys = (ks: string[]) => ks.sort((x, y) => (x === NONE ? 1 : y === NONE ? -1 : x.localeCompare(y)));
    return sortKeys([...m.keys()]).map((k) => ({ key: k, n: m.get(k)!.n, sub: sortKeys([...m.get(k)!.sub.keys()]).map((s) => ({ key: s, n: m.get(k)!.sub.get(s)! })) }));
  }, [base, o]);

  const facets = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const t of live) for (const x of new Set(tagsOf(t))) {
      const k = x.includes(":") ? x.split(":")[0] : "#";
      const e = m.get(k) ?? new Map(); m.set(k, e); e.set(x, (e.get(x) ?? 0) + 1);
    }
    return [...m].sort((a, b) => (a[0] === "#" ? 1 : b[0] === "#" ? -1 : a[0].localeCompare(b[0]))).map(([k, vs]) => ({ key: k, values: [...vs].sort((a, b) => b[1] - a[1]) }));
  }, [live, tagsOf]);

  const suggestions = sugg.data ?? [];
  const inbox = useMemo(() => {
    const ids = new Set<string>();
    for (const s of suggestions) for (const id of s.type === "merge" ? s.ids : s.ids) ids.add(id);
    for (const t of live) if (unclassified(t) || isNew(t) || t.newer) ids.add(t.id);
    return ids.size;
  }, [suggestions, live, unclassified, isNew]);

  const toggleTag = (x: string) => setTagQ((tagSel.includes(x) ? tagSel.filter((y) => y !== x) : [...tagSel, x]).join(","));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // selection follows what is visible: hidden items drop out, so an action never touches something the person cannot see
  useEffect(() => { setSel((s) => { const vis = new Set(o.items.map((t) => t.id)); const n = new Set([...s].filter((x) => vis.has(x))); return n.size === s.size ? s : n; }); }, [o.items]);
  const filtered = !!(needle || (own && state) || newQ || range || tagSel.length || l1 || l2);
  const clear = () => { if (own) { setQ(""); setState(""); } setNewQ(""); setDateQ(""); setTagQ(""); setL1(""); setL2(""); };
  const hasTime = useMemo(() => o.items.some((t) => !!t.time), [o.items]);
  const days = useMemo(() => dayCounts(live), [live]);
  return { ...o, q, setQ, l1, setL1, l2, setL2, tagSel, toggleTag, state, setState, newQ, setNewQ, dateQ, setDateQ, range, days, groupBy, setGroupBy, view, setView, arch, setArch, sel, setSel, toggle,
    lastVisit, markSeen, isNew, hasTime, live, base, shown, tree, facets, suggestions, reloadSugg: sugg.reload, inbox, unclassified, filtered, clear, tagsOf };
}
export type OrgView<T extends OrgThing> = ReturnType<typeof useOrgView<T>>;

/** Prefix of the browse-section keys when the list is grouped by generation day ("@day:" alone = no known date). */
export const DAY = "@day:";
/** "Today · Sat 20/12" for a local day key. */
export function dayLabel(day: string, t: (k: string) => string, lang: string): string {
  if (!day) return t("org.date.unknown");
  const [y, m, d] = day.split("-").map(Number); const at = new Date(y, m - 1, d);
  const today = dayKey(Date.now()); const yest = dayKey(new Date(new Date().setDate(new Date().getDate() - 1)).getTime());
  const txt = at.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "numeric", ...(y !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  return day === today ? `${t("org.date.today")} · ${txt}` : day === yest ? `${t("org.date.yesterday")} · ${txt}` : txt;
}

/** Human label of a tree key: translated category names, "Unclassified" for the empty bucket. */
export function useOrgLabel() {
  const { t, lang } = useT();
  return (key: string, kind: "cat" | "feat") => {
    if (key.startsWith(DAY)) return dayLabel(key.slice(DAY.length), t, lang);
    if (key === NONE) return kind === "cat" ? t("org.noCategory") : t("org.noFeature");
    const k = `org.cat.${key}`; const tr = kind === "cat" ? t(k) : k;
    return tr !== k ? tr : key.replace(/[-_]+/g, " ");
  };
}

/** Category → feature tree with counts. Click a node to filter; click again to clear. */
export function OrgTree<T extends OrgThing>({ v, title }: { v: OrgView<T>; title: string }) {
  const { t } = useT(); const label = useOrgLabel();
  const pickL1 = (k: string) => { if (v.l1 === k && !v.l2) v.setL1(""); else { v.setL1(k); } v.setL2(""); };
  const pickL2 = (a: string, b: string) => { v.setL1(a); v.setL2(v.l2 === b && v.l1 === a ? "" : b); };
  const total = v.tree.reduce((n, x) => n + x.n, 0);
  return (
    <nav className="org-tree" aria-label={title}>
      <button className={`org-node${!v.l1 ? " on" : ""}`} onClick={() => { v.setL1(""); v.setL2(""); }}><span>{t("org.all")}</span><em>{total}</em></button>
      {v.tree.map((n) => (
        <div key={n.key} className="org-branch">
          <button className={`org-node${v.l1 === n.key && !v.l2 ? " on" : ""}${n.key === NONE ? " org-none" : ""}`} aria-expanded={v.l1 === n.key} onClick={() => pickL1(n.key)}>
            <span>{label(n.key, "cat")}</span><em>{n.n}</em></button>
          {v.l1 === n.key && n.sub.length > 0 && <div className="org-sub">{n.sub.map((s) => (
            <button key={s.key} className={`org-node org-leaf${v.l2 === s.key ? " on" : ""}${s.key === NONE ? " org-none" : ""}`} onClick={() => pickL2(n.key, s.key)}>
              <span>{label(s.key, "feat")}</span><em>{s.n}</em></button>))}</div>}
        </div>))}
    </nav>
  );
}

/** Facets from `facet:value` tags (plus free tags), review state, "new since last visit", archived. */
export function OrgFilters<T extends OrgThing>({ v, states, children, own = true }: { v: OrgView<T>; states?: ReviewState[]; children?: ReactNode; /** false: the page keeps its own search and archived controls */ own?: boolean }) {
  const { t } = useT();
  const newN = v.live.filter((x) => v.isNew(x)).length;
  return (
    <div className="org-filters">
      <div className="toolbar">
        {own && <input type="search" value={v.q} onChange={(e) => v.setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />}
        {states && <select value={v.state} onChange={(e) => v.setState(e.target.value)} aria-label={t("org.review")}>
          <option value="">{t("org.anyReview")}</option>{states.map((x) => <option key={x} value={x}>{t("state." + x)}</option>)}</select>}
        {v.hasTime && <button className={`chip${v.newQ === "1" ? " on" : ""}`} aria-pressed={v.newQ === "1"} onClick={() => v.setNewQ(v.newQ === "1" ? "" : "1")} title={v.lastVisit ? t("org.newSince", { at: new Date(v.lastVisit).toLocaleString() }) : ""}>
          ✦ {t("org.new")} <em>{newN}</em></button>}
        {v.hasTime && <DateChips v={v} />}
        {v.hasTime && <select value={v.groupBy} onChange={(e) => v.setGroupBy(e.target.value)} aria-label={t("org.groupBy")} title={t("org.groupBy")}>
          <option value="">{t("org.groupByOrg")}</option><option value="day">{t("org.groupByDay")}</option></select>}
        {own && <label className="check"><input type="checkbox" checked={v.arch === "1"} onChange={(e) => v.setArch(e.target.checked ? "1" : "")} /> {t("org.archived")}</label>}
        {children}
      </div>
      {(v.facets.length > 0 || v.hasTime) && <div className="org-facets" role="group" aria-label={t("org.facets")}>
        {v.hasTime && <DateFacet v={v} />}
        {v.facets.map((f) => {
          const on = f.values.filter(([x]) => v.tagSel.includes(x)).length;
          return (
            <details key={f.key} className="org-facet" open={on > 0 || undefined}>
              <summary className={`chip${on ? " on" : ""}`}>{f.key === "#" ? t("org.tags") : f.key}{on ? <em>{on}</em> : <em>{f.values.length}</em>}</summary>
              <div className="org-facet-vals">{f.values.map(([x, n]) => (
                <button key={x} className={`chip${v.tagSel.includes(x) ? " on" : ""}`} aria-pressed={v.tagSel.includes(x)} onClick={() => v.toggleTag(x)}>
                  {f.key === "#" ? x : x.slice(f.key.length + 1)} <em>{n}</em></button>))}</div>
            </details>);
        })}
        {v.filtered && <button className="btn btn-ghost small" onClick={v.clear}>✕ {t("org.clearFilters")}</button>}
      </div>}
    </div>
  );
}

/** One-click generation-date presets with how many items each would show. */
function DateChips<T extends OrgThing>({ v }: { v: OrgView<T> }) {
  const { t } = useT();
  const counts = useMemo(() => {
    const now = Date.now();
    return Object.fromEntries((["today", "yesterday", "7d"] as const).map((p) => { const r = dateRange(p, now)!; return [p, v.live.filter((x) => inRange(timesOf(x), r)).length]; }));
  }, [v.live]);
  return <>{(["today", "yesterday", "7d"] as const).map((p) => (
    <button key={p} className={`chip${v.dateQ === p ? " on" : ""}`} aria-pressed={v.dateQ === p} onClick={() => v.setDateQ(v.dateQ === p ? "" : p)} title={t("org.date.hint")}>
      {t("org.date." + p)} <em>{counts[p]}</em></button>))}</>;
}

/** Every day something was generated (with counts), plus a from / to range. */
function DateFacet<T extends OrgThing>({ v }: { v: OrgView<T> }) {
  const { t, lang } = useT();
  const [from, to] = rangeParts(v.dateQ);
  const custom = !!v.range && (from || to);
  // open once when a link arrives with a range; afterwards the person opens and closes it (clearing the range must not snap it shut)
  const [open, setOpen] = useState(!!custom);
  const setDay = (d: string) => v.setDateQ(v.dateQ === d ? "" : d);
  return (
    <details className="org-facet" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`chip${v.range ? " on" : ""}`}>📅 {t("org.date.title")}{custom ? <em>{from === to ? from : `${from || "…"} → ${to || "…"}`}</em> : <em>{v.days.length}</em>}</summary>
      <div className="org-facet-vals">
        <button className={`chip${v.dateQ === "30d" ? " on" : ""}`} aria-pressed={v.dateQ === "30d"} onClick={() => v.setDateQ(v.dateQ === "30d" ? "" : "30d")}>{t("org.date.30d")}</button>
        {v.days.slice(0, 31).map(([d, n]) => (
          <button key={d} className={`chip${v.dateQ === d ? " on" : ""}`} aria-pressed={v.dateQ === d} onClick={() => setDay(d)}>{dayLabel(d, t, lang)} <em>{n}</em></button>))}
        <span className="org-range">
          <label>{t("org.date.from")} <input type="date" value={from} max={to || undefined} onChange={(e) => v.setDateQ(rangeSpec(e.target.value, to))} /></label>
          <label>{t("org.date.to")} <input type="date" value={to} min={from || undefined} onChange={(e) => v.setDateQ(rangeSpec(from, e.target.value))} /></label>
          {v.dateQ && <button className="btn btn-ghost small" onClick={() => v.setDateQ("")}>✕ {t("org.date.any")}</button>}
        </span>
      </div>
    </details>
  );
}

/** Checkbox drawn on a card. */
export function SelectBox({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return <label className="org-check" title={label}><input type="checkbox" checked={on} onChange={onChange} aria-label={label} /></label>;
}

export type BulkAction = "approve" | "redo" | "tag" | "move" | "merge" | "archive" | "restore";

/** Sticky bar while something is selected: what is selected, and what each button will do to it. */
export function BulkBar<T extends OrgThing>({ v, actions, shown, after, onMerge, levelNames }: { v: OrgView<T>; actions: BulkAction[]; /** what the card of an item shows: approving names it */ shown?: (x: T) => Shown; /** load the list again: some were refused, their files are not the ones on this page any more */ after?: () => void; onMerge?: (ids: string[]) => void; levelNames: { cat: string; feat?: string } }) {
  const { t } = useT();
  const [modal, setModal] = useState<"" | "tag" | "move" | "redo">("");
  const ids = [...v.sel];
  if (!ids.length) return null;
  const run = async (ops: OrgOp[]) => { const r = await applyOps(v.pid, ops, t); if (r && !r.failed) v.setSel(new Set()); else after?.(); v.reloadSugg(); return r; };
  const shownIds = v.shown.map((x) => x.id); const allShown = shownIds.every((x) => v.sel.has(x));
  const statusDomain = v.domain === "entity" ? undefined : v.domain;
  return (
    <div className="org-bulk" role="toolbar" aria-label={t("org.bulk")}>
      <b>{t("org.selected", { n: ids.length })}</b>
      <button className="btn btn-ghost" onClick={() => v.setSel(allShown ? new Set() : new Set([...v.sel, ...shownIds]))}>{allShown ? t("org.selectNone") : t("org.selectShown", { n: shownIds.length })}</button>
      <span className="grow" />
      {actions.includes("approve") && statusDomain && <button className="btn btn-ok" onClick={() => run([{ op: "status", domain: statusDomain, ids, state: "approved", ...(shown ? { on: Object.fromEntries(v.live.filter((x) => v.sel.has(x.id)).map((x) => [x.id, shown(x)])) } : {}) }])} title={t("org.approveHint")}>✓ {t("action.approve")}</button>}
      {actions.includes("redo") && statusDomain && <button className="btn" onClick={() => setModal("redo")}>↺ {t("action.redo")}…</button>}
      {actions.includes("tag") && <button className="btn" onClick={() => setModal("tag")}># {t("org.tag")}…</button>}
      {actions.includes("move") && <button className="btn" onClick={() => setModal("move")}>⇢ {t("org.move")}…</button>}
      {actions.includes("merge") && onMerge && ids.length > 1 && <button className="btn" onClick={() => onMerge(ids)} title={t("org.mergeHint")}>⧉ {t("org.merge")}…</button>}
      {actions.includes("archive") && v.arch !== "1" && <button className="btn" onClick={() => run([{ op: "archive", domain: v.domain, ids }])} title={t("org.archiveHint")}>🗄 {t("org.archive")}</button>}
      {v.arch === "1" && <button className="btn" onClick={() => run([{ op: "restore", domain: v.domain, ids }])}>↩ {t("org.restore")}</button>}
      <button className="btn btn-ghost" onClick={() => v.setSel(new Set())} aria-label={t("org.selectNone")}>✕</button>
      {modal === "tag" && <TagModal v={v} ids={ids} onClose={() => setModal("")} run={run} />}
      {modal === "move" && <MoveModal v={v} ids={ids} onClose={() => setModal("")} run={run} levelNames={levelNames} />}
      {modal === "redo" && statusDomain && <RedoModal n={ids.length} onClose={() => setModal("")} onSubmit={(note) => run([{ op: "status", domain: statusDomain, ids, state: "redo", note }])} />}
    </div>
  );
}

function RedoModal({ n, onClose, onSubmit }: { n: number; onClose: () => void; onSubmit: (note: string) => Promise<unknown> }) {
  const { t } = useT(); const [note, setNote] = useState("");
  return (
    <Modal title={t("org.redoTitle", { n })} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); await onSubmit(note.trim()); onClose(); }}>
        <p className="muted small">{t("org.redoHint")}</p>
        <Field label={t("concept.note")}><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} required autoFocus /></Field>
        <div className="row gap"><button type="submit" className="btn btn-primary" disabled={!note.trim()}>↺ {t("org.redoN", { n })}</button><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button></div>
      </form>
    </Modal>
  );
}

function TagModal<T extends OrgThing>({ v, ids, onClose, run }: { v: OrgView<T>; ids: string[]; onClose: () => void; run: (ops: OrgOp[]) => Promise<unknown> }) {
  const { t } = useT(); const [add, setAdd] = useState(""); const [rm, setRm] = useState<Set<string>>(new Set());
  const present = useMemo(() => { const m = new Map<string, number>(); for (const x of v.items) if (ids.includes(x.id)) for (const g of x.tags ?? []) m.set(g, (m.get(g) ?? 0) + 1); return [...m]; }, [v.items, ids]);
  const known = useMemo(() => [...new Set(v.items.flatMap((x) => x.tags ?? []))].sort(), [v.items]);
  const addList = add.split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <Modal title={t("org.tagTitle", { n: ids.length })} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); await run([{ op: "classify", domain: v.domain, ids, addTags: addList, removeTags: [...rm] }]); onClose(); }}>
        <p className="muted small">{t("org.tagHint")}</p>
        <Field label={t("org.addTags")}><input list="org-known-tags" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="style:wood, source:exploration" autoFocus />
          <datalist id="org-known-tags">{known.map((k) => <option key={k} value={k} />)}</datalist></Field>
        {present.length > 0 && <div><div className="small muted">{t("org.removeTags")}</div><div className="chips">{present.map(([g, n]) => (
          <button type="button" key={g} className={`chip${rm.has(g) ? " on" : ""}`} aria-pressed={rm.has(g)} onClick={() => setRm((s) => { const x = new Set(s); if (x.has(g)) x.delete(g); else x.add(g); return x; })}>
            {rm.has(g) ? "✕ " : ""}{g} <em>{n}</em></button>))}</div></div>}
        <div className="row gap"><button type="submit" className="btn btn-primary" disabled={!addList.length && !rm.size}>{t("org.applyN", { n: ids.length })}</button><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button></div>
      </form>
    </Modal>
  );
}

function MoveModal<T extends OrgThing>({ v, ids, onClose, run, levelNames }: { v: OrgView<T>; ids: string[]; onClose: () => void; run: (ops: OrgOp[]) => Promise<unknown>; levelNames: { cat: string; feat?: string } }) {
  const { t } = useT(); const label = useOrgLabel();
  const withCat = v.domain === "ui";
  const cats = useMemo(() => [...new Set(["screen", "component", "icon", "background", "font", "fx", ...v.items.map((x) => x.category).filter(Boolean) as string[]])], [v.items]);
  const feats = useMemo(() => [...new Set(v.items.map((x) => x.feature).filter(Boolean) as string[])].sort(), [v.items]);
  const [cat, setCat] = useState(""); const [feat, setFeat] = useState("");
  return (
    <Modal title={t("org.moveTitle", { n: ids.length })} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); await run([{ op: "classify", domain: v.domain, ids, ...(withCat && cat ? { category: cat } : {}), ...(feat.trim() ? { feature: feat.trim() } : {}) }]); onClose(); }}>
        <p className="muted small">{t("org.moveHint")}</p>
        {withCat && <Field label={levelNames.cat}><select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">{t("org.keep")}</option>{cats.map((c) => <option key={c} value={c}>{label(c, "cat")}</option>)}</select></Field>}
        <Field label={levelNames.feat ?? t("org.feature")}><input list="org-known-feats" value={feat} onChange={(e) => setFeat(e.target.value)} placeholder={t("org.featurePh")} />
          <datalist id="org-known-feats">{feats.map((f) => <option key={f} value={f} />)}</datalist></Field>
        <div className="row gap"><button type="submit" className="btn btn-primary" disabled={!cat && !feat.trim()}>{t("org.moveN", { n: ids.length })}</button><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button></div>
      </form>
    </Modal>
  );
}

// ---- Inbox ---------------------------------------------------------------------
/** What needs a decision: suggestions (one click each, or all alike at once), unclassified items, items new since the last visit or with a newer version than the approved one. */
export function Inbox<T extends OrgThing>({ v, thumb, name, render }: { v: OrgView<T>; thumb: (id: string) => string | undefined; name: (id: string) => string; render: (list: T[]) => ReactNode }) {
  const { t } = useT(); const label = useOrgLabel();
  const merges = v.suggestions.filter((s) => s.type === "merge");
  const classify = v.suggestions.filter((s) => s.type === "classify");
  const groups = useMemo(() => {
    const m = new Map<string, OrgSuggestion[]>();
    for (const s of classify) { const k = JSON.stringify([s.set?.category ?? "", s.set?.feature ?? "", (s.set?.tags ?? []).join(",")]); m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.values()].sort((a, b) => b.length - a.length);
  }, [classify]);
  const inSugg = new Set(v.suggestions.flatMap((s) => s.ids));
  const lost = v.live.filter((x) => v.unclassified(x) && !inSugg.has(x.id));
  const fresh = v.live.filter((x) => v.isNew(x) || x.newer); // a newer version beside an approved one stays until the person decides
  const accept = async (ss: OrgSuggestion[]) => {
    const ops: OrgOp[] = ss.map((s) => s.type === "merge" ? { op: "merge", ids: s.ids, into: s.into!, as: s.as, labels: s.labels }
      : { op: "classify", domain: s.domain, ids: s.ids, ...(s.set?.category ? { category: s.set.category } : {}), ...(s.set?.feature ? { feature: s.set.feature } : {}), ...(s.set?.tags?.length ? { addTags: s.set.tags } : {}) });
    for (let i = 0; i < ops.length; i += 100) await applyOps(v.pid, ops.slice(i, i + 100), t);
    v.reloadSugg();
  };
  const dismiss = async (ss: OrgSuggestion[]) => { await applyOps(v.pid, [{ op: "dismiss", ids: ss.map((s) => s.id) }], t); v.reloadSugg(); };
  const why = (s: OrgSuggestion) => s.reasons.map((r) => t(`org.why.${r.code}`, { x: r.detail ?? "" })).join(" · ");
  const setText = (s: OrgSuggestion["set"]) => [s?.category && label(s.category, "cat"), s?.feature && `▸ ${s.feature}`, ...(s?.tags ?? []).map((x) => `#${x}`)].filter(Boolean).join("  ");
  const empty = !merges.length && !groups.length && !lost.length && !fresh.length;
  return (
    <div className="org-inbox">
      {empty && <div className="empty">✓ {t("org.inboxEmpty")}</div>}
      {merges.length > 0 && <section className="card block">
        <div className="row gap wrap"><h2 className="grow">⧉ {t("org.mergeSugg", { n: merges.length })}</h2>
          <button className="btn btn-primary" onClick={() => accept(merges)}>{t("org.acceptAll", { n: merges.length })}</button></div>
        <p className="muted small">{t("org.mergeSuggHint")}</p>
        <ul className="org-sugg-list">{merges.map((s) => (
          <li key={s.id} className="org-sugg">
            <div className="org-sugg-thumbs">{s.ids.slice(0, 4).map((id) => <figure key={id}>{thumb(id) ? <img src={thumbUrl(thumb(id), 160)} alt="" loading="lazy" /> : <span className="ui-placeholder" />}<figcaption className="small">{s.labels?.[id] ?? id}</figcaption></figure>)}</div>
            <div className="grow org-sugg-text"><b>{s.as === "state" ? t("org.intoStates", { into: s.into!, n: s.ids.length }) : t("org.intoCandidates", { into: s.into!, n: s.ids.length })}</b>
              <div className="small muted">{why(s)}</div></div>
            <div className="row gap"><button className="btn btn-ok" onClick={() => accept([s])}>{t("org.accept")}</button><button className="btn btn-ghost" onClick={() => dismiss([s])}>{t("org.dismiss")}</button></div>
          </li>))}</ul>
      </section>}
      {groups.length > 0 && <section className="card block">
        <div className="row gap wrap"><h2 className="grow">🏷 {t("org.classifySugg", { n: classify.length })}</h2>
          <button className="btn btn-primary" onClick={() => accept(classify)}>{t("org.acceptAll", { n: classify.length })}</button></div>
        <p className="muted small">{t("org.classifySuggHint")}</p>
        <ul className="org-sugg-list">{groups.map((g) => (
          <li key={g[0].id} className="org-sugg">
            <div className="org-sugg-thumbs">{g.slice(0, 5).map((s) => thumb(s.ids[0]) ? <img key={s.id} src={thumbUrl(thumb(s.ids[0]), 120)} alt={name(s.ids[0])} title={name(s.ids[0])} loading="lazy" /> : null)}{g.length > 5 && <span className="muted small">+{g.length - 5}</span>}</div>
            <div className="grow org-sugg-text"><b>{setText(g[0].set)}</b> <span className="muted">· {t("org.nItems", { n: g.length })}</span>
              <div className="small muted">{why(g[0])}</div>
              <details className="sub"><summary className="small">{t("org.showItems")}</summary><div className="small mono">{g.map((s) => s.ids[0]).join(", ")}</div></details></div>
            <div className="row gap"><button className="btn btn-ok" onClick={() => accept(g)}>{g.length > 1 ? t("org.acceptN", { n: g.length }) : t("org.accept")}</button><button className="btn btn-ghost" onClick={() => dismiss(g)}>{t("org.dismiss")}</button></div>
          </li>))}</ul>
      </section>}
      {lost.length > 0 && <section className="card block">
        <div className="row gap wrap"><h2 className="grow">❔ {t("org.unclassifiedN", { n: lost.length })}</h2>
          <button className="btn" onClick={() => v.setSel(new Set(lost.map((x) => x.id)))}>{t("org.selectThese")}</button></div>
        <p className="muted small">{t("org.unclassifiedHint")}</p>
        {render(lost)}
      </section>}
      {fresh.length > 0 && <section className="card block">
        <div className="row gap wrap"><h2 className="grow">✦ {t("org.newN", { n: fresh.length })}</h2>
          <button className="btn" onClick={v.markSeen}>{t("org.markSeen")}</button></div>
        {render(fresh)}
      </section>}
    </div>
  );
}

/** "All / Inbox (n)" switch. */
export function OrgViewSwitch<T extends OrgThing>({ v }: { v: OrgView<T> }) {
  const { t } = useT();
  return (
    <div className="seg" role="tablist" aria-label={t("org.view")}>
      <button role="tab" aria-selected={v.view !== "inbox"} className={v.view !== "inbox" ? "on" : ""} onClick={() => v.setView("all")}>{t("org.browse")}</button>
      <button role="tab" aria-selected={v.view === "inbox"} className={v.view === "inbox" ? "on" : ""} onClick={() => v.setView("inbox")}>📥 {t("org.inbox")} {v.inbox > 0 && <span className="org-count">{v.inbox}</span>}</button>
    </div>
  );
}

/** Small chips: where the item sits and where that came from. */
export function OrgChips({ x, catLabel }: { x: OrgThing; catLabel?: boolean }) {
  const { t } = useT(); const label = useOrgLabel();
  const from = (k: string) => x.orgFrom?.[k] ? t("org.from." + x.orgFrom[k]) : "";
  return (
    <div className="org-chips">
      {catLabel !== false && x.category && <span className="tag" title={from("category")}>{label(x.category, "cat")}</span>}
      {x.feature && <span className="tag tag-muted" title={from("feature")}>▸ {x.feature}</span>}
      {(x.tags ?? []).slice(0, 4).map((g) => <span key={g} className="tag tag-muted" title={from("tags")}>#{g}</span>)}
      {(x.tags?.length ?? 0) > 4 && <span className="muted small">+{x.tags!.length - 4}</span>}
    </div>
  );
}

/** Two-level grouping of a list for the browse view: level 1 headings, level 2 sub-headings, counts. */
export function grouped<T extends OrgThing>(v: OrgView<T>): { key: string; items: T[]; sub: { key: string; items: T[] }[] }[] {
  if (v.groupBy === "day") {
    // newest day first, newest item first inside a day; an item sits on the day of its newest generation inside the date filter
    const at = new Map(v.shown.map((x) => [x.id, newestIn(timesOf(x), v.range)]));
    const byDay = new Map<string, T[]>();
    for (const x of [...v.shown].sort((a, b) => (at.get(b.id) ?? -Infinity) - (at.get(a.id) ?? -Infinity))) {
      const ms = at.get(x.id); const k = DAY + (ms === undefined ? "" : dayKey(ms));
      byDay.set(k, [...(byDay.get(k) ?? []), x]);
    }
    return [...byDay].map(([key, items]) => ({ key, items, sub: [{ key: NONE, items }] }));
  }
  const out = new Map<string, Map<string, T[]>>();
  for (const x of v.shown) {
    const a = v.level1(x) ?? NONE; const b = v.level2?.(x) ?? NONE;
    const m = out.get(a) ?? new Map(); out.set(a, m); m.set(b, [...(m.get(b) ?? []), x]);
  }
  const order = (ks: string[]) => ks.sort((x, y) => (x === NONE ? 1 : y === NONE ? -1 : x.localeCompare(y)));
  return order([...out.keys()]).map((k) => {
    const m = out.get(k)!;
    return { key: k, items: [...m.values()].flat(), sub: order([...m.keys()]).map((s) => ({ key: s, items: m.get(s)! })) };
  });
}
