import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { Async, AtButton, Field, Modal, StateBadge, StateDot, mention } from "../components/common";
import { Markdown } from "../chat/Markdown";
import { openImage } from "../components/ImageLightbox";
import { useT } from "../i18n";
import { act, useStudio } from "../store";
import { pickName, REVIEW_STATES, seg, thumbUrl, type DesignSystem, type DsItem, type DsSection, type MentionRef, type ReviewState, type UiComponent, type UiKit, type UiToken } from "../types";
import { useProject } from "../layout/project";
import { useQueryParam } from "../layout/urlState";
import { uiOnScreen, uiSeen } from "../../../../packages/schema/src/redo";
import { ItemNote, noteIsOld, redoBody, RedoLine, ReviewButtons } from "../components/Review";
import { applyOps, BulkBar, grouped, Inbox, NONE, OrgChips, OrgFilters, OrgTree, OrgViewSwitch, SelectBox, useOrgLabel, useOrgView } from "../components/Organize";

/** Open a fresh chat session with a server-written brief in the composer (the user picks the model and sends). */
function openAgentChat(brief: string, chips: MentionRef[] = []) {
  useStudio.setState({ sessionId: null, chips, draft: brief, chatOpen: true, chatCollapsed: false });
}
const askBrief = (pid: string, body: object) => api.post<{ brief: string }>(`/api/p/${seg(pid)}/design/brief`, body);

export function GameUi() {
  const { project } = useProject();
  const { t } = useT();
  const [tabQ, setTab] = useQueryParam("tab", "design");
  const tab = tabQ === "components" ? "components" : "design";
  const ui = useApi<UiKit>(`/api/p/${seg(project.id)}/ui`);
  return (
    <div className="page">
      <h1>{t("ui.title")}</h1>
      <div className="seg seg-lg" role="tablist">
        <button role="tab" aria-selected={tab === "design"} className={tab === "design" ? "on" : ""} onClick={() => setTab("design")}>{t("ui.tabDesign")}</button>
        <button role="tab" aria-selected={tab === "components"} className={tab === "components" ? "on" : ""} onClick={() => setTab("components")}>{t("ui.tabComponents")}</button>
      </div>
      <Async state={ui}>{(kit) => tab === "design" ? <Design kit={kit} pid={project.id} reload={ui.reload} toComponents={() => setTab("components")} /> : <Components kit={kit} pid={project.id} reload={ui.reload} />}</Async>
    </div>
  );
}

// ---- design system -------------------------------------------------------------
/** Overview card: how complete the design system is, and one button to build / complete it with an agent. */
export function DesignCard({ pid }: { pid: string }) {
  const { t } = useT();
  const d = useApi<DesignSystem>(`/api/p/${seg(pid)}/design`);
  const [busy, setBusy] = useState(false);
  if (!d.data) return null;
  const filled = d.data.sections.filter((s) => s.state !== "missing").length; const total = d.data.sections.length;
  const errors = d.data.problems.filter((p) => p.level === "error").length;
  const build = async () => { setBusy(true); try { openAgentChat((await askBrief(pid, {})).brief); } finally { setBusy(false); } };
  return (
    <section className="card block ds-card">
      <div className="row gap wrap">
        <div className="grow"><h2>{t("ds.title")}</h2>
          <div className="small">{t("ds.filled", { n: filled, m: total })}{errors ? <span className="err"> · {t("ds.errors", { n: errors })}</span> : null}</div></div>
        <Link className="btn" to={`/p/${seg(pid)}/ui`}>{t("ds.open")}</Link>
        {filled < total && <button className="btn btn-primary" disabled={busy} onClick={build}>🤖 {filled <= 2 ? t("ds.buildAgent") : t("ds.completeAgent")}</button>}
      </div>
      <div className="ds-progress"><i style={{ width: `${(filled / Math.max(1, total)) * 100}%` }} /></div>
    </section>
  );
}

function Design({ kit, pid, reload, toComponents }: { kit: UiKit; pid: string; reload: () => void; toComponents: () => void }) {
  const { t, lang } = useT();
  const d = kit.design;
  const filled = d.sections.filter((s) => s.state !== "missing").length;
  const errors = d.problems.filter((p) => p.level === "error"); const warns = d.problems.filter((p) => p.level === "warn");
  const [busy, setBusy] = useState(false);
  const build = async () => { setBusy(true); try { openAgentChat((await askBrief(pid, {})).brief); } finally { setBusy(false); } };
  return (
    <>
      <section className="card block ds-head">
        <div className="row gap wrap ds-head-row">
          <div className="grow">
            <h2>{d.names ? pickName(d.names, lang) : t("ds.title")}{d.version && <em className="muted small"> · {d.version}</em>}</h2>
            <p className="muted small">{t("ds.intro")}</p>
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={build}>🤖 {filled <= 2 ? t("ds.buildAgent") : t("ds.completeAgent")}</button>
        </div>
        <div className="ds-progress" role="progressbar" aria-valuemin={0} aria-valuemax={d.sections.length} aria-valuenow={filled} aria-label={t("ds.filled", { n: filled, m: d.sections.length })}>
          <i style={{ width: `${(filled / Math.max(1, d.sections.length)) * 100}%` }} /></div>
        <div className="row gap wrap small"><span>{t("ds.filled", { n: filled, m: d.sections.length })}</span>
          <span className="muted">{t("ds.tokensN", { n: kit.tokens.length })} · {t("ds.componentsN", { n: kit.components.filter((c) => c.source !== "spec").length })}</span></div>
        <details className="sub"><summary>{t("ds.files")}</summary>
          <dl className="kv">
            <dt>{t("ds.studioFile")}</dt><dd className="mono">{d.files.studio}</dd>
            {d.files.game && <><dt>{t("ds.gameFile")}</dt><dd className="mono">{d.files.game}</dd></>}
            {d.tokenFiles.length > 0 && <><dt>{t("ds.tokenFiles")}</dt><dd className="mono">{d.tokenFiles.join(", ")}</dd></>}
          </dl></details>
        {errors.length > 0 && <div className="callout callout-error" role="alert"><b>{t("ds.errors", { n: errors.length })}</b><ul className="ds-problems">{errors.map((p, i) => <li key={i}><span className="mono">{p.where}</span> {p.msg}</li>)}</ul></div>}
        {warns.length > 0 && <details className="sub"><summary>⚠ {t("ds.warnings", { n: warns.length })}</summary><ul className="ds-problems">{warns.map((p, i) => <li key={i}><span className="mono">{p.where}</span> {p.msg}</li>)}</ul></details>}
      </section>
      <nav className="ds-nav" aria-label={t("ds.sections")}>
        {d.sections.map((s) => <a key={s.id} className="chip" href={`#ds-${s.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`ds-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
          <StateDot state={s.state} />{pickName(s.names, lang, s.id)}</a>)}
      </nav>
      {d.sections.map((s) => <Section key={s.id} s={s} kit={kit} pid={pid} reload={reload} toComponents={toComponents} />)}
    </>
  );
}

function Section({ s, kit, pid, reload, toComponents }: { s: DsSection; kit: UiKit; pid: string; reload: () => void; toComponents: () => void }) {
  const { t, lang } = useT();
  const [busy, setBusy] = useState(false);
  const setState = (st: ReviewState) => act(t("app.saving"), t("app.saved"), async () => { await api.post(`/api/p/${seg(pid)}/design/${seg(s.id)}/status`, { state: st }); reload(); });
  const agent = async () => { setBusy(true); try { openAgentChat((await askBrief(pid, { section: s.id })).brief); } finally { setBusy(false); } };
  const empty = s.state === "missing";
  const imgs = s.images.map((i) => i.url);
  return (
    <section id={`ds-${s.id}`} className={`card block ds-sec${empty ? " ds-empty" : ""}`}>
      <div className="ds-sec-head">
        <h2>{pickName(s.names, lang, s.id)}</h2>
        <StateBadge state={s.state} />
        {!s.standard && <span className="tag">{t("ds.custom")}</span>}
        {s.source !== "template" && <span className="tag tag-muted">{t("ds.src." + s.source)}</span>}
        <span className="grow" />
        <button className="btn" disabled={busy} onClick={agent} title={empty ? t("ds.fillAgent") : t("ds.editAgent")}>🤖 {empty ? t("ds.fillAgent") : t("ds.editAgent")}</button>
        {!empty && (s.state === "approved" ? <button className="btn" onClick={() => setState("pending")}>{t("action.unapprove")}</button>
          : <button className="btn btn-ok" onClick={() => setState("approved")}>✓ {t("action.approve")}</button>)}
        {!empty && s.state !== "redo" && <button className="btn" onClick={() => setState("redo")}>↺ {t("action.redo")}</button>}
      </div>
      {s.hint && (empty || s.source === "template") && <p className="muted small">{pickName(s.hint, lang)}</p>}
      {s.summary && <p className="ds-summary">{s.summary}</p>}
      {s.keywords?.length ? <div className="chips">{s.keywords.map((k) => <span key={k} className="chip chip-static">{k}</span>)}</div> : null}
      {s.body && <Markdown text={s.body} />}
      {s.prompt && <details className="sub" open><summary>{t("ds.prompt")}</summary><p className="mono small ds-prompt">{s.prompt}</p></details>}
      {s.type === "tokens" && <TokenGroups tokens={kit.tokens} />}
      {s.type === "components" && <SpecList s={s} kit={kit} pid={pid} toComponents={toComponents} />}
      {s.type !== "components" && s.items.length > 0 && <Items items={s.items} />}
      {s.images.length > 0 && <div className="ds-images">{s.images.map((im) => (
        <figure key={im.path} className="stage-checker"><button className="ds-img-btn" onClick={() => openImage(im.url, imgs)} aria-label={im.caption ?? im.path}><img src={thumbUrl(im.url, 640)} alt={im.caption ?? ""} loading="lazy" /></button>
          {im.caption && <figcaption className="small">{im.caption}</figcaption>}</figure>))}</div>}
      {s.pages.length > 0 && <div className="ds-pages">{s.pages.map((p) => <Page key={p.path} page={p} />)}</div>}
      {s.note && <p className="muted small">📝 {s.note}</p>}
    </section>
  );
}

function Items({ items }: { items: DsItem[] }) {
  const { t } = useT();
  const imgs = items.flatMap((i) => (i.image ? [i.image.url] : []));
  return (
    <ol className="ds-items">{items.map((i) => (
      <li key={i.id} className="ds-item">
        <div className="ds-item-text">
          <b>{i.title}</b>{i.state && <> <StateDot state={i.state} /></>}
          {i.text && <div className="small">{i.text}</div>}
          {i.why && <div className="muted small">{t("ds.why")}: {i.why}</div>}
          {i.tags?.length ? <div className="chips">{i.tags.map((x) => <span key={x} className="chip chip-static">{x}</span>)}</div> : null}
        </div>
        {i.image && <button className="ds-item-img stage-checker" onClick={() => openImage(i.image!.url, imgs)} aria-label={i.title}><img src={thumbUrl(i.image.url, 360)} alt="" loading="lazy" /></button>}
      </li>))}</ol>
  );
}

/** A live HTML page of the game (gallery, mockup): link out, or embed on demand. It runs sandboxed on an opaque origin (the server sends the same sandbox), so it cannot act as the studio. */
function Page({ page }: { page: DsSection["pages"][number] }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const title = page.caption ?? page.path.split("/").slice(-2).join("/");
  return (
    <div className="ds-page">
      <div className="row gap wrap"><span>📄 <b>{title}</b></span><span className="mono muted small grow">{page.path}</span>
        <a className="btn" href={page.url} target="_blank" rel="noopener">{t("ds.openPage")} ↗</a>
        {!page.external && <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? t("ds.hidePage") : t("ds.embedPage")}</button>}</div>
      {open && <iframe className="ds-frame" sandbox="allow-scripts" src={page.url} title={title} loading="lazy" />}
    </div>
  );
}

function SpecList({ s, kit, pid, toComponents }: { s: DsSection; kit: UiKit; pid: string; toComponents: () => void }) {
  const { t } = useT();
  const declared = s.source !== "template" && s.items.length > 0;
  const specs = declared ? s.items : s.suggested ?? [];
  const byId = useMemo(() => new Map(kit.components.map((c) => [c.id, c])), [kit.components]);
  const groups = useMemo(() => { const m = new Map<string, number>(); for (const c of kit.components) if (c.source !== "spec") m.set(c.group, (m.get(c.group) ?? 0) + 1); return [...m]; }, [kit.components]);
  const create = async (id: string) => openAgentChat((await askBrief(pid, { component: { id: id.includes("/") ? id : undefined, group: id.split("/")[0], name: id.split("/").slice(1).join("/") || id } })).brief);
  return (
    <>
      {groups.length > 0 && <div className="chips">{groups.map(([g, n]) => <span key={g} className="chip chip-static">{g} <em>{n}</em></span>)}
        <button className="chip" onClick={toComponents}>{t("ds.openComponents")} →</button></div>}
      {specs.length > 0 && <>
        {!declared && <p className="muted small">{t("ds.suggested")}</p>}
        <ul className="ds-specs">{specs.map((sp) => {
          const c = byId.get(sp.id) ?? kit.components.find((x) => x.members?.includes(sp.id)); const thumb = c?.variants[0]?.url;
          return (
            <li key={sp.id} className={c && c.source !== "spec" ? "" : "ds-spec-missing"}>
              <span className="ds-spec-thumb stage-checker">{thumb ? <img src={thumbUrl(thumb, 120)} alt="" loading="lazy" /> : "＋"}</span>
              <span className="grow"><b>{sp.title}</b> <span className="mono muted small">{sp.id}</span>
                {sp.text && <span className="small"> — {sp.text}</span>}
                {sp.states?.length ? <span className="muted small"> · {sp.states.join(" / ")}</span> : null}</span>
              {c && c.source !== "spec" ? <StateBadge state={c.state} /> : <button className="btn" onClick={() => create(sp.id)}>🤖 {t("ui.createAgent")}</button>}
            </li>);
        })}</ul></>}
    </>
  );
}

// ---- tokens --------------------------------------------------------------------
const COLOR_RE = /(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))/i;
const PAGE_T = 24;

function TokenGroups({ tokens }: { tokens: UiToken[] }) {
  const { t } = useT();
  const [more, setMore] = useState<Set<string>>(new Set());
  const groups = useMemo(() => { const m = new Map<string, UiToken[]>(); for (const x of tokens) m.set(x.group, [...(m.get(x.group) ?? []), x]); return [...m]; }, [tokens]);
  if (!tokens.length) return null;
  return (
    <div className="ds-token-groups">{groups.map(([g, list]) => {
      const shown = more.has(g) ? list : list.slice(0, PAGE_T);
      return (
        <div key={g} className="ds-token-group">
          <h3>{t("ui." + g) !== "ui." + g ? t("ui." + g) : g} <em className="muted small">{list.length}</em></h3>
          <div className="tokens">{shown.map((x) => <Token key={x.id} x={x} />)}</div>
          {shown.length < list.length && <button className="btn" onClick={() => setMore((m) => new Set(m).add(g))}>{t("ui.showAll", { n: list.length })}</button>}
        </div>);
    })}</div>
  );
}

function Token({ x }: { x: UiToken }) {
  const { lang } = useT();
  const g = x.group.toLowerCase();
  const color = COLOR_RE.exec(x.value)?.[1];
  const num = /^-?\d+(\.\d+)?(px)?$/.test(x.value) ? parseFloat(x.value) : undefined;
  const size = /(?:^|· )size (\d+)/.exec(x.value)?.[1]; const weight = /(?:^|· )weight (\d+)/.exec(x.value)?.[1];
  const name = pickName(x.names, lang, x.id);
  return (
    <div className="token" title={x.id}>
      {color && <i className="sw" style={{ background: color }} />}
      {!color && x.file && <FontSample token={x} />}
      {!color && !x.file && /font|type|text/.test(g) && size && <span className="fontdemo" style={{ fontSize: Math.min(Number(size), 36), fontWeight: weight ? Number(weight) : undefined }}>Aa Ăê 123</span>}
      {!color && /space|spacing|gap/.test(g) && num !== undefined && <i className="sp" style={{ width: Math.min(num, 140) }} />}
      {!color && /radius/.test(g) && num !== undefined && <i className="rd" style={{ borderRadius: num }} />}
      {!color && g === "frame" && <i className="fr" style={/^(url|\/|data:)/.test(x.value) ? { borderImage: `${x.value} 30 / 12px` } : { border: x.value }} />}
      <b>{name}</b>{/\s\S+\s\S+\s/.test(x.value) && x.value.length > 40 && !color
        ? <span className="small token-text" title={x.value}>{x.value.length > 220 ? x.value.slice(0, 220) + "…" : x.value}</span>
        : <span className="mono muted small">{x.value.length > 140 ? x.value.slice(0, 140) + "…" : x.value}</span>}
      {x.use && <span className="small">{x.use}</span>}
    </div>
  );
}

/** Loads the game's own font file with FontFace before drawing the sample; a font that cannot be loaded says so instead of silently showing a fallback. */
function FontSample({ token }: { token: UiToken }) {
  const { t } = useT();
  const [st, setSt] = useState<"loading" | "ok" | "fail">(token.file ? "loading" : "fail");
  const family = "assetcrew-" + token.id.replace(/[^a-z0-9]/gi, "-");
  useEffect(() => {
    if (!token.file) { setSt("fail"); return; }
    let alive = true;
    setSt("loading");
    const ff = new FontFace(family, `url("${token.file}")`);
    ff.load().then((f) => { document.fonts.add(f); if (alive) setSt("ok"); }, () => { if (alive) setSt("fail"); });
    return () => { alive = false; };
  }, [token.file, family]);
  if (st === "fail") return <span className="fontdemo fontdemo-fail" role="alert">⚠ {t("ui.fontFailed")}</span>;
  if (st === "loading") return <span className="fontdemo muted small">{t("ui.fontLoading")}</span>;
  return <span className="fontdemo" style={{ fontFamily: `"${family}"` }}>{t("ui.fontSample")}</span>;
}

// ---- components ----------------------------------------------------------------
/** "t_artillery_lightning_overcharge" → "T artillery lightning overcharge" (the technical id stays in Details). */
function readable(name: string): string {
  if (/\s/.test(name) || !/[_-]/.test(name)) return name;
  const w = name.replace(/\.[a-z0-9]+$/i, "").replace(/^[a-z]_(?=[a-z])/i, "").split(/[_-]+/).filter(Boolean).join(" ");
  return w.charAt(0).toUpperCase() + w.slice(1);
}

const PAGE = 24;

/** Visual state order inside one item. */
const STATE_ORDER = ["normal", "default", "hover", "focused", "pressed", "active", "selected", "checked", "disabled", "locked"];
const byState = (a?: string, b?: string) => (STATE_ORDER.indexOf(a ?? "normal") + 100) % 100 - (STATE_ORDER.indexOf(b ?? "normal") + 100) % 100;
/** Candidate shown on the card: the one that answers a redo or came after the approval, else the pick, else the first. Undefined for an item with one set of files. */
export const cardCandidate = (c: UiComponent): string | undefined => ((c.candidates?.length ?? 0) < 2 ? undefined : [c.answeredBy, c.newer, c.pick].find((id) => id && c.candidates!.some((k) => k.id === id)) ?? c.candidates![0].id);
const cardVariants = (c: UiComponent) => {
  const cand = cardCandidate(c);
  if (!cand) return [...c.variants].sort((a, b) => byState(a.state, b.state));
  return c.variants.filter((v) => v.candidate === cand).sort((a, b) => byState(a.state, b.state));
};

/** Body of "approve what is on screen": the candidate and the exact files, so the server can refuse when others joined meanwhile. */
export const approveUi = (c: UiComponent, cand: string | undefined): UiStatus =>
  ({ state: "approved", ...(cand ? { version: cand } : {}), ...uiOnScreen(c, cand), seen: uiSeen(c) });

function Components({ kit, pid, reload }: { kit: UiKit; pid: string; reload: () => void }) {
  const { t, lang } = useT();
  const label = useOrgLabel();
  const [more, setMore] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [compare, setCompare] = useState<string | null>(null);
  const [merging, setMerging] = useState<string[] | null>(null);
  const comps = useMemo(() => kit.components.filter((c) => c.source !== "spec" || c.variants.length), [kit.components]);
  const specs = useMemo(() => kit.components.filter((c) => c.source === "spec" && !c.variants.length), [kit.components]);
  const groups = useMemo(() => [...new Set(kit.components.map((c) => c.group))], [kit.components]);
  const nameOf = (c: UiComponent) => readable(pickName(c.names, lang, c.id));
  const v = useOrgView<UiComponent>({
    pid, domain: "ui", items: comps, level1: (c) => c.category, level2: (c) => c.feature,
    extraTags: (c) => [...(c.candidates ?? []).flatMap((x) => (x.model ? [`model:${x.model}`] : [])), ...[...new Set(c.variants.map((x) => x.state).filter(Boolean))].map((s) => `state:${s}`)],
    text: (c) => `${c.id} ${Object.values(c.names).join(" ")} ${nameOf(c)} ${(c.members ?? []).join(" ")}`,
  });
  const byId = useMemo(() => new Map(kit.components.map((c) => [c.id, c])), [kit.components]);
  const setStatus = (c: UiComponent, body: UiStatus) => act(t("app.saving"), t("app.saved"), async () => { await api.post(`/api/p/${seg(pid)}/ui/${seg(c.id)}/status`, body); reload(); });
  const approve = (c: UiComponent, cand = cardCandidate(c)) => act(t("app.saving"), t("app.saved"), async () => { try { await api.post(`/api/p/${seg(pid)}/ui/${seg(c.id)}/status`, approveUi(c, cand)); } finally { reload(); } });
  const agent = async (c: UiComponent, name: string) => {
    const { brief } = await askBrief(pid, { component: { id: c.id } });
    openAgentChat(brief, c.variants.length ? [mention(pid, "ui", c.id, name)] : []);
  };
  const suggested = kit.design.sections.find((s) => s.type === "components")?.suggested ?? [];
  const card = (c: UiComponent) => <UiCard key={c.id} c={c} name={nameOf(c)} pid={pid} isNew={v.isNew(c)} selected={v.sel.has(c.id)} onSelect={() => v.toggle(c.id)}
    onStatus={(b) => setStatus(c, b)} onApprove={(cand) => approve(c, cand)} onAgent={() => agent(c, nameOf(c))} onCompare={() => setCompare(c.id)} />;
  const sections = grouped(v);
  const levelNames = { cat: t("org.category"), feat: t("org.feature") };
  return (
    <div className="org-layout">
      <aside className="org-side"><OrgTree v={v} title={t("org.tree")} /></aside>
      <div className="org-main">
        <div className="toolbar org-top">
          <OrgViewSwitch v={v} />
          <span className="muted small">{t("ui.count", { n: v.shown.length, m: v.live.length })}</span>
          <span className="grow" />
          <button className="btn btn-primary" onClick={() => setCreating(true)}>＋ {t("ui.newAgent")}</button>
        </div>
        <details className="org-side-mobile"><summary className="chip">☰ {v.l1 ? `${label(v.l1, "cat")}${v.l2 ? ` ▸ ${label(v.l2, "feat")}` : ""}` : t("org.tree")}</summary><OrgTree v={v} title={t("org.tree")} /></details>
        <OrgFilters v={v} states={REVIEW_STATES} />
        {creating && <NewComponent pid={pid} groups={groups} onClose={() => setCreating(false)} />}
        {kit.components.length === 0 && suggested.length > 0 && (
          <section className="card block"><h2>{t("ds.suggestedTitle")}</h2><p className="muted small">{t("ds.suggested")}</p>
            <div className="chips">{suggested.map((sp) => <button key={sp.id} className="chip" onClick={async () => openAgentChat((await askBrief(pid, { component: { group: sp.id.split("/")[0], name: sp.id.split("/")[1], text: sp.text } })).brief)}>🤖 {sp.title}</button>)}</div></section>)}
        {v.view === "inbox"
          ? <Inbox v={v} thumb={(id) => (byId.get(id) ?? kit.components.find((c) => c.members?.includes(id)))?.variants[0]?.url} name={(id) => id} render={(list) => <div className="ui-grid">{list.slice(0, 48).map(card)}</div>} />
          : <>
            {v.shown.length === 0 && comps.length > 0 && <div className="empty">{t("ui.noMatch")} {v.filtered && <button className="btn" onClick={v.clear}>{t("org.clearFilters")}</button>}</div>}
            {sections.map((s) => (
              <section key={s.key} className="card block org-sec">
                <h2>{label(s.key, "cat")} <em className="muted small">{s.items.length}</em></h2>
                {s.sub.map((f) => {
                  const k = `${s.key}/${f.key}`; const list = more.has(k) || v.q ? f.items : f.items.slice(0, PAGE);
                  return (
                    <div key={k} className="org-subsec">
                      {(s.sub.length > 1 || f.key !== NONE) && <h3 className="org-subhead">▸ {label(f.key, "feat")} <em className="muted small">{f.items.length}</em></h3>}
                      <div className="ui-grid">{list.map(card)}</div>
                      {list.length < f.items.length && <button className="btn" onClick={() => setMore((m) => new Set(m).add(k))}>{t("ui.showAll", { n: f.items.length })}</button>}
                    </div>);
                })}
              </section>))}
            {specs.length > 0 && !v.filtered && <section className="card block"><h2>{t("org.specsMissing", { n: specs.length })}</h2>
              <div className="ui-grid">{specs.map((c) => <UiCard key={c.id} c={c} name={nameOf(c)} pid={pid} isNew={false} onStatus={() => {}} onApprove={() => {}} onAgent={() => agent(c, nameOf(c))} onCompare={() => {}} />)}</div></section>}
          </>}
        <BulkBar v={v} actions={["approve", "redo", "tag", "move", "merge", "archive"]} shown={(c) => { const { version, files, rev, seen } = approveUi(c, c.newer ? cardCandidate(c) : (c.candidates?.length ?? 0) > 1 ? c.pick : undefined); return { version, files, rev, seen }; }} after={reload} onMerge={(ids) => setMerging(ids)} levelNames={levelNames} />
      </div>
      {compare && byId.get(compare) && <CompareModal c={byId.get(compare)!} pid={pid} name={nameOf(byId.get(compare)!)} onApprove={() => approve(byId.get(compare)!, byId.get(compare)!.pick)} onClose={() => setCompare(null)} />}
      {merging && <MergeModal ids={merging} pid={pid} comps={comps} onClose={() => setMerging(null)} onDone={() => { setMerging(null); v.setSel(new Set()); v.reloadSugg(); }} />}
    </div>
  );
}

type UiStatus = { /** left out: only the note changes */ state?: ReviewState; files?: string[]; rev?: string; seen?: string[]; version?: string; note?: string };

export function UiCard({ c, name, pid, isNew, selected, onSelect, onStatus, onApprove, onAgent, onCompare }: {
  c: UiComponent; name: string; pid: string; isNew: boolean; selected?: boolean; onSelect?: () => void;
  onStatus: (b: UiStatus) => void; /** `cand` left out: the one the card shows */ onApprove: (cand?: string) => void; onAgent: () => void; onCompare: () => void;
}) {
  const { t } = useT();
  const missing = c.source === "spec" || c.variants.length === 0;
  const nCand = c.candidates?.length ?? 0;
  const cand = cardCandidate(c);
  const needsPick = nCand > 1 && !c.pick && cand !== c.answeredBy && cand !== c.newer;
  const shown = cardVariants(c);
  const imgs = shown.map((x) => x.url);
  return (
    <article className={`ui-comp${missing ? " ui-missing" : ""}${selected ? " org-selected" : ""}`}>
      <div className="ui-head">
        {onSelect && !missing && <SelectBox on={!!selected} onChange={onSelect} label={t("org.selectItem", { name })} />}
        <b className="ui-name" title={name}>{name}</b>
        {isNew && <span className="tag org-new">✦ {t("org.new")}</span>}
        {!missing && <AtButton mention={mention(pid, "ui", c.id, name)} />}
      </div>
      <div className="row gap wrap"><StateBadge state={c.state} />{c.source === "studio" && <span className="tag">{t("ds.src.studio")}</span>}
        {nCand > 1 && <button className={`tag org-cand${needsPick ? " org-cand-open" : ""}`} onClick={onCompare} title={t("org.compareHint")}>⧉ {c.pick ? t("org.picked", { id: c.pick, n: nCand }) : t("org.candidatesN", { n: nCand })}</button>}</div>
      <OrgChips x={c} />
      {c.spec?.text && <p className="small muted ui-spec">{c.spec.text}{c.spec.states?.length ? ` · ${c.spec.states.join(" / ")}` : ""}</p>}
      <div className="variants">{missing ? <span className="ui-placeholder">{t("ui.noVariants")}</span> : shown.slice(0, 4).map((x) => (
        <figure key={x.id} className="stage-checker"><button className="ds-img-btn" onClick={() => openImage(x.url, imgs)} aria-label={`${name} ${x.state ?? x.id}`}><img src={thumbUrl(x.url, 360)} alt={name} loading="lazy" /></button>
          {(shown.length > 1 || x.state) && <figcaption className="small">{x.state ?? x.id}</figcaption>}</figure>
      ))}{shown.length > 4 && <span className="muted small">+{shown.length - 4}</span>}</div>
      <div className="row gap wrap">
        <button className={missing ? "btn btn-primary" : "btn"} onClick={onAgent} title={missing ? t("ui.createAgent") : t("ui.versionAgent")}>🤖 {missing ? t("ui.createAgent") : t("ui.versionAgent")}</button>
        {nCand > 1 && <button className="btn" onClick={onCompare}>⧉ {t("org.compare")}</button>}
        {!missing && <ReviewButtons state={c.state} shown={needsPick ? undefined : cand ?? ""} isPick back={cand ?? ""} sent={c.state === "redo" && c.redoOn === cand} keep={c.newer && c.stillApproved ? { id: c.stillApproved, onKeep: () => onApprove(c.stillApproved) } : undefined}
          onApprove={() => onApprove()} onUnapprove={() => onStatus({ state: "pending" })} onRedo={() => onStatus(redoBody(cand))} />}
      </div>
      {!missing && <RedoLine x={c} onCompare={nCand > 1 ? onCompare : undefined} />}
      {!missing && (c.state === "redo" || c.note) && <ItemNote state={c.state} value={c.note ?? ""} answered={noteIsOld(c)} onSave={(note) => onStatus({ note })} />}
      {needsPick && c.state !== "approved" && <p className="small muted org-hint">{t("org.pickFirst")}</p>}
      <details className="sub"><summary>{t("app.details")}</summary>
        <dl className="kv"><dt>{t("entity.id")}</dt><dd className="mono">{c.id}</dd><dt>{t("entity.path")}</dt><dd className="mono">{c.path}</dd>
          {c.members?.length ? <><dt>{t("org.members")}</dt><dd className="mono">{c.members.join(", ")}</dd></> : null}
          {c.orgFrom && Object.keys(c.orgFrom).length ? <><dt>{t("org.origin")}</dt><dd className="small">{Object.entries(c.orgFrom).map(([k, o]) => `${t("org.field." + k)}: ${t("org.from." + o)}`).join(" · ")}</dd></> : null}
          </dl></details>
    </article>
  );
}

/** Candidates of one item side by side, each with its states; pick one, then approve. */
function CompareModal({ c, pid, name, onApprove: approve, onClose }: { c: UiComponent; pid: string; name: string; onApprove: () => void; onClose: () => void }) {
  const { t } = useT();
  const cands = c.candidates ?? [];
  const pick = (id: string | null) => applyOps(pid, [{ op: "pick", id: c.id, candidate: id }], t);
  const redo = (id: string) => act(t("app.saving"), t("app.saved"), () => api.post(`/api/p/${seg(pid)}/ui/${seg(c.id)}/status`, redoBody(id)));
  const unmerge = async () => { await applyOps(pid, [{ op: "unmerge", ids: [c.id] }], t); onClose(); };
  const all = c.variants.map((x) => x.url);
  return (
    <Modal title={t("org.compareTitle", { name, n: cands.length })} onClose={onClose} wide>
      <p className="muted small">{t("org.compareIntro")}</p>
      <RedoLine x={c} />
      <div className="org-compare">{cands.map((k) => {
        const vs = c.variants.filter((x) => x.candidate === k.id).sort((a, b) => byState(a.state, b.state)); const on = c.pick === k.id;
        return (
          <section key={k.id} className={`org-cand-col${on ? " on" : ""}`} aria-label={k.id}>
            <header className="row gap wrap"><b className="grow">{k.id}</b>{(c.answeredBy ?? c.newer) === k.id && <span className="badge badge-pending">{t("org.new")}</span>}{c.redoOn === k.id && <span className="badge badge-redo">{t("review.sentBackBadge")}</span>}{k.model && <span className="tag tag-muted">model:{k.model}</span>}</header>
            {vs.map((x) => <figure key={x.id} className="stage-checker"><button className="ds-img-btn" onClick={() => openImage(x.url, all)} aria-label={`${k.id} ${x.state ?? ""}`}><img src={thumbUrl(x.url, 640)} alt="" loading="lazy" /></button>{x.state && <figcaption className="small">{x.state}</figcaption>}</figure>)}
            {k.from && <div className="mono small muted">{k.from}</div>}
            {on ? <button className="btn btn-ok" onClick={() => pick(null)} title={t("org.unpick")}>✓ {t("org.pickedOne")}</button> : <button className="btn" onClick={() => pick(k.id)}>{t("org.pickThis")}</button>}
            {!(c.state === "redo" && c.redoOn === k.id) && <button className="btn" onClick={() => redo(k.id)}>↺ {t("action.sendBackThis", { id: k.id })}</button>}
          </section>);
      })}</div>
      <div className="row gap wrap org-compare-foot">
        <span className="grow small muted">{c.pick ? t("org.willShip", { id: c.pick }) : t("org.pickFirst")}</span>
        {c.members?.length ? <button className="btn btn-ghost" onClick={unmerge} title={t("org.unmergeHint", { n: c.members.length })}>{t("org.unmerge")}</button> : null}
        <button className="btn btn-ok" disabled={!c.pick || c.state === "approved"} onClick={approve}>✓ {c.state === "approved" ? t("state.approved") : c.newer && c.stillApproved ? t("action.keepThis", { id: c.stillApproved }) : t("org.approvePick")}</button>
      </div>
    </Modal>
  );
}

/** Merge selected components into one item: as candidates (options to pick from) or as states (normal / pressed …). */
function MergeModal({ ids, pid, comps, onClose, onDone }: { ids: string[]; pid: string; comps: UiComponent[]; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const names = ids.map((id) => id.split("/").slice(1).join("/") || id);
  const group = ids[0].includes("/") ? ids[0].split("/")[0] : "";
  let stem = names.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }, names[0]).replace(/[-_.]+$/, "");
  if (!stem) stem = names[0];
  const [into, setInto] = useState(group ? `${group}/${stem}` : stem);
  const [as, setAs] = useState<"candidate" | "state">("candidate");
  const [labels, setLabels] = useState<Record<string, string>>(() => Object.fromEntries(ids.map((id, i) => [id, names[i].slice(stem.length).replace(/^[-_.]+/, "") || names[i]])));
  const exists = comps.some((c) => c.id === into);
  const go = async () => { const r = await applyOps(pid, [{ op: "merge", ids: ids.filter((x) => x !== into), into, as, labels }], t); if (r && !r.failed) onDone(); };
  return (
    <Modal title={t("org.mergeTitle", { n: ids.length })} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <p className="muted small">{t("org.mergeIntro")}</p>
        <Field label={t("org.mergeInto")}><input list="org-merge-into" value={into} onChange={(e) => setInto(e.target.value)} required />
          <datalist id="org-merge-into">{ids.map((id) => <option key={id} value={id} />)}</datalist></Field>
        <p className="small muted">{exists ? t("org.mergeExisting") : t("org.mergeNew")}</p>
        <div className="seg" role="radiogroup" aria-label={t("org.mergeAs")}>
          <button type="button" role="radio" aria-checked={as === "candidate"} className={as === "candidate" ? "on" : ""} onClick={() => setAs("candidate")}>{t("org.asCandidates")}</button>
          <button type="button" role="radio" aria-checked={as === "state"} className={as === "state" ? "on" : ""} onClick={() => setAs("state")}>{t("org.asStates")}</button></div>
        <p className="small muted">{as === "candidate" ? t("org.asCandidatesHint") : t("org.asStatesHint")}</p>
        <table className="org-labels"><tbody>{ids.filter((x) => x !== into).map((id) => (
          <tr key={id}><td className="mono small">{id}</td><td><input aria-label={t("org.labelFor", { id })} value={labels[id] ?? ""} onChange={(e) => setLabels({ ...labels, [id]: e.target.value })} required /></td></tr>))}</tbody></table>
        <div className="row gap"><button type="submit" className="btn btn-primary" disabled={!into.trim()}>⧉ {t("org.mergeN", { n: ids.filter((x) => x !== into).length })}</button><button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button></div>
      </form>
    </Modal>
  );
}

/** Ask for a new component: group + name + what it is for → the chat opens with the brief (design system pointer, where to save). */
function NewComponent({ pid, groups, onClose }: { pid: string; groups: string[]; onClose: () => void }) {
  const { t } = useT();
  const [group, setGroup] = useState(groups[0] ?? "button");
  const [name, setName] = useState(""); const [text, setText] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr("");
    try { const { brief } = await askBrief(pid, { component: { group, name, text: text || undefined } }); openAgentChat(brief); onClose(); }
    catch (e: any) { setErr(String(e?.message ?? e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={t("ui.newAgent")} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (group.trim() && name.trim()) go(); }}>
        <p className="muted small">{t("ui.newAgentHint")}</p>
        <Field label={t("ui.group")}><input list="ui-groups" value={group} onChange={(e) => setGroup(e.target.value)} required placeholder="button" />
          <datalist id="ui-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
        <Field label={t("ui.name")}><input value={name} onChange={(e) => setName(e.target.value)} required placeholder={t("ui.namePh")} autoFocus /></Field>
        <Field label={t("ui.describe")}><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("ui.describePh")} /></Field>
        {err && <div className="callout callout-error" role="alert">{err}</div>}
        <div className="row gap"><button type="submit" className="btn btn-primary" disabled={busy || !group.trim() || !name.trim()}>🤖 {t("ui.openChat")}</button>
          <button type="button" className="btn" onClick={onClose}>{t("app.cancel")}</button></div>
      </form>
    </Modal>
  );
}
