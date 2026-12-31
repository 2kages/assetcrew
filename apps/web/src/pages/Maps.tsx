import { useState } from "react";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { Async, AtButton, MadeDetails, StateBadge, mention } from "../components/common";
import { PluginHost } from "../components/PluginHost";
import { ItemNote, noteIsOld, onScreen, redoBody, RedoLine, ReviewButtons } from "../components/Review";
import { useT } from "../i18n";
import { act } from "../store";
import { pathFromUrl, pickName, seg, thumbUrl, type MapItem, type ReviewState } from "../types";
import { useProject } from "../layout/project";
import { useQueryParam } from "../layout/urlState";
import { REVIEW_STATES } from "../types";

export function MapsPage() {
  const { project, reload: reloadProject } = useProject();
  const { t, lang } = useT();
  const maps = useApi<MapItem[]>(`/api/p/${seg(project.id)}/maps`);
  // reloaded after a refusal too: the files are not the ones on this page any more
  const setStatus = (m: MapItem, body: MapStatus) => act(t("app.saving"), t("app.saved"), async () => { try { await api.post(`/api/p/${seg(project.id)}/maps/${seg(m.id)}/status`, body); } finally { maps.reload(); } reloadProject(); });
  const [sel, setSel] = useState<string>();
  const [sent, setSent] = useState<string>(); // sent back on this page: stays in view for its note
  const [stateQ, setStateQ] = useQueryParam("state");
  return (
    <div className="page">
      <h1>{t("maps.title")}</h1>
      <div className="toolbar">
        <select value={stateQ} onChange={(e) => { setSent(undefined); setStateQ(e.target.value); }} aria-label={t("app.all")}>
          <option value="">{t("app.all")}</option>{REVIEW_STATES.map((x) => <option key={x} value={x}>{t("state." + x)}</option>)}</select></div>
      <Async state={maps}>{(all) => {
        const groups = groupMaps(all.filter((m) => inFilter(m, stateQ, sent)));
        const list = groups.flatMap((g) => g.items);
        const cur = list.find((m) => m.id === sel) ?? list[0];
        const item = (m: MapItem) => (
          <li key={m.id}><button className={m.id === cur.id ? "on" : ""} onClick={() => { if (m.id !== cur.id) setSent(undefined); setSel(m.id); }}>
            <span className="mini stage-checker">{m.thumb && <img src={thumbUrl(m.thumb, 160)} alt="" loading="lazy" />}</span>
            <span><MapName m={m} /><StateBadge state={m.state} /></span></button></li>
        );
        return list.length === 0 ? <div className="empty">{t("app.empty")}</div> : (
          <div className="split">
            {groups.length === 1 && !groups[0].id ? <ul className="listpick">{list.map(item)}</ul> : (
              <div className="listpick-groups">{groups.map((g) => (
                <details key={g.id ?? ""} className="mapgroup" open={g.items.some((m) => m.id === cur.id) || groups.length <= 3}>
                  <summary><b>{g.id ? pickName(g.names, lang, g.id) : t("maps.other")}</b> <span className="muted small">{g.items.length}</span></summary>
                  <ul className="listpick">{g.items.map(item)}</ul>
                </details>
              ))}</div>
            )}
            <MapView key={cur.id} m={cur} pid={project.id} onStatus={(b) => { if (b.state === "redo") { setSel(cur.id); setSent(cur.id); } setStatus(cur, b); }} />
          </div>
        );
      }}</Async>
    </div>
  );
}

/** The state filter. The map that was just sent back stays although its state changed: its note is written next. */
export const inFilter = (m: MapItem, state: string, sent?: string) => !state || m.state === state || (m.id === sent && m.state === "redo");

/** Groups in first-seen order (sorted by `order` inside); maps without a group go last. One group with no id = no grouping (flat list, as before). */
export function groupMaps(list: MapItem[]): { id?: string; names?: MapItem["groupNames"]; items: MapItem[] }[] {
  const by = new Map<string | undefined, MapItem[]>();
  for (const m of list) by.set(m.group, [...(by.get(m.group) ?? []), m]);
  const ungrouped = by.get(undefined); by.delete(undefined);
  const out = [...by].map(([id, items]) => ({ id, names: items.find((x) => x.groupNames)?.groupNames,
    items: items.map((m, i) => ({ m, i })).sort((a, b) => (a.m.order ?? a.i) - (b.m.order ?? b.i) || a.i - b.i).map((x) => x.m) }));
  if (ungrouped) out.push({ id: undefined, names: undefined, items: ungrouped });
  return out;
}

function MapName({ m }: { m: MapItem }) {
  const { lang } = useT();
  return <b className="block">{pickName(m.names, lang, m.id)}</b>;
}

type MapStatus = { /** left out: only the note changes */ state?: ReviewState; note?: string; files?: string[]; rev?: string };

export function MapView({ m, pid, onStatus }: { m: MapItem; pid: string; onStatus: (b: MapStatus) => void }) {
  const { t, lang } = useT();
  const [nat, setNat] = useState<{ w: number; h: number }>();
  const [on, setOn] = useState<Set<string>>(new Set());
  const [showSpots, setShowSpots] = useState(true);
  const [editor, setEditor] = useState(false);
  const name = pickName(m.names, lang, m.id);
  const pct = (v: number, of: number) => (v / of) * 100 + "%";
  return (
    <section className="card block map-view">
      <div className="row gap wrap"><h2>{name}</h2><StateBadge state={m.state} /><span className="grow" />
        <button className="btn" onClick={() => setEditor(true)} disabled={!m.image}>{t("maps.openEditor")}</button>
        <AtButton mention={mention(pid, "map", m.id, name)} /></div>
      {(!!m.files?.length || m.state === "approved") && <ReviewButtons state={m.state} shown="" isPick onApprove={() => onStatus({ state: "approved", ...onScreen(m) })} onUnapprove={() => onStatus({ state: "pending" })} onRedo={() => onStatus({ ...redoBody(), ...onScreen(m) })} />}
      <RedoLine x={m} name={() => t("maps.replaced")} />
      {(m.state === "redo" || m.note) && <ItemNote state={m.state} value={m.note ?? ""} answered={noteIsOld(m)} onSave={(note) => onStatus({ note })} />}
      {!!m.usedBy?.length && <div className="row gap wrap small"><span className="muted">{t("maps.usedBy")}:</span>{m.usedBy.map((u) => <span key={u} className="chip">{u}</span>)}</div>}
      {!m.image && m.tiles?.length && m.size ? (
        <div className="mapstage stage-dark">
          <div className="maparea maptiles" style={{ aspectRatio: `${m.size[0]} / ${m.size[1]}` }}>
            {m.tiles.map((tl) => <img key={tl.url} src={tl.url} alt="" loading="lazy" style={{ left: pct(tl.x, m.size![0]), top: pct(tl.y, m.size![1]), width: pct(tl.w, m.size![0]), height: pct(tl.h, m.size![1]) }} />)}
          </div>
        </div>
      ) : !m.image ? <div className="empty">{t("maps.noImage")}</div> : (
        <div className="mapstage stage-dark">
          <div className="maparea">
            <img src={m.image} alt={name} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
            {nat && m.layers?.filter((l) => on.has(l.id)).map((l) => <img key={l.id} className="layer" src={l.url} alt="" style={{ left: pct(l.x, nat.w), top: pct(l.y, nat.h), width: pct(l.w, nat.w), height: pct(l.h, nat.h) }} />)}
            {nat && m.paths?.length ? <svg className="mappaths" viewBox={`0 0 ${nat.w} ${nat.h}`} preserveAspectRatio="none">{m.paths.map((p) => <polyline key={p.id} points={p.points.map((q) => q.join(",")).join(" ")} />)}</svg> : null}
            {nat && showSpots && m.spots?.map((s, i) => <i key={i} className="spot" style={{ left: pct(s.x, nat.w), top: pct(s.y, nat.h) }}>{i + 1}</i>)}
          </div>
        </div>
      )}
      <div className="row gap wrap">
        {!!m.layers?.length && (
          <details className="layers"><summary>{t("maps.layers")} ({on.size}/{m.layers.length})</summary>
            <div className="row gap wrap"><button className="btn" onClick={() => setOn(new Set(m.layers!.map((l) => l.id)))}>{t("app.all")}</button><button className="btn" onClick={() => setOn(new Set())}>{t("app.none")}</button></div>
            <div className="row gap wrap">{m.layers.map((l) => (
              <label key={l.id} className="check"><input type="checkbox" checked={on.has(l.id)} onChange={() => setOn((o) => { const n = new Set(o); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /> {l.id}</label>
            ))}</div></details>
        )}
        {m.made && <MadeDetails p={m.made} />}
        {!!m.spots?.length && <label className="check"><input type="checkbox" checked={showSpots} onChange={(e) => setShowSpots(e.target.checked)} /> {t("maps.spots")} ({m.spots.length})</label>}
      </div>
      {editor && m.image && <PluginHost onClose={() => setEditor(false)} target={{ accepts: "map", ctx: { project: pid, entity: m.id, target: "map", baseUrl: m.image, basePath: pathFromUrl(m.image, pid) || m.path, save: async () => {} } }} />}
    </section>
  );
}
