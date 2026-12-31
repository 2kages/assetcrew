import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { useApi } from "../api/hooks";
import { Async, Switch } from "../components/common";
import { useT } from "../i18n";
import { applyPluginInfo, refreshPlugins, usePluginHost } from "../plugins";
import { pickName, seg, type PluginDirsInfo, type PluginInfo, type PluginLogLine, type PluginSettingInfo } from "../types";
import { useProject } from "../layout/project";
import { SettingsTabs } from "./Settings";

export type Status = { kind: "busy" } | { kind: "ok"; text: string } | { kind: "error"; text: string } | null;

/** Error text of a failed plugin change; a 403 means the request came from another computer. */
function useErrText() {
  const { t } = useT();
  return (e: unknown) => (e instanceof ApiError && e.status === 403 ? t("plugins.remoteOnly") : (e as Error)?.message ?? String(e));
}

type AddResult = { added: PluginInfo[]; dirs: PluginDirsInfo };
/** Add a plugin folder. A folder inside a game, or holding one, is refused with 409 until the person confirms: `ask` is then what to ask them. */
export async function addPluginFolder(post: (path: string, body: unknown) => Promise<AddResult>, dir: string, allowInGame = false): Promise<{ done: AddResult } | { ask: string }> {
  try { return { done: await post("/api/plugin-host/dirs", { dir, ...(allowInGame ? { allowInGame } : {}) }) }; }
  catch (e) { if (!allowInGame && e instanceof ApiError && e.status === 409) return { ask: e.message.split(":")[0] }; throw e; }
}

/** The question before code from a game folder may run. */
export function InGameConfirm({ dir, why, busy, onAllow, onCancel }: { dir: string; why: string; busy?: boolean; onAllow: () => void; onCancel: () => void }) {
  const { t } = useT();
  return (
    <div className="callout callout-warn small stack" role="alert">
      <span><b>{t("plugins.inGameTitle")}</b> {why}</span>
      <span className="mono">{dir}</span>
      <span>{t("plugins.inGameAsk")}</span>
      <div className="row wrap gap"><button type="button" className="btn danger" disabled={busy} onClick={onAllow}>{t("plugins.inGameAllow")}</button><button type="button" className="btn" disabled={busy} onClick={onCancel}>{t("app.cancel")}</button></div>
    </div>
  );
}

export function StatusLine({ s }: { s: Status }) {
  const { t } = useT();
  if (!s) return null;
  if (s.kind === "busy") return <span className="muted small" role="status"><i className="spin" />{t("app.saving")}</span>;
  return <span className={`small ${s.kind === "ok" ? "ok" : "err"}`} role={s.kind === "error" ? "alert" : "status"}>{s.kind === "ok" ? "✓ " : "⚠ "}{s.text}</span>;
}

export function PluginsPage() {
  const { t } = useT();
  const { reload: reloadProjects } = useProject();
  const plugins = usePluginHost((s) => s.plugins);
  const error = usePluginHost((s) => s.error);
  useEffect(() => { void refreshPlugins(); }, []);
  /** After anything that changes plugins: the list, the web entries, and projects (an adapter may come or go). */
  const changed = async () => { await refreshPlugins(); reloadProjects(); };
  const [rev, setRev] = useState(0); // folders changed from a card
  return (
    <div className="page plugins-page">
      <h1>{t("settings.title")}</h1>
      <SettingsTabs />
      <div className="callout callout-warn small">🔒 {t("plugins.trust")}</div>
      <Folders key={rev} onChanged={changed} />
      <section className="stack">
        <h2>{t("plugins.installed")}</h2>
        {!plugins && error && <div className="callout callout-error">{t("app.error")}: {error} <button className="btn" onClick={() => void refreshPlugins()}>{t("app.retry")}</button></div>}
        {!plugins && !error && <div className="muted pad">{t("app.loading")}</div>}
        {plugins?.length === 0 && <div className="empty">{t("plugins.none")}</div>}
        {plugins?.map((p) => <PluginCard key={p.id} p={p} onChanged={() => reloadProjects()} onAllowed={async () => { await changed(); setRev((n) => n + 1); }} />)}
      </section>
    </div>
  );
}

function Folders({ onChanged }: { onChanged: () => Promise<void> }) {
  const { t, lang } = useT();
  const errText = useErrText();
  const dirs = useApi<PluginDirsInfo>("/api/plugin-host/dirs");
  const [dir, setDir] = useState("");
  const [st, setSt] = useState<Status>(null);
  const [confirm, setConfirm] = useState("");
  const [ask, setAsk] = useState<{ dir: string; why: string } | null>(null);
  const [rm, setRm] = useState<{ dir: string; s: Status } | null>(null);
  const add = async (d: string, allow = false) => {
    if (!d) return;
    setSt({ kind: "busy" });
    try {
      const x = await addPluginFolder(api.post, d, allow);
      if ("ask" in x) { setSt(null); setAsk({ dir: d, why: x.ask }); return; }
      const r = x.done;
      dirs.set(r.dirs); setDir(""); setAsk(null);
      setSt({ kind: "ok", text: r.added.length
        ? t("plugins.added", { names: r.added.map((p) => `${pickName(p.name, lang, p.id)} (${t("plugins.status." + p.status)})`).join(", ") })
        : t("plugins.addedNone") });
      await onChanged();
    } catch (e) { setSt({ kind: "error", text: errText(e) }); }
  };
  const remove = async (d: string) => {
    setConfirm(""); setRm({ dir: d, s: { kind: "busy" } });
    try {
      dirs.set(await api.del<PluginDirsInfo>("/api/plugin-host/dirs", { dir: d }));
      setRm(null); setSt({ kind: "ok", text: t("plugins.removed") });
      await onChanged();
    } catch (e) { setRm({ dir: d, s: { kind: "error", text: errText(e) } }); }
  };
  return (
    <section className="card block">
      <h2>{t("plugins.folders")}</h2>
      <p className="muted small">{t("plugins.foldersHint")}</p>
      <form className="row wrap gap" onSubmit={(e) => { e.preventDefault(); void add(dir.trim()); }}>
        <input className="grow mono-input" value={dir} onChange={(e) => { setDir(e.target.value); setAsk(null); }} placeholder={t("plugins.folderPlaceholder")} aria-label={t("plugins.addFolder")} spellCheck={false} autoCapitalize="off" />
        <button className="btn btn-primary" type="submit" disabled={!dir.trim() || st?.kind === "busy"} title={!dir.trim() ? t("plugins.folderEmpty") : undefined}>
          {st?.kind === "busy" ? <><i className="spin" />{t("plugins.adding")}</> : `＋ ${t("plugins.addFolder")}`}</button>
      </form>
      {ask && <InGameConfirm {...ask} busy={st?.kind === "busy"} onAllow={() => void add(ask.dir, true)} onCancel={() => setAsk(null)} />}
      <StatusLine s={st?.kind === "busy" ? null : st} />
      <Async state={dirs}>{(d) => (
        <ul className="list dir-list">
          {d.dirs.map((x) => (
            <li key={x}>
              <span className="mono grow">{x}</span>
              {rm?.dir === x && <StatusLine s={rm.s} />}
              {confirm === x
                ? <><span className="small">{t("plugins.removeConfirm")}</span>
                  <button className="btn danger" onClick={() => void remove(x)}>{t("plugins.remove")}</button>
                  <button className="btn" onClick={() => setConfirm("")}>{t("app.cancel")}</button></>
                : <button className="btn btn-ghost" onClick={() => setConfirm(x)} disabled={rm?.dir === x && rm.s?.kind === "busy"}>{t("plugins.remove")}</button>}
            </li>
          ))}
          {d.env.map((x) => (
            <li key={"env:" + x}><span className="mono grow">{x}</span><span className="tag tag-muted" title={t("plugins.envHint")}>{t("plugins.fromEnv")}</span></li>
          ))}
          <li><span className="mono grow">{d.bundled}</span><span className="tag tag-muted">{t("plugins.source.bundled")}</span></li>
          {d.dirs.length === 0 && <li className="muted small">{t("plugins.noFolders")}</li>}
        </ul>
      )}</Async>
    </section>
  );
}

export function PluginCard({ p, onChanged, onAllowed }: { p: PluginInfo; onChanged: () => void; onAllowed: () => Promise<void> }) {
  const { t, lang } = useT();
  const errText = useErrText();
  const webError = usePluginHost((s) => s.webErrors[p.id]);
  const [enableSt, setEnableSt] = useState<Status>(null);
  const [reloadSt, setReloadSt] = useState<Status>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [allowSt, setAllowSt] = useState<Status>(null);
  const name = pickName(p.name, lang, p.id);

  const setEnabled = async (v: boolean) => {
    setEnableSt({ kind: "busy" });
    try {
      const r = await api.post<PluginInfo>(`/api/plugin-host/${seg(p.id)}/enabled`, { enabled: v });
      applyPluginInfo(r); onChanged();
      setEnableSt(r.status === "error" ? { kind: "error", text: t("plugins.startFailed") } : { kind: "ok", text: t(v ? "plugins.nowOn" : "plugins.nowOff") });
    } catch (e) { setEnableSt({ kind: "error", text: errText(e) }); }
  };
  const reload = async () => {
    setReloadSt({ kind: "busy" });
    try {
      const r = await api.post<PluginInfo>(`/api/plugin-host/${seg(p.id)}/reload`);
      applyPluginInfo(r); onChanged();
      setReloadSt(r.status === "error" ? { kind: "error", text: t("plugins.startFailed") } : { kind: "ok", text: t("plugins.reloaded") });
    } catch (e) { setReloadSt({ kind: "error", text: errText(e) }); }
  };
  const allow = async () => {
    setAllowSt({ kind: "busy" });
    try { await addPluginFolder(api.post, p.dir, true); setAsking(false); setAllowSt(null); await onAllowed(); }
    catch (e) { setAllowSt({ kind: "error", text: errText(e) }); }
  };
  const adds = [
    ...p.tools.map((x) => ({ k: "tool:" + x, label: `🛠 ${x}`, title: t("plugins.addsTool") })),
    ...p.adapters.map((x) => ({ k: "ad:" + x, label: `📦 ${x}`, title: t("plugins.addsAdapter") })),
    ...p.skills.map((x) => ({ k: "sk:" + x, label: `📘 ${x}`, title: t("plugins.addsSkill") })),
    ...(p.routes ? [{ k: "routes", label: t("plugins.routes", { n: p.routes }), title: t("plugins.addsRoutes") }] : []),
    ...(p.web ? [{ k: "web", label: `🧩 ${t("plugins.webPart")}`, title: t("plugins.addsWeb") }] : []),
  ];
  return (
    <article className={`card block plugin-card plugin-${p.status}`}>
      <div className="block-head">
        <h2>{name} <span className="muted small mono">v{p.version}</span></h2>
        <div className="row gap">
          <span className="tag tag-muted">{t("plugins.source." + p.source)}</span>
          <span className={`badge plugin-st-${p.status}`}><i className={`dot ${p.status === "running" ? "dot-approved" : p.status === "error" ? "dot-redo" : "dot-missing"}`} />{t("plugins.status." + p.status)}</span>
        </div>
      </div>
      {p.description && <p className="plugin-desc">{p.description}</p>}
      <div className="mono muted small" title={t("plugins.folder")}>{p.dir}</div>
      {p.inGame !== undefined ? <>
        {asking ? <InGameConfirm dir={p.dir} why={t("plugins.inGameOf", { game: p.inGame })} busy={allowSt?.kind === "busy"} onAllow={() => void allow()} onCancel={() => setAsking(false)} />
          : <div className="callout callout-warn small row wrap gap" role="alert"><span className="grow"><b>{t("plugins.inGameOff")}</b> {t("plugins.inGameOf", { game: p.inGame })}</span><button className="btn" onClick={() => setAsking(true)}>{t("plugins.inGameReview")}</button></div>}
        <StatusLine s={allowSt?.kind === "busy" ? null : allowSt} /></>
        : p.status === "error" && p.error && <div className="callout callout-error small" role="alert"><b>{t("plugins.errorTitle")}</b> <span className="mono">{p.error}</span></div>}
      {webError && <div className="callout callout-error small"><b>{t("plugins.webError")}</b> <span className="mono">{webError}</span></div>}
      <div className="row wrap gap plugin-actions">
        <Switch checked={p.enabled} onChange={setEnabled} busy={enableSt?.kind === "busy"} label={t("plugins.enabled")} />
        <StatusLine s={enableSt?.kind === "busy" ? null : enableSt} />
        <span className="grow" />
        <button className="btn" onClick={reload} disabled={!p.enabled || reloadSt?.kind === "busy"} title={p.enabled ? t("plugins.reloadHint") : t("plugins.reloadOff")}>
          {reloadSt?.kind === "busy" ? <><i className="spin" />{t("plugins.reloading")}</> : `↻ ${t("plugins.reload")}`}</button>
        <button className="btn" onClick={() => setLogsOpen(!logsOpen)} aria-expanded={logsOpen}>{logsOpen ? "▾" : "▸"} {t("plugins.logs")}</button>
      </div>
      <StatusLine s={reloadSt?.kind === "busy" ? null : reloadSt} />
      {adds.length > 0 && <div className="row wrap gap"><span className="muted small">{t("plugins.adds")}</span>{adds.map((a) => <span key={a.k} className="tag tag-muted" title={a.title}>{a.label}</span>)}</div>}
      {p.settings.length > 0 && <SettingsForm p={p} />}
      {logsOpen && <Logs id={p.id} />}
      {(p.homepage || p.license) && <div className="muted small row wrap gap">{p.license && <span>{t("plugins.license", { l: p.license })}</span>}{p.homepage && <a href={p.homepage} target="_blank" rel="noreferrer">{t("plugins.homepage")} ↗</a>}</div>}
    </article>
  );
}

function Logs({ id }: { id: string }) {
  const { t } = useT();
  const logs = useApi<PluginLogLine[]>(`/api/plugin-host/${seg(id)}/logs`);
  return (
    <div className="stack plugin-logs">
      <div className="row gap"><b className="small">{t("plugins.logs")}</b><span className="grow" />
        <button className="btn btn-ghost small" onClick={logs.reload} disabled={logs.loading}>{logs.loading ? <i className="spin" /> : "↻"} {t("plugins.refresh")}</button></div>
      <Async state={logs}>{(lines) => lines.length === 0 ? <div className="empty">{t("plugins.noLogs")}</div> : (
        <ol className="log-lines">{lines.map((l, i) => (
          <li key={i} className={l.level === "error" ? "log-error" : ""}><time>{l.at.slice(11, 19)}</time><span>{l.msg}</span></li>
        ))}</ol>
      )}</Async>
    </div>
  );
}

function SettingsForm({ p }: { p: PluginInfo }) {
  const { t, lang } = useT();
  const errText = useErrText();
  const [settings, setSettings] = useState<PluginSettingInfo[]>(p.settings);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [st, setSt] = useState<Status>(null);
  useEffect(() => { setSettings(p.settings); }, [p.settings]);
  const changed = Object.keys(edits).length > 0;
  const put = async (values: Record<string, string | null>, okText: string) => {
    setSt({ kind: "busy" });
    try {
      const r = await api.put<PluginSettingInfo[]>(`/api/plugin-host/${seg(p.id)}/settings`, { values });
      setSettings(r); setEdits({});
      setSt({ kind: "ok", text: okText });
    } catch (e) { setSt({ kind: "error", text: errText(e) }); }
  };
  return (
    <form className="stack plugin-settings" onSubmit={(e) => { e.preventDefault(); if (changed) void put(edits, t("plugins.settingsSaved")); }}>
      <b className="small">{t("plugins.settings")}</b>
      {settings.map((s) => (
        <SettingField key={s.id} s={s} value={edits[s.id]} onChange={(v) => setEdits({ ...edits, [s.id]: v })}
          onClear={() => void put({ [s.id]: null }, t("plugins.settingCleared", { name: pickName(s.label, lang, s.id) }))} busy={st?.kind === "busy"} />
      ))}
      <div className="row wrap gap">
        <button className="btn btn-primary" type="submit" disabled={!changed || st?.kind === "busy"} title={!changed ? t("plugins.nothingChanged") : undefined}>
          {st?.kind === "busy" ? <><i className="spin" />{t("app.saving")}</> : t("plugins.saveSettings")}</button>
        {changed && <button className="btn btn-ghost" type="button" onClick={() => setEdits({})}>{t("app.cancel")}</button>}
        <StatusLine s={st?.kind === "busy" ? null : st} />
      </div>
    </form>
  );
}

function SettingField({ s, value, onChange, onClear, busy }: { s: PluginSettingInfo; value: string | undefined; onChange: (v: string) => void; onClear: () => void; busy: boolean }) {
  const { t, lang } = useT();
  const label = pickName(s.label, lang, s.id);
  const id = `ps-${s.id}`;
  const shown = value ?? (s.secret ? "" : s.value ?? "");
  const hint = s.source === "env" ? t("plugins.fromEnvVar", { env: s.env ?? "" })
    : s.source === "saved" ? t("plugins.savedValue")
    : s.source === "default" ? t("plugins.defaultValue", { v: s.default ?? "" })
    : s.env ? t("plugins.unsetEnv", { env: s.env }) : t("plugins.unset");
  let input;
  if (s.type === "boolean") {
    input = <Switch checked={(value ?? s.value) === "true"} onChange={(v) => onChange(v ? "true" : "false")} label={label} />;
  } else if (s.type === "select" && s.options?.length) {
    input = <select id={id} value={shown} onChange={(e) => onChange(e.target.value)}>
      {!shown && <option value="">{t("plugins.choose")}</option>}
      {s.options.map((o) => <option key={o.value} value={o.value}>{typeof o.label === "string" ? o.label : pickName(o.label, lang, o.value)}</option>)}</select>;
  } else {
    input = <input id={id} type={s.secret ? "password" : s.type === "number" ? "number" : "text"} value={shown} autoComplete={s.secret ? "new-password" : "off"} spellCheck={false}
      placeholder={s.secret ? (s.masked ? s.masked : t("plugins.secretEmpty")) : s.default ?? ""} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className="field plugin-setting">
      {s.type !== "boolean" && <label htmlFor={id}>{label}{s.secret && <span className="tag tag-muted">🔒 {t("plugins.secret")}</span>}</label>}
      <div className="row gap">{input}
        {s.source === "saved" && <button type="button" className="btn btn-ghost" onClick={onClear} disabled={busy} title={t("plugins.clearHint")}>{t("plugins.clear")}</button>}</div>
      {s.description && <span className="muted small">{s.description}</span>}
      <span className="muted small">{hint}{value !== undefined && <b className="warn"> · {t("plugins.unsaved")}</b>}</span>
    </div>
  );
}
