import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../api/hooks";
import { Async } from "../components/common";
import { PlayButton } from "../components/PlayButton";
import { useT } from "../i18n";
import { pickName, seg, thumbUrl, type AudioItem, type EntityDetail, type EntitySummary, type ToolInfo, type ToolMedia } from "../types";
import { useProject } from "../layout/project";
import { useQueryParam } from "../layout/urlState";
import { groupByPlugin, mediaOfPath, refKey, takePick, toolKey, versionMedia, type ToolRef } from "../tools/helpers";
import { ToolHead } from "../tools/ToolDialog";
import { ToolRunner } from "../tools/ToolRunner";

const ENTITY_MEDIA: ToolMedia[] = ["image", "frames", "video", "glb"];

export function ToolsPage() {
  const { project } = useProject();
  const { t } = useT();
  const tools = useApi<ToolInfo[]>(`/api/p/${seg(project.id)}/tools`);
  const [chosen, setChosen] = useQueryParam("tool");
  const panel = useRef<HTMLDivElement>(null);
  const pick = (k: string) => {
    setChosen(k);
    // phone: the run panel sits under the list
    setTimeout(() => { if (window.matchMedia("(max-width: 699px)").matches) panel.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, 40);
  };
  const settings = `/p/${seg(project.id)}/settings/plugins`;
  return (
    <div className="page">
      <h1>{t("tools.title")}</h1>
      <p className="muted page-lead">{t("tools.lead")}</p>
      <Async state={tools}>{(list) => {
        if (!list.length) return (
          <div className="empty stack">
            <b>{t("tools.none")}</b><span>{t("tools.noneHint")}</span>
            <span><Link className="btn" to={settings}>{t("tools.morePlugins")} →</Link></span>
          </div>
        );
        const tool = list.find((x) => toolKey(x) === chosen);
        return (
          <div className="tools-layout">
            <div className="stack">
              {groupByPlugin(list).map((g) => <ToolGroup key={g.plugin} group={g} chosen={chosen} onPick={pick} />)}
              <Link className="small" to={settings}>{t("tools.morePlugins")} →</Link>
            </div>
            <div ref={panel} className="tools-panel">
              {tool ? <RunPanel key={chosen} tool={tool} /> : <div className="card block"><div className="empty">{t("tools.pickTool")}</div></div>}
            </div>
          </div>
        );
      }}</Async>
    </div>
  );
}

function ToolGroup({ group, chosen, onPick }: { group: ReturnType<typeof groupByPlugin>[number]; chosen: string; onPick: (k: string) => void }) {
  const { t, lang } = useT();
  return (
    <section className="card block tool-group">
      <h2>{pickName(group.name, lang, group.plugin)}</h2>
      <ul className="listpick">
        {group.tools.map((x) => (
          <li key={x.id}>
            <button className={`tool-item ${toolKey(x) === chosen ? "on" : ""} ${x.available ? "" : "is-off"}`} aria-pressed={toolKey(x) === chosen} onClick={() => onPick(toolKey(x))}>
              <span className="row wrap gap"><b>{pickName(x.names, lang, x.id)}</b>
                {x.accepts.map((m) => <span key={m} className="tag tag-muted">{t("tools.media." + m)}</span>)}</span>
              {x.description && <span className="muted small">{typeof x.description === "string" ? x.description : pickName(x.description, lang)}</span>}
              {!x.available && <span className="warn small">⚠ {t("tools.whyUnavailable", { reason: x.reason ?? t("tools.unavailable") })}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Picked { ref: ToolRef; label: string; thumb?: string; fps?: number; media?: ToolMedia }

function RunPanel({ tool }: { tool: ToolInfo }) {
  const { project } = useProject();
  const { t } = useT();
  const [picked, setPicked] = useState<Picked | null>(null);
  return (
    <section className="card block">
      <ToolHead tool={tool} />
      <div className="tool-step"><span className="step-n">1</span><h3>{t("tools.stepAsset")}</h3></div>
      <AssetPicker accepts={tool.accepts} value={picked} onChange={setPicked} />
      <div className="tool-step"><span className="step-n">2</span><h3>{t("tools.stepRun")}</h3></div>
      {picked && (
        <div className="tool-asset">
          {picked.thumb && <span className="mini stage-checker"><img src={thumbUrl(picked.thumb, 160)} alt="" /></span>}
          <b className="grow">{picked.label}</b>
        </div>
      )}
      <ToolRunner pid={project.id} tool={tool} target={picked?.ref ?? null} fps={picked?.fps} media={picked?.media} />
    </section>
  );
}

/** Choose what to run on: an entity's concept option or slot version, or an audio take; only what the tool accepts. */
function AssetPicker({ accepts, value, onChange }: { accepts: ToolMedia[]; value: Picked | null; onChange: (p: Picked | null) => void }) {
  const { t } = useT();
  const forEntities = accepts.some((m) => ENTITY_MEDIA.includes(m));
  const forAudio = accepts.includes("audio");
  const [source, setSource] = useState<"entities" | "audio">(forEntities ? "entities" : "audio");
  return (
    <div className="stack">
      {forEntities && forAudio && (
        <div className="seg" role="group" aria-label={t("tools.stepAsset")}>
          <button className={source === "entities" ? "on" : ""} onClick={() => { setSource("entities"); onChange(null); }}>{t("nav.entities")}</button>
          <button className={source === "audio" ? "on" : ""} onClick={() => { setSource("audio"); onChange(null); }}>{t("nav.audio")}</button>
        </div>
      )}
      {!forEntities && !forAudio && <div className="empty">{t("tools.noSource")}</div>}
      {source === "entities" && forEntities && <EntitySource accepts={accepts} value={value} onChange={onChange} />}
      {source === "audio" && forAudio && <AudioSource value={value} onChange={onChange} />}
    </div>
  );
}

function SearchList<T extends { id: string }>({ items, chosen, onChoose, render, match, empty }: { items: T[]; chosen: string; onChoose: (id: string) => void; render: (x: T) => ReactNode; match: (x: T, q: string) => boolean; empty: string }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const shown = items.filter((x) => !q.trim() || match(x, q.trim().toLowerCase()));
  return (
    <div className="stack pick-list">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />
      {shown.length === 0 ? <div className="empty">{items.length ? t("app.empty") : empty}</div> : (
        <ul className="listpick pick-scroll">{shown.map((x) => (
          <li key={x.id}><button className={chosen === x.id ? "on" : ""} aria-pressed={chosen === x.id} onClick={() => onChoose(x.id)}>{render(x)}</button></li>
        ))}</ul>
      )}
    </div>
  );
}

function EntitySource({ accepts, value, onChange }: { accepts: ToolMedia[]; value: Picked | null; onChange: (p: Picked | null) => void }) {
  const { project } = useProject();
  const { t, lang } = useT();
  const ents = useApi<EntitySummary[]>(`/api/p/${seg(project.id)}/entities`);
  const [id, setId] = useState("");
  const kindName = (k: string) => pickName(project.kinds.find((x) => x.id === k)?.names, lang, k);
  return (
    <div className="pick-two">
      <Async state={ents}>{(all) => (
        <SearchList items={all.filter((e) => !e.archived)} chosen={id} onChoose={(x) => { setId(x); onChange(null); }} empty={t("tools.noEntities")}
          match={(e, q) => e.id.toLowerCase().includes(q) || Object.values(e.names).some((n) => n?.toLowerCase().includes(q))}
          render={(e) => <>
            <span className="mini stage-checker">{e.thumb && <img src={thumbUrl(e.thumb, 120)} alt="" />}</span>
            <span className="pick-text"><b>{pickName(e.names, lang, e.id)}</b><span className="muted small">{kindName(e.kind)}</span></span>
          </>} />
      )}</Async>
      {id ? <EntityAssets key={id} id={id} accepts={accepts} value={value} onChange={onChange} /> : <div className="empty">{t("tools.pickEntity")}</div>}
    </div>
  );
}

function EntityAssets({ id, accepts, value, onChange }: { id: string; accepts: ToolMedia[]; value: Picked | null; onChange: (p: Picked) => void }) {
  const { project } = useProject();
  const { t, lang } = useT();
  const d = useApi<EntityDetail>(`/api/p/${seg(project.id)}/entities/${seg(id)}`);
  return (
    <Async state={d}>{(e) => {
      const name = pickName(e.names, lang, e.id);
      const rounds = [...e.concept.rounds].sort((a, b) => b.round - a.round);
      const options = rounds.flatMap((r) => r.options.filter((o) => accepts.includes(mediaOfPath(o.path) ?? "image")).map((o) => ({ r, o })));
      const versions = e.slots.flatMap((s) => s.versions.map((v) => ({ s, v, m: versionMedia(v.media) })).filter((x) => x.m && accepts.includes(x.m)));
      const sel = value ? refKey(value.ref) : "";
      if (!options.length && !versions.length) return <div className="empty">{t("tools.nothingFits", { name })}</div>;
      return (
        <div className="stack asset-groups">
          {options.length > 0 && <div className="stack"><span className="muted small">{t("concept.title")}</span>
            <div className="asset-grid">{options.map(({ r, o }) => {
              const ref: ToolRef = { kind: "concept", entity: e.id, round: r.round, roundId: r.id, key: o.key };
              const pk = e.concept.pick;
              const picked = !!pk && pk.key === o.key && (pk.roundId ? pk.roundId === r.id : pk.round === r.round);
              return <AssetTile key={refKey(ref)} on={sel === refKey(ref)} thumb={o.url} label={`${r.round}${o.key}`} star={picked}
                onClick={() => onChange({ ref, label: `${name} · ${t("concept.title")} ${r.round}${o.key}`, thumb: o.url })} />;
            })}</div></div>}
          {versions.length > 0 && <div className="stack"><span className="muted small">{t("tools.versions")}</span>
            <div className="asset-grid">{versions.map(({ s, v, m }) => {
              const ref: ToolRef = { kind: "version", entity: e.id, slot: s.id, version: v.id };
              const thumb = m === "image" || m === "frames" ? v.media.urls[0] : undefined;
              const slot = pickName(s.names, lang, s.id);
              return <AssetTile key={refKey(ref)} on={sel === refKey(ref)} thumb={thumb} label={`${slot} · ${v.id}`} star={s.pick === v.id}
                sub={m === "frames" ? t("tools.frames", { n: v.media.urls.length }) : t("tools.media." + m)}
                onClick={() => onChange({ ref, label: `${name} · ${slot} ${v.id}`, thumb, fps: v.media.fps, media: m })} />;
            })}</div></div>}
        </div>
      );
    }}</Async>
  );
}

function AssetTile({ on, thumb, label, sub, star, onClick }: { on: boolean; thumb?: string; label: string; sub?: string; star?: boolean; onClick: () => void }) {
  return (
    <button className={`asset-tile ${on ? "on" : ""}`} aria-pressed={on} onClick={onClick}>
      <span className="asset-thumb stage-checker">{thumb ? <img src={thumbUrl(thumb, 240)} alt="" loading="lazy" /> : <span className="muted">◆</span>}</span>
      <span className="asset-label">{star && <span className="ok" aria-hidden>★ </span>}{label}</span>
      {sub && <span className="muted small">{sub}</span>}
    </button>
  );
}

function AudioSource({ value, onChange }: { value: Picked | null; onChange: (p: Picked | null) => void }) {
  const { project } = useProject();
  const { t, lang } = useT();
  const list = useApi<AudioItem[]>(`/api/p/${seg(project.id)}/audio`);
  const [id, setId] = useState("");
  const sel = value ? refKey(value.ref) : "";
  const a = list.data?.find((x) => x.id === id);
  const name = a ? pickName(a.names, lang, a.id) : "";
  return (
    <div className="pick-two">
      <Async state={list}>{(all) => (
        <SearchList items={all.filter((x) => !x.archived && x.takes.length > 0)} chosen={id} onChoose={(x) => { setId(x); onChange(null); }} empty={t("tools.noAudio")}
          match={(x, q) => x.id.toLowerCase().includes(q) || Object.values(x.names).some((n) => n?.toLowerCase().includes(q))}
          render={(x) => <span className="pick-text"><b>{pickName(x.names, lang, x.id)}</b><span className="muted small">{t("audio." + x.kind)} · {t("tools.takes", { n: x.takes.length })}</span></span>} />
      )}</Async>
      {!a ? <div className="empty">{t("tools.pickAudio")}</div> : (
        <div className="takes">{a.takes.filter((tk) => !tk.id.startsWith("build:")).map((tk) => {
          const { pid, v } = takePick(tk);
          const ref: ToolRef = { kind: "take", audio: a.id, take: pid };
          const label = `${v ? v + " · " : ""}${t("audio.take")} ${tk.id}`;
          const on = sel === refKey(ref);
          return (
            <div key={refKey(ref)} className={`take ${on ? "picked" : ""}`}>
              <PlayButton url={tk.url} label={`${name} ${label}`} />
              <button className="linklike take-pick" aria-pressed={on} onClick={() => onChange({ ref, label: `${name} · ${label}` })}>{a.pick === pid && "★ "}{label}{tk.seconds ? ` · ${tk.seconds}s` : ""}</button>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}
