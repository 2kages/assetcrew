import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { Async, AtButton, Field, MadeDetails, Modal, StateBadge, mention, slugId } from "../components/common";
import { Checks } from "../components/Checks";
import { PlayButton } from "../components/PlayButton";
import { ItemNote, noteIsOld, onScreen, redoBody, RedoLine, ReviewButtons } from "../components/Review";
import { useT } from "../i18n";
import { act, useStudio } from "../store";
import { pickName, seg, type AudioItem, type ReviewState, type Shown } from "../types";
import { useProject } from "../layout/project";
import { useQueryParam } from "../layout/urlState";
import { REVIEW_STATES } from "../types";
import { mediaOfPath, takePick } from "../tools/helpers";
import { openTools } from "../tools/ToolDialog";
import { audioPickIds, audioVersions } from "../../../../packages/schema/src/redo";
import { BulkBar, grouped, Inbox, NONE, OrgChips, OrgFilters, OrgTree, OrgViewSwitch, SelectBox, useOrgLabel, useOrgView } from "../components/Organize";

const KINDS: AudioItem["kind"][] = ["sound", "music", "voice"];

export function AudioPage() {
  const { project, reload: reloadProject } = useProject();
  const { t } = useT();
  const [archivedQ, setArchivedQ] = useQueryParam("archived");
  const archived = archivedQ === "1";
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useQueryParam("q");
  const [kindQ, setKindQ] = useQueryParam("kind");
  const [stateQ, setStateQ] = useQueryParam("state");
  const list = useApi<AudioItem[]>(`/api/p/${seg(project.id)}/audio`);
  const base = `/api/p/${seg(project.id)}/audio`;
  // reloaded after a refusal too: an approval is refused when the files are not the ones on this page any more
  const run = (fn: () => Promise<unknown>) => act(t("app.saving"), t("app.saved"), async () => { try { await fn(); } finally { list.reload(); } reloadProject(); });
  const setStatus = (a: AudioItem, body: AudioStatus) => run(() => api.post(`${base}/${seg(a.id)}/status`, body));

  const label = useOrgLabel();
  const needle = q.trim().toLowerCase();
  const pre = (list.data ?? []).filter((a) => (!kindQ || a.kind === kindQ) && (!stateQ || a.state === stateQ) && (!needle || a.id.toLowerCase().includes(needle) || Object.values(a.names).some((n) => n?.toLowerCase().includes(needle))
    || (typeof a.description === "string" ? [a.description] : Object.values(a.description ?? {})).some((d) => d?.toLowerCase().includes(needle))));
  const v = useOrgView<AudioItem>({ pid: project.id, domain: "audio", items: pre, level1: (a) => a.kind, level2: (a) => a.feature ?? a.category, text: (a) => a.id, ownFilters: false });
  const row = (a: AudioItem) => <Row key={a.id} a={a} pid={project.id} onStatus={setStatus} onArchive={() => run(() => api.del(`${base}/${seg(a.id)}`))} onRestore={() => run(() => api.post(`${base}/${seg(a.id)}/restore`))}
    selected={v.sel.has(a.id)} onSelect={() => v.toggle(a.id)} />;
  return (
    <div className="page">
      <h1>{t("audio.title")}</h1>
      <div className="toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />
        <select value={kindQ} onChange={(e) => setKindQ(e.target.value)} aria-label={t("audio.kind")}>
          <option value="">{t("audio.allKinds")}</option>{KINDS.map((k) => <option key={k} value={k}>{t("audio." + k)}</option>)}</select>
        <select value={stateQ} onChange={(e) => setStateQ(e.target.value)} aria-label={t("app.all")}>
          <option value="">{t("app.all")}</option>{REVIEW_STATES.map((x) => <option key={x} value={x}>{t("state." + x)}</option>)}</select>
        <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchivedQ(e.target.checked ? "1" : "")} /> {t("entity.showArchived")}</label>
        <span className="grow" /><button className="btn btn-primary" onClick={() => setAdding(true)}>＋ {t("audio.add")}</button>
      </div>
      <Undescribed n={undescribed(list.data ?? []).length} />
      <Async state={list}>{() => (
        <div className="org-layout">
          <aside className="org-side"><OrgTree v={v} title={t("org.tree")} /></aside>
          <div className="org-main">
            <div className="toolbar org-top"><OrgViewSwitch v={v} />
              <details className="org-side-mobile"><summary className="chip">☰ {v.l1 ? `${label(v.l1, "cat")}${v.l2 ? ` ▸ ${label(v.l2, "feat")}` : ""}` : t("org.tree")}</summary><OrgTree v={v} title={t("org.tree")} /></details></div>
            <OrgFilters v={v} own={false} />
            {v.view === "inbox" ? <Inbox v={v} thumb={() => undefined} name={(id) => id} render={(l) => <div className="card block">{l.map(row)}</div>} />
              : v.shown.length === 0 ? <div className="empty">{t("app.empty")}</div>
              : grouped(v).map((g) => (
                <section key={g.key} className="card block"><h2>{label(g.key, "cat")} <em className="muted small">{g.items.length}</em></h2>
                  {g.sub.length === 1 && g.sub[0].key === NONE ? g.items.map(row) : g.sub.map((f) => (
                    <details key={f.key} className="catbox" open={!!q || !!stateQ || g.sub.length === 1 || f.items.length <= 6}>
                      <summary className="cat">{f.key === NONE ? t("org.noFeature") : f.key} <em>{f.items.length}</em></summary>
                      {f.items.map(row)}</details>))}
                </section>))}
            <BulkBar v={v} actions={["approve", "redo", "tag", "move", "archive"]} shown={shownPick} after={list.reload} levelNames={{ cat: t("audio.kind"), feat: t("org.feature") }} />
          </div>
        </div>)}</Async>
      {adding && <AddAudio onClose={() => setAdding(false)} onAdd={(body) => run(async () => { await api.post(base, body); setAdding(false); })} />}
    </div>
  );
}

/** Sounds with something to play that do not say what they are for (`assetcrew lint` lists the same ones). */
export const undescribed = (list: AudioItem[]) => list.filter((a) => !a.archived && a.takes.length > 0 && !a.description);

/** Says how many sounds lack a description, and puts the request for them in the chat box (the person sends it). */
export function Undescribed({ n }: { n: number }) {
  const { t } = useT();
  if (!n) return null;
  const ask = () => {
    const text = t("audio.describeAsk"), typed = useStudio.getState().draft.trimEnd();
    useStudio.setState({ draft: !typed ? text : typed.includes(text) ? typed : `${typed}\n${text}`, chatOpen: true, chatCollapsed: false });
  };
  return <div className="callout callout-warn small row wrap gap audio-undescribed"><span className="grow">{t(n === 1 ? "audio.undescribedOne" : "audio.undescribed", { n })}</span><button className="btn" onClick={ask}>{t("audio.describe")}</button></div>;
}

type AudioStatus = { /** left out: only the note changes */ state?: ReviewState; pick?: string; note?: string; /** put after the open note */ addNote?: string; version?: string; files?: string[]; rev?: string; seen?: string[] };
/** Take id → the name on the buttons: "v02:A" → "v02 A". */
const takeName = (id: string) => id.replace(":", " ");
const within = (id: string, ref: string) => id === ref || id.startsWith(`${ref}:`);

/** The take the buttons are about: the one played or chosen last; else, once a newer version answers a redo or came after the approval, the take in it; else the chosen one. Undefined while there are several and none was heard. */
export function takeShown(a: AudioItem, heard?: string): string | undefined {
  const ids = audioPickIds(a);
  if (heard && ids.includes(heard)) return heard;
  const newer = a.answeredBy ?? a.newer; const from = newer ? ids.filter((x) => within(x, newer)) : ids;
  return from.includes(a.pick ?? "") ? a.pick : from.length === 1 ? from[0] : undefined;
}

/** Body of "approve this take": with its file and revision. `path`: the file that was played, when two files share the take id (A.wav next to A.mp3); the server refuses the one that would not ship. */
export const approveTake = (a: AudioItem, pick: string, path?: string): AudioStatus => {
  const same = a.takes.filter((tk) => !tk.id.startsWith("build:") && takePick(tk).pid === pick);
  return { state: "approved", pick, ...onScreen(same.find((tk) => tk.path === path) ?? same[0]), seen: audioVersions(a).map((v) => v.id) };
};
/** What approving in bulk is about: the chosen take, or the one in the version that came after the approval (none when it has several: the server refuses). */
export const shownPick = (a: AudioItem): Shown => { const at = a.newer ? takeShown(a) : a.pick; if (!at) return {}; const { pick, files, rev, seen } = approveTake(a, at); return { version: pick, files, rev, seen }; };

/** Choosing a take: an approval covers the take it was given for, so another one goes back to review. */
export const chooseTake = (a: AudioItem, pick: string): AudioStatus => ({ state: a.state === "missing" || (a.state === "approved" && a.pick !== pick) ? "pending" : a.state, pick });

export function Row({ a, pid: projectId, onStatus, onArchive, onRestore, selected, onSelect }: { a: AudioItem; pid: string; onStatus: (a: AudioItem, body: AudioStatus) => void; onArchive: () => void; onRestore: () => void; selected?: boolean; onSelect?: () => void }) {
  const { t, lang } = useT();
  const name = pickName(a.names, lang, a.id);
  const [played, setPlayed] = useState<{ pid: string; path: string }>(); const heard = played?.pid;
  const [comparing, setComparing] = useState(false);
  const cur = takeShown(a, heard);
  const back = cur ?? a.answeredBy ?? a.newer ?? audioVersions(a).at(-1)?.id;
  const openRedo = a.state === "redo" ? a.redoOn : undefined;
  const approve = (pick: string, path = played?.pid === pick ? played.path : undefined) => onStatus(a, approveTake(a, pick, path));
  const takesOf = (ref?: string) => (ref ? a.takes.filter((tk) => !tk.id.startsWith("build:") && within(takePick(tk).pid, ref)) : []);
  const kept = a.newer && a.stillApproved && takesOf(a.stillApproved).length ? a.stillApproved : undefined;
  const pair = a.newer ? [a.stillApproved, a.newer] : [a.redoOn, a.answeredBy];
  const desc = typeof a.description === "string" ? a.description : a.description && pickName(a.description, lang);
  return (
    <div className={`arow ${a.archived ? "is-archived" : ""}${selected ? " org-selected" : ""}`}>
      <div className="arow-head">{onSelect && <SelectBox on={!!selected} onChange={onSelect} label={t("org.selectItem", { name })} />}<b>{name}</b><StateBadge state={a.state} /><OrgChips x={a} catLabel={false} /><span className="grow" />
        {a.archived ? <button className="btn" onClick={onRestore}>{t("action.restore")}</button> : <>
          {(a.takes.length > 0 || a.state === "approved") && <ReviewButtons state={a.state} shown={cur && takeName(cur)} isPick={!cur || cur === a.pick} back={back && takeName(back)} sent={!!openRedo && openRedo === back} keep={kept ? { id: takeName(kept), onKeep: () => approve(kept) } : undefined}
            onApprove={() => cur && approve(cur)} onUnapprove={() => onStatus(a, { state: "pending" })} onRedo={() => onStatus(a, redoBody(back))} />}
          <button className="btn btn-ghost" onClick={onArchive}>{t("action.archive")}</button>
          <AtButton mention={mention(projectId, "audio", a.id, name)} /></>}
      </div>
      <RedoLine x={a} name={takeName} onCompare={pair.every((ref) => takesOf(ref).length) ? () => setComparing(true) : undefined} />
      {(desc || a.image || a.entity) && <div className="arow-info">
        {a.image && <img className="arow-img" src={`${a.image}${a.image.includes("?") ? "&" : "?"}w=160`} alt={name} loading="lazy" />}
        <div className="arow-desc">{desc && <p>{desc}</p>}
          {a.entity && <Link className="small" to={`/p/${seg(projectId)}/e/${seg(a.entity)}`}>{t("audio.entity")}: {a.entity}</Link>}</div>
      </div>}
      {a.takes.length === 0 ? <div className="muted small">{t("audio.noTakes")}</div> : (
        <div className="takes">{a.takes.map((tk) => { const { pid, v } = takePick(tk); return (
          <label key={tk.path || pid} className={`take ${a.pick === pid ? "picked" : ""}${cur === pid && a.takes.length > 1 ? " shown" : ""}`}>
            <PlayButton url={tk.url} label={`${name} ${v ? v + " " : ""}${tk.id}`} onPlay={() => setPlayed({ pid, path: tk.path })} />
            <input type="radio" name={"pick-" + a.id} checked={a.pick === pid} disabled={a.archived || tk.id.startsWith("build:")} onChange={() => { setPlayed({ pid, path: tk.path }); onStatus(a, chooseTake(a, pid)); }} />
            <span>{v ? `${v} · ` : ""}{t("audio.take")} {tk.id}{tk.seconds ? ` · ${tk.seconds}s` : ""}</span>
            {!tk.id.startsWith("build:") && <button type="button" className="btn btn-ghost take-tools" title={t("tools.openOn")} aria-label={`${t("tools.openOn")}: ${name} ${v ? v + " " : ""}${tk.id}`}
              onClick={(ev) => { ev.preventDefault(); openTools({ pid: projectId, ref: { kind: "take", audio: a.id, take: pid }, media: mediaOfPath(tk.path) ?? "audio", label: `${name} · ${v ? v + " · " : ""}${t("audio.take")} ${tk.id}` }); }}>🛠</button>}
          </label>
        ); })}</div>
      )}
      {!a.archived && a.takes.map((tk) => { const { pid } = takePick(tk); return tk.checks?.length && pid === cur ? (
        <Checks key={tk.path} checks={tk.checks} note={openRedo === pid ? a.note : undefined} onSendBack={(text) => onStatus(a, { ...redoBody(pid), addNote: text })} />) : null; })}
      {!a.archived && (a.state === "redo" || a.note) && <ItemNote state={a.state} value={a.note ?? ""} answered={noteIsOld(a)} onSave={(note) => onStatus(a, { note })} />}
      {comparing && <Modal title={t("anim.compareTitle", { name })} onClose={() => setComparing(false)} wide>
        <p className="muted small">{t("audio.compareHint")}</p>
        <div className="org-compare">{pair.map((ref, i) => ref && (
          <section key={ref} className="org-cand-col" aria-label={takeName(ref)}>
            <b>{takeName(ref)} <span className={`badge badge-${i ? "pending" : a.newer ? "approved" : "redo"}`}>{i ? t("org.new") : a.newer ? t("state.approved") : t("review.sentBackBadge")}</span></b>
            {takesOf(ref).map((tk) => { const { pid } = takePick(tk); return (
              <div key={pid} className="row gap wrap"><PlayButton url={tk.url} label={`${name} ${takeName(pid)}`} onPlay={() => setPlayed({ pid, path: tk.path })} /><span className="grow">{takeName(pid)}{tk.seconds ? ` · ${tk.seconds}s` : ""}</span>
                {(a.state === "approved" ? a.pick : a.stillApproved) === pid ? <span className="badge badge-approved">✓ {t("state.approved")}</span> : <button className="btn btn-ok" onClick={() => approve(pid, tk.path)}>✓ {t("action.approveThis", { id: takeName(pid) })}</button>}</div>
            ); })}
          </section>))}</div></Modal>}
      {!!a.versions?.length && <div className="row wrap gap">{a.versions.map((v) => <MadeDetails key={v.id ?? ""} p={v} title={`${t("app.details")}${v.id ? ` · ${v.id}` : ""}`} />)}</div>}
    </div>
  );
}

function AddAudio({ onClose, onAdd }: { onClose: () => void; onAdd: (b: unknown) => void }) {
  const { t } = useT();
  const [f, setF] = useState({ id: "", kind: "sound", category: "", en: "", vi: "" });
  const [err, setErr] = useState("");
  return (
    <Modal title={t("audio.add")} onClose={onClose}>
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        const id = slugId(f.en, "-");
        if (!f.en.trim()) return setErr(t("entity.name"));
        if (!/^[a-z0-9_-]+$/i.test(id)) return setErr(t("entity.id") + " [a-z0-9_-]");
        onAdd({ id, kind: f.kind, category: f.category || undefined, names: { en: f.en.trim() } });
      }}>
        <Field label={t("audio.kind")}><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{t("audio." + k)}</option>)}</select></Field>
        <Field label={t("entity.name")}><input value={f.en} onChange={(e) => setF({ ...f, en: e.target.value })} autoFocus /></Field>
        <Field label={t("audio.category")}><input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
        {err && <div className="callout callout-error">{err}</div>}
        <div className="row end"><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button><button className="btn btn-primary" type="submit">{t("app.create")}</button></div>
      </form>
    </Modal>
  );
}
