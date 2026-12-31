import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { AtButton, Async, Field, Modal, StateBadge, StateDot, mention, slugId } from "../components/common";
import { Checks } from "../components/Checks";
import { CompareVersions, comparable, comparePair } from "../components/CompareVersions";
import { EntityCard } from "../components/EntityCard";
import { PluginHost, type PluginTarget } from "../components/PluginHost";
import { approveBody, ItemNote, noteIsOld, redoBody, RedoLine, ReviewButtons } from "../components/Review";
import { canStand, sceneMaps, ScenePreview } from "../components/ScenePreview";
import { Viewer } from "../components/Viewer";
import { openImage } from "../components/ImageLightbox";
import { useT } from "../i18n";
import { act, useStudio } from "../store";
import { pathFromUrl, pickName, seg, thumbUrl, type AnimSlot, type ConceptOption, type ConceptRound, type EntityDetail, type EntitySummary, type KindDef, type MapItem, type StudioEvent, type VersionInfo } from "../types";
import { entityKinds, kindById, useProject } from "../layout/project";
import { entityOrder } from "./Entities";
import { mediaOfPath, versionMedia } from "../tools/helpers";
import { openTools } from "../tools/ToolDialog";
import { conceptRef } from "../../../../packages/schema/src/redo";

/** Next entity waiting for review: after `currentId` in its own kind, then the other kinds, then the part of its own kind before it. */
export function nextPendingEntity(own: EntitySummary[], others: EntitySummary[][], currentId: string): EntitySummary | undefined {
  const at = own.findIndex((x) => x.id === currentId);
  const ordered = [...own.slice(at + 1), ...others.flat(), ...(at > 0 ? own.slice(0, at) : [])];
  return ordered.find((x) => x.id !== currentId && Object.values(x.stages).includes("pending"));
}

type Approve = (target: string, version: string, shown: ConceptOption | VersionInfo | undefined) => void;
type Mut = (path: string, body?: unknown, method?: "post" | "del") => Promise<EntityDetail | undefined>;

export function EntityPage() {
  const { id = "" } = useParams();
  const { project } = useProject();
  const state = useApi<EntityDetail>(`/api/p/${seg(project.id)}/entities/${seg(id)}`);
  return <div className="page"><Async state={state}>{(e) => <EntityView key={e.id} e={e} kind={kindById(project, e.kind)} set={state.set} reload={state.reload} />}</Async></div>;
}

function EntityView({ e, kind, set, reload }: { e: EntityDetail; kind?: KindDef; set: (d: EntityDetail) => void; reload: () => void }) {
  const { t, lang } = useT();
  const { project, reload: reloadProject } = useProject();
  const pid = project.id;
  const name = pickName(e.names, lang, e.id);
  const base = `/api/p/${seg(pid)}/entities/${seg(e.id)}`;
  const [editor, setEditor] = useState<PluginTarget | null>(null);
  const maps = sceneMaps(useApi<MapItem[]>(`/api/p/${seg(pid)}/maps`).data);
  const [addingSlot, setAddingSlot] = useState(false);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [jump, setJump] = useState<string>();            // slot id to open + scroll to
  const visited = useRef<Set<string>>(new Set());
  const [finding, setFinding] = useState(false);
  const [nothing, setNothing] = useState(false);

  const mut: Mut = async (path, body, method = "post") => {
    const r = await act(t("app.saving"), t("app.saved"), () => (method === "post" ? api.post<EntityDetail>(base + path, body) : api.del<EntityDetail>(base + path)));
    if (r) set(r);
    return r;
  };
  // refused = the files are not the ones on this page any more: show what is there now
  const approve: Approve = (target, version, shown) => void mut("/status", approveBody(target, version, shown, target === "concept" ? e.concept.rounds.map((r) => r.id) : e.slots.find((s) => "slot:" + s.id === target)?.versions.map((v) => v.id))).then((r) => { if (!r) reload(); });
  const archive = async () => {
    const ok = await act(t("app.saving"), t("app.saved"), () => api.del(base));
    if (ok) { reload(); reloadProject(); }
  };
  const restore = async () => {
    const ok = await act(t("app.saving"), t("app.saved"), () => api.post(base + "/restore"));
    if (ok) { reload(); reloadProject(); }
  };
  const saveEdit = (target: string, basePath: string) => async (png: string, note: string) => {
    const r = await act(t("app.saving"), t("plugin.saved", { what: t(target === "concept" ? "plugin.what.concept" : "plugin.what.version") }), () => api.post<EntityDetail>(base + "/edits", { target, base: basePath, png, note }));
    if (r) { set(r); setEditor(null); }
  };
  const openEdit = (target: string, url: string, path: string, accepts: PluginTarget["accepts"]) =>
    setEditor({ accepts, ctx: { project: pid, entity: e.id, target, baseUrl: url, basePath: path, save: saveEdit(target, path) } });

  const stages = kind?.stages ?? Object.keys(e.stages);
  /** Items of this entity waiting for review, in page order. */
  const pendingTargets = (): string[] => [
    ...(stages.includes("concept") && e.concept.state === "pending" ? ["concept"] : []),
    ...e.slots.filter((s) => s.state === "pending").map((s) => "slot:" + s.id),
  ];
  const scrollTo = (target: string) => {
    if (target.startsWith("slot:")) setJump(target.slice(5));
    setTimeout(() => document.getElementById("rv-" + target)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
  };
  // arriving through "next item": go straight to the first pending target
  useEffect(() => {
    if (sp.get("review") !== "1") return;
    const first = pendingTargets()[0];
    if (first) { visited.current.add(first); scrollTo(first); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nextPending = async () => {
    setNothing(false);
    const here = pendingTargets().find((x) => !visited.current.has(x));
    if (here) { visited.current.add(here); scrollTo(here); return; }
    setFinding(true);
    try {
      // after this entity in its own kind, then the other kinds, then the part of this kind before it (wrap around)
      const others = entityKinds(project).map((k) => k.id).filter((id) => id !== e.kind);
      const lists = [e.kind, ...others].map((id) => api.get<EntitySummary[]>(`/api/p/${seg(pid)}/entities?kind=${seg(id)}`).then((l) => l.filter((x) => !x.archived).sort(entityOrder)));
      const [own, ...rest] = await Promise.all(lists);
      const hit = nextPendingEntity(own, rest, e.id);
      if (hit) { nav(`/p/${pid}/e/${seg(hit.id)}?review=1`); return; }
      setNothing(true);
    } finally { setFinding(false); }
  };
  const slotRow = (s: AnimSlot, i: number) => (
    <SlotRow key={s.id} s={s} e={e} name={name} pid={pid} maps={maps} kind={kind} jump={jump} defaultOpen={i === 0 || kind?.representation === "frames" || kind?.representation === "rig2d"} mut={mut} approve={approve}
      onEdit={(url, path) => openEdit("slot:" + s.id, url, path, "image")} />
  );
  const hasConcept = stages.includes("concept");
  const hasAnim = stages.includes("animation") || e.slots.length > 0;
  const otherStages = stages.filter((s) => s !== "concept" && s !== "animation");

  return (
    <>
      {e.parent && <Link className="muted small" to={`/p/${pid}/e/${e.parent}`}>← {e.parent}</Link>}
      <header className="ehead">
        <div className="ehead-img stage-checker">{e.thumb ? <img src={thumbUrl(e.thumb, 240)} alt="" /> : null}</div>
        <div className="ehead-main">
          <h1>{name} {e.archived && <span className="badge">{t("entity.archivedBadge")}</span>}</h1>
          <div className="row wrap gap">
            <span className="chip">{kind?.icon} {pickName(kind?.names, lang, e.kind)}</span>
            {stages.map((s) => <span key={s} className="chip"><StateDot state={e.stages[s] ?? "missing"} /> {t("stage." + s) === "stage." + s ? s : t("stage." + s)}</span>)}
          </div>
        </div>
        <div className="row gap">
          <button className="btn btn-primary" onClick={nextPending} disabled={finding}>{t("review.next")} →</button>
          <AtButton mention={mention(pid, "entity", e.id, name)} className="at-lg" />
          {e.archived ? <button className="btn" onClick={restore}>{t("action.restore")}</button> : <button className="btn" onClick={archive}>{t("action.archive")}</button>}
        </div>
      </header>

      {e.family.length > 1 && (
        <nav className="levels" aria-label={t("entity.levels")}>
          {e.family.map((f) => (
            <Link key={f.id} to={`/p/${pid}/e/${f.id}`} className={`level ${f.id === e.id ? "on" : ""}`}>
              <b>{f.level ?? "·"}</b><span>{pickName(f.names, lang, f.id)}</span>
              <span className="dots">{(kindById(project, f.kind)?.stages ?? []).map((s) => <StateDot key={s} state={f.stages[s] ?? "missing"} />)}</span>
            </Link>
          ))}
        </nav>
      )}

      <details className="card details">
        <summary>{t("app.details")}</summary>
        <dl className="kv">
          <dt>{t("entity.id")}</dt><dd>{e.id}</dd>
          <dt>{t("entity.path")}</dt><dd className="mono">{e.path}</dd>
          {e.costTotal !== undefined && <><dt>{t("entity.cost")}</dt><dd>${e.costTotal.toFixed(2)}</dd></>}
          {Object.entries(e.fields).map(([k, v]) => <div key={k} className="kvrow"><dt>{k}</dt><dd>{String(v)}</dd></div>)}
          {otherStages.map((s) => <div key={s} className="kvrow"><dt>{t("stage." + s) === "stage." + s ? s : t("stage." + s)}</dt><dd><StateBadge state={e.stages[s] ?? "missing"} /></dd></div>)}
        </dl>
      </details>

      {hasConcept && <ConceptBlock e={e} name={name} pid={pid} maps={maps} mut={mut} approve={approve} onEdit={(url, path) => openEdit("concept", url, path, "image")} />}
      {e.model && (
        <section className="card block"><div className="block-head"><h2>{t("stage.model")} <StateBadge state={e.model.state} /></h2></div>
          <Viewer media={e.model.media} rig={kind?.representation === "rig2d"} /></section>
      )}
      {hasAnim && (
        <section className="card block">
          <div className="block-head"><h2>{t("anim.title")}</h2><button className="btn" onClick={() => setAddingSlot(true)}>＋ {t("anim.add")}</button></div>
          {e.slots.length === 0 && <div className="empty">{t("app.empty")}</div>}
          {e.slots.filter((s) => s.versions.length > 0).map((s, i) => slotRow(s, i))}
          {e.slots.some((s) => s.versions.length === 0) && (
            <details className="round-old"><summary>{t("anim.emptySlots", { n: e.slots.filter((s) => s.versions.length === 0).length })}</summary>
              {e.slots.filter((s) => s.versions.length === 0).map((s, i) => slotRow(s, i))}</details>
          )}
        </section>
      )}

      {e.children.length > 0 && (
        <section className="card block"><h2>{t("entity.children")}</h2>
          <div className="grid grid-sm">{e.children.map((c) => <EntityCard key={c.id} e={c} kind={kindById(project, c.kind)} pid={pid} />)}</div></section>
      )}
      {nothing && <div className="callout" role="status">{t("review.none")}</div>}
      <History pid={pid} id={e.id} />
      {addingSlot && <AddSlot onClose={() => setAddingSlot(false)} onAdd={async (def) => { const r = await mut("/slots", def); if (r) setAddingSlot(false); }} />}
      {editor && <PluginHost target={editor} onClose={() => setEditor(null)} />}
    </>
  );
}

/** Short name of a concept round or option as the API writes it: "r2/A" → "2A", "r2" → "round 2". */
export function conceptName(rounds: ConceptRound[], ref: string, t: (k: string, p?: Record<string, string | number>) => string): string {
  const hit = conceptRef(rounds, ref);
  return !hit ? ref : hit.option ? `${hit.round.round}${hit.option.key}` : t("concept.roundName", { n: hit.round.round });
}

/** The option the header buttons are about: the chosen one, or, once a newer round answers a redo or came after the approval, the one in that round (chosen, or its only one). */
export function conceptShown(c: EntityDetail["concept"]): { round: ConceptRound; option: ConceptOption } | undefined {
  const at = c.pick; const round = at && c.rounds.find((r) => (at.roundId !== undefined ? r.id === at.roundId : r.round === at.round)); const option = round?.options.find((o) => o.key === at!.key);
  const id = c.answeredBy ?? c.newer; const newer = id ? c.rounds.find((r) => r.id === id) : undefined;
  if (newer && round !== newer) return newer.options.length === 1 ? { round: newer, option: newer.options[0] } : undefined;
  return round && option ? { round, option } : undefined;
}
/** An option has its own Approve unless it is approved (also beside a newer round) or the header button is already about it (an old pick is not, once a newer round answers). */
export const canApprove = (c: EntityDetail["concept"], r: ConceptRound, o: ConceptOption): boolean => {
  const isPick = c.pick?.key === o.key && (c.pick.roundId !== undefined ? c.pick.roundId === r.id : c.pick.round === r.round);
  return !isPick || (c.state !== "approved" && !(c.newer && c.stillApproved) && conceptShown(c)?.option !== o);
};
const optionRef = (r: ConceptRound, o: ConceptOption) => `${r.id}/${o.key}`;
/** The concept an animation is compared with: the chosen option, else the one the concept header is about. */
export function conceptOf(c: EntityDetail["concept"]): string | undefined {
  const hit = c.pick ? conceptRef(c.rounds, `${c.pick.roundId ?? `r${c.pick.round}`}/${c.pick.key}`) : undefined;
  if (hit?.option) return optionRef(hit.round, hit.option);
  const shown = conceptShown(c); return shown && optionRef(shown.round, shown.option);
}
/** Every option as a version, oldest first, so two of them can be compared. */
const conceptVersions = (rounds: ConceptRound[]): VersionInfo[] => rounds.flatMap((r) => r.options.map((o) => ({ id: optionRef(r, o), path: o.path, media: { type: "image" as const, urls: [o.url] } })));

function ConceptBlock({ e, name, pid, maps, mut, approve, onEdit }: { e: EntityDetail; name: string; pid: string; maps: MapItem[]; mut: Mut; approve: Approve; onEdit: (url: string, path: string) => void }) {
  const { t } = useT();
  const c = e.concept;
  const fresh = c.answeredBy ?? c.newer;
  // newest first; the round that answers a redo or came after the approval is never folded away
  const rounds = [...c.rounds].sort((a, b) => Number(b.id === fresh) - Number(a.id === fresh) || b.round - a.round);
  const refName = (ref: string) => conceptName(c.rounds, ref, t);
  const sendBack = (version?: string) => void mut("/status", { target: "concept", ...redoBody(version) });
  const front = conceptShown(c);
  const backRef = front ? optionRef(front.round, front.option) : fresh ?? rounds[0]?.id;
  const openRedo = c.state === "redo" ? c.redoOn : undefined;
  const [comparing, setComparing] = useState<[string, string] | null>(null);
  const [onMap, setOnMap] = useState(false);
  /** First option (or the option itself) of a round or option reference. */
  const optionOf = (ref: string | undefined) => { const hit = ref ? conceptRef(c.rounds, ref) : undefined; const o = hit?.option ?? hit?.round.options[0]; return hit && o ? optionRef(hit.round, o) : undefined; };
  const asked = optionOf(c.newer ? c.stillApproved : c.redoOn), answer = front && fresh ? optionRef(front.round, front.option) : optionOf(fresh);
  const kept = c.newer && c.stillApproved ? conceptRef(c.rounds, c.stillApproved) : undefined;
  const allOptions = rounds.flatMap((r) => r.options.map((o) => o.url));
  const picked = (r: ConceptRound, key: string) => !!c.pick && c.pick.key === key && (c.pick.roundId !== undefined ? c.pick.roundId === r.id : c.pick.round === r.round);
  const renderRound = (r: ConceptRound, ri: number) => (
        <div key={r.id ?? `${r.round}-${ri}`} className="round">
          <div className="round-head"><b>{t("concept.round", { n: r.round })}</b>{(r.model === "edit" || r.options.some((o) => o.model === "edit")) && <span className="badge badge-edit">{t("concept.editBadge")}</span>}
            <span className="muted small">{r.time?.slice(0, 16).replace("T", " ")}</span></div>
          <div className="options">
            {r.options.map((o, oi) => (
              <figure key={`${o.key}-${oi}`} className={`option ${picked(r, o.key) ? "picked" : ""}`}>
                <button className="option-img stage-checker" onClick={() => openImage(o.url, allOptions)} aria-label={`${r.round}${o.key}`}><img src={thumbUrl(o.url, 480)} alt="" loading="lazy" /></button>
                <figcaption style={{ flexWrap: "wrap" }}>
                  <b>{o.key}</b>{o.model === "edit" && <span className="badge badge-edit">{t("concept.editBadge")}</span>}
                  <span className="grow" />
                  {picked(r, o.key)
                    ? <button className="btn btn-ok" title={t("action.unpick")} aria-label={`${t("concept.picked")} — ${t("action.unpick")}`} onClick={() => mut("/concept/pick", { clear: true })}>✓ {t("concept.picked")}</button>
                    : <button className="btn btn-primary" onClick={() => mut("/concept/pick", { round: r.round, roundId: r.id, key: o.key })}>{t("action.pick")}</button>}
                  <button className="btn" onClick={() => onEdit(o.url, o.path)}>{t("action.edit")}</button>
                  <button className="btn" title={t("tools.openOn")} aria-label={`${t("tools.openOn")}: ${r.round}${o.key}`}
                    onClick={() => openTools({ pid, ref: { kind: "concept", entity: e.id, round: r.round, roundId: r.id, key: o.key }, media: mediaOfPath(o.path) ?? "image", label: `${name} · ${t("concept.title")} ${r.round}${o.key}`, thumb: o.url })}>🛠</button>
                  <AtButton mention={mention(pid, "concept", e.id, `${name} · ${r.round}${o.key}`, { version: `r${r.round}${o.key}` })} />
                  {canApprove(c, r, o) && <button className="btn btn-ok" style={{ flexBasis: "100%" }} onClick={() => approve("concept", optionRef(r, o), o)}>✓ {t("action.approveThis", { id: `${r.round}${o.key}` })}</button>}
                  {openRedo === optionRef(r, o)
                    ? <span className="badge badge-redo" style={{ flexBasis: "100%" }}>↺ {t("review.sentBack", { id: `${r.round}${o.key}` })}</span>
                    : <button className="btn" style={{ flexBasis: "100%" }} onClick={() => sendBack(optionRef(r, o))}>↺ {t("action.sendBackThis", { id: `${r.round}${o.key}` })}</button>}
                </figcaption>
              </figure>
            ))}
          </div>
          <details className="sub"><summary>{t("app.details")}</summary>
            <dl className="kv"><dt>{t("concept.model")}</dt><dd>{r.model ?? "-"}</dd><dt>{t("concept.cost")}</dt><dd>{r.cost !== undefined ? `$${r.cost.toFixed(2)}` : "-"}</dd>
              <dt>{t("entity.path")}</dt><dd className="mono">{r.path}</dd>{r.prompt && <><dt>{t("concept.prompt")}</dt><dd>{r.prompt}</dd></>}</dl></details>
        </div>
  );
  return (
    <section className="card block" id="rv-concept">
      <div className="block-head">
        <h2>{t("concept.title")} <StateBadge state={c.state} /></h2>
        <ReviewButtons state={c.state} shown={front && `${front.round.round}${front.option.key}`} isPick={c.state === "approved"} back={backRef && refName(backRef)} sent={!!openRedo && openRedo === backRef}
          keep={kept?.option && { id: refName(kept.ref), onKeep: () => approve("concept", kept.ref, kept.option) }}
          onApprove={() => front && approve("concept", optionRef(front.round, front.option), front.option)} onUnapprove={() => mut("/status", { target: "concept", state: "pending" })} onRedo={() => sendBack(backRef)} />
      </div>
      {front && maps.length > 0 && <div className="row"><button className="btn" onClick={() => setOnMap(true)}>🗺 {t("scene.open")}</button></div>}
      <RedoLine x={c} name={refName} onCompare={asked && answer && asked !== answer ? () => setComparing([asked, answer]) : undefined} />
      {rounds.length === 0 && <div className="empty">{t("concept.noRounds")}</div>}
      {rounds.slice(0, 1).map((r, ri) => renderRound(r, ri))}
      {rounds.length > 1 && (
        <details className="round-old"><summary>{t("concept.oldRounds", { n: rounds.length - 1 })}</summary>
          {rounds.slice(1).map((r, ri) => (
            <details key={r.id ?? `${r.round}-${ri}`} className="round-fold"><summary>{t("concept.roundSummary", { n: r.round, k: r.options.length })}{r.options.some((o) => picked(r, o.key)) && <span className="badge badge-approved">{t("concept.picked")}</span>}</summary>{renderRound(r, ri + 1)}</details>
          ))}</details>
      )}
      {rounds.length > 0 && <ItemNote state={c.state} value={c.note ?? ""} answered={noteIsOld(c)} onSave={(note) => mut("/status", { target: "concept", note })} />}
      {comparing && <CompareVersions versions={conceptVersions(c.rounds)} pair={comparing} name={refName} pick={c.pick && optionOf(`${c.pick.roundId ?? `r${c.pick.round}`}/${c.pick.key}`)} approved={c.state === "approved" || !!c.stillApproved} sent={openRedo}
        title={`${name} · ${t("concept.title")}`} onApprove={(ref) => { const hit = conceptRef(c.rounds, ref); if (hit?.option) approve("concept", optionRef(hit.round, hit.option), hit.option); }} onRedo={sendBack} onClose={() => setComparing(null)} />}
      {onMap && front && <ScenePreview pid={pid} id={e.id} name={name} version={conceptVersions([{ ...front.round, options: [front.option] }])[0]} maps={maps} title={`${name} · ${t("concept.title")} ${front.round.round}${front.option.key} · ${t("scene.open")}`} onClose={() => setOnMap(false)} />}
    </section>
  );
}

/** The version on screen: the one the person opened, else the answer to their request, else the new one beside an approved one, else the one they sent back, else the chosen one, else the newest. */
export function slotShown(s: AnimSlot, opened?: string): VersionInfo | undefined {
  const by = (id?: string) => (id ? s.versions.find((v) => v.id === id) : undefined);
  return by(opened) ?? by(s.answeredBy) ?? by(s.newer) ?? by(s.redoOn) ?? by(s.pick) ?? s.versions.at(-1);
}

function SlotRow({ s, e, name, pid, maps, kind, defaultOpen, jump, mut, approve, onEdit }: { jump?: string; s: AnimSlot; e: EntityDetail; name: string; pid: string; maps: MapItem[]; kind?: KindDef; defaultOpen: boolean; mut: Mut; approve: Approve; onEdit: (url: string, path: string) => void }) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { if (jump === s.id) setOpen(true); }, [jump, s.id]);
  const [viewId, setViewId] = useState<string | undefined>(undefined);
  const frame = useRef<{ i: number; url: string }>({ i: 0, url: "" });
  const view: VersionInfo | undefined = slotShown(s, viewId);
  const label = `${name} · ${pickName(s.names, lang, s.id)}`;
  const target = "slot:" + s.id;
  const [comparing, setComparing] = useState<[string, string] | null>(null);
  const [onMap, setOnMap] = useState(false);
  const [removing, setRemoving] = useState(false);
  const canCompare = comparable(s.versions).map((v) => v.id);
  const sendBack = (id?: string) => void mut("/status", { target, ...redoBody(id) });
  const openRedo = s.state === "redo" ? s.redoOn : undefined;
  const approveVersion = (id: string) => approve(target, id, s.versions.find((v) => v.id === id));
  const kept = s.newer && s.versions.some((v) => v.id === s.stillApproved) ? s.stillApproved : undefined;
  const [from, to] = s.newer ? [s.stillApproved, s.newer] : [s.redoOn, s.answeredBy];
  const [seek, setSeek] = useState<{ frame: number }>();
  const concept = conceptOf(e.concept);
  const conceptRefs = conceptVersions(e.concept.rounds); const isConcept = (id: string) => conceptRefs.some((v) => v.id === id);
  const versionName = (id: string) => (isConcept(id) ? `${t("concept.title")} ${conceptName(e.concept.rounds, id, t)}` : id);
  const compareConcept = concept && view && canCompare.includes(view.id) ? () => setComparing([concept, view.id]) : undefined;
  const askAgent = (a: string, b: string) => {
    for (const id of [a, b]) {
      if (isConcept(id)) { const n = conceptName(e.concept.rounds, id, t); addMention(mention(pid, "concept", e.id, `${name} · ${n}`, { version: id })); }
      else addMention(mention(pid, "slot", e.id, `${label} ${id}`, { slot: s.id, version: id }));
    }
    const ask = t("compare.askText"), typed = useStudio.getState().draft.trimEnd();
    setDraft(!typed ? ask : typed.includes(ask) ? typed : `${typed}\n${ask}`); setComparing(null);
  };
  const rig = kind?.representation === "rig2d";
  const addMention = useStudio((x) => x.addMention), setDraft = useStudio((x) => x.setDraft);
  return (
    <div className="slot" id={"rv-slot:" + s.id}>
      <div className="slot-head">
        <button className="slot-toggle" onClick={() => setOpen(!open)} aria-expanded={open}><span>{open ? "▾" : "▸"}</span> <b>{pickName(s.names, lang, s.id)}</b></button>
        <StateDot state={s.state} />
        {s.directions && s.directions.length > 0 && <span className="muted small">{s.directions.join(" · ")}</span>}
        {s.loop && <span className="badge">↻</span>}
        {s.custom && <span className="badge">{t("anim.custom")}</span>}
        <span className="grow" />
        <AtButton mention={mention(pid, "slot", e.id, view ? `${label} ${view.id}` : label, { slot: s.id, version: view?.id })} />
      </div>
      {open && (
        <div className="slot-body">
          {view ? (
            <div className="slot-view"><Viewer media={view.media} loop={!!s.loop} rig={rig} compact seek={seek} onFrame={(i, url) => { frame.current = { i, url }; }} /></div>
          ) : <div className="empty">{t("anim.noVersions")}<br />
            <button className="btn btn-primary" onClick={() => addMention(mention(pid, "slot", e.id, label, { slot: s.id }), { text: t("anim.genPrompt", { name: pickName(s.names, lang, s.id), entity: name }) })}>✨ {t("anim.gen")}</button></div>}
          <div className="slot-side">
            {s.versions.length > 0 && (
              <div className="row wrap gap" role="group" aria-label={t("anim.version")}>
                {s.versions.map((v) => (
                  <button key={v.id} className={`chip ${view?.id === v.id ? "on" : ""}`} onClick={() => { setViewId(v.id); setSeek(undefined); }} aria-pressed={view?.id === v.id}>
                    {s.pick === v.id && "★ "}{openRedo === v.id && "↺ "}{v.id}{v.model === "edit" && <span className="badge badge-edit">{t("concept.editBadge")}</span>}
                  </button>
                ))}
                {canCompare.length > 1 && view && <button className="btn" onClick={() => setComparing(comparePair(canCompare, s.pick, view.id))}>⇄ {t("anim.compare")}</button>}
                {compareConcept && <button className="btn" onClick={compareConcept}>⇄ {t("compare.withConcept")}</button>}
                {maps.length > 0 && canStand(view) && <button className="btn" onClick={() => setOnMap(true)}>🗺 {t("scene.open")}</button>}
              </div>
            )}
            <RedoLine x={s} onCompare={from && to && canCompare.includes(from) && canCompare.includes(to) ? () => setComparing([from, to]) : undefined} />
            {view && (
              <div className="row wrap gap">
                {s.pick !== view.id && <button className="btn btn-primary" onClick={() => mut(`/slots/${seg(s.id)}/pick`, { version: view.id })}>{t("action.pick")} {view.id}</button>}
                <ReviewButtons state={s.state} shown={view.id} isPick={(s.pick ?? view.id) === view.id} sent={openRedo === view.id} keep={kept ? { id: kept, onKeep: () => approveVersion(kept) } : undefined} onApprove={() => approveVersion(view.id)} onUnapprove={() => mut("/status", { target, state: "pending" })} onRedo={() => sendBack(view.id)} />
                <button className="btn" onClick={() => {
                  const f = view.media.type === "frames" ? frame.current : { i: 0, url: view.media.urls[0] };
                  const url = f.url || view.media.urls[0];
                  onEdit(url, pathFromUrl(url, pid) || view.path);
                }} disabled={view.media.type !== "frames" && view.media.type !== "image"} title={t("anim.editFrame")}>{t("anim.editFrame")}</button>
                {(() => {
                  const m = versionMedia(view.media);
                  return <button className="btn" disabled={!m} title={m ? t("tools.openOn") : t("tools.noFiles")}
                    onClick={() => m && openTools({ pid, ref: { kind: "version", entity: e.id, slot: s.id, version: view.id }, media: m, label: `${label} ${view.id}`, thumb: m === "image" || m === "frames" ? view.media.urls[0] : undefined, fps: view.media.fps })}>🛠 {t("tools.button")}</button>;
                })()}
              </div>
            )}
            {view && <Checks key={view.id} checks={view.checks} note={openRedo === view.id ? s.note : undefined} onFrame={view.media.type === "frames" ? (frame) => setSeek({ frame }) : undefined}
              onSendBack={(text) => void mut("/status", { target, ...redoBody(view.id), addNote: text })} />}
            {view && (
              <details className="sub"><summary>{t("app.details")}</summary>
                <dl className="kv"><dt>{t("concept.model")}</dt><dd>{view.model ?? "-"}</dd><dt>{t("concept.cost")}</dt><dd>{view.cost !== undefined ? `$${view.cost.toFixed(2)}` : "-"}</dd>
                  {view.gate && <><dt>{t("anim.gate")}</dt><dd>{view.gate.pass ? t("anim.gatePass") : t("anim.gateFail")}{view.gate.score !== undefined && ` · ${view.gate.score.toFixed(1)}`}</dd></>}
                  <dt>{t("entity.path")}</dt><dd className="mono">{view.path}</dd>{view.note && <><dt>{t("concept.note")}</dt><dd>{view.note}</dd></>}</dl></details>
            )}
            {s.versions.length > 0 && <ItemNote state={s.state} value={s.note ?? ""} answered={noteIsOld(s)} onSave={(note) => mut("/status", { target, note })} />}
            {s.custom && <button className="btn btn-ghost danger" onClick={() => setRemoving(true)}>{t("anim.removeSlot")}</button>}
          </div>
        </div>
      )}
      {removing && <Modal title={t("anim.removeTitle", { name: label })} onClose={() => setRemoving(false)}>
        <p>{t(s.versions.length ? "anim.removeLoses" : "anim.removeEmpty")}</p>
        <div className="row end"><button className="btn" autoFocus onClick={() => setRemoving(false)}>{t("app.cancel")}</button>
          <button className="btn danger" onClick={() => { setRemoving(false); void mut(`/slots/${seg(s.id)}`, undefined, "del"); }}>{t("anim.removeSlot")}</button></div>
      </Modal>}
      {comparing && <CompareVersions versions={comparing.some(isConcept) ? [...conceptRefs, ...s.versions] : s.versions} pair={comparing} name={versionName} reference={isConcept} onAsk={comparing.some(isConcept) ? askAgent : undefined} loop={!!s.loop} pick={s.pick} approved={s.state === "approved" || !!s.stillApproved} sent={openRedo} title={label} onApprove={approveVersion} onRedo={sendBack} onClose={() => setComparing(null)} />}
      {onMap && canStand(view) && <ScenePreview pid={pid} id={e.id} name={name} version={view} loop={s.loop} maps={maps} title={`${label} ${view.id} · ${t("scene.open")}`} onClose={() => setOnMap(false)} />}
    </div>
  );
}

function AddSlot({ onClose, onAdd }: { onClose: () => void; onAdd: (def: { id: string; names: { en: string; vi?: string }; directions: string[]; loop: boolean }) => void }) {
  const { t } = useT();
  const [f, setF] = useState({ id: "", en: "", dirs: "", loop: false });
  const [loopTouched, setLoopTouched] = useState(false);
  const setName = (en: string) => setF((o) => ({ ...o, en, ...(loopTouched ? {} : { loop: /idle|walk|run|loop|breath|hover|fly|float|nghỉ|đi|chạy|bay/i.test(en) }) }));
  const [err, setErr] = useState("");
  return (
    <Modal title={t("anim.add")} onClose={onClose}>
      <form className="form" onSubmit={(ev) => {
        ev.preventDefault();
        const id = slugId(f.en);
        if (!f.en.trim()) return setErr(t("entity.name"));
        if (!/^[a-z0-9_]+$/i.test(id)) return setErr(t("anim.id") + " [a-z0-9_]");
        onAdd({ id, names: { en: f.en.trim() }, directions: f.dirs.split(",").map((x) => x.trim()).filter(Boolean), loop: f.loop });
      }}>
        <Field label={t("entity.name")}><input value={f.en} onChange={(x) => setName(x.target.value)} autoFocus placeholder="idle, attack, walk…" /></Field>
        <Field label={t("anim.directions")}><input value={f.dirs} placeholder={t("anim.directionsHint")} onChange={(x) => setF({ ...f, dirs: x.target.value })} /></Field>
        <label className="check"><input type="checkbox" checked={f.loop} onChange={(x) => { setLoopTouched(true); setF({ ...f, loop: x.target.checked }); }} /> {t("anim.loop")}</label>
        {err && <div className="callout callout-error">{err}</div>}
        <div className="row end"><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button><button className="btn btn-primary" type="submit">{t("app.add")}</button></div>
      </form>
    </Modal>
  );
}

function History({ pid, id }: { pid: string; id: string }) {
  const { t } = useT();
  const h = useApi<StudioEvent[]>(`/api/p/${seg(pid)}/history?entity=${seg(id)}`);
  return (
    <details className="card details"><summary>{t("entity.history")}</summary>
      {!h.data?.length ? <div className="muted small pad">{t("history.empty")}</div> : (
        <ul className="history">{h.data.slice(0, 12).map((ev, i) => <li key={i}><span className="mono">{ev.action}</span> <span className="muted small">{t("history.by", { who: ev.by })} · {ev.at.slice(0, 16).replace("T", " ")}{typeof ev.detail?.closedNote === "string" && ` · ${t("concept.noteClosed")}: ${ev.detail.closedNote}`}</span></li>)}</ul>
      )}
    </details>
  );
}
