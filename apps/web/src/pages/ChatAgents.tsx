import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { useApi } from "../api/hooks";
import { notifyAgentsChanged, onAgentsChanged } from "../chat/agentsChanged";
import { AgentMark } from "../chat/ModelPicker";
import "../chat/chat.css";
import { Async, Switch } from "../components/common";
import { useT } from "../i18n";
import { seg, type ChatAgentsInfo, type ChatCliInfo } from "../types";
import { StatusLine, type Status } from "./Plugins";
import { SettingsTabs } from "./Settings";

type OnInfo = (i: ChatAgentsInfo) => void;
type Look = "ok" | "warn" | "err" | "off";
const BADGE: Record<Look, [cls: string, dot: string]> = { ok: ["badge-approved", "dot-approved"], warn: ["badge-pending", "dot-pending"], err: ["badge-redo", "dot-redo"], off: ["muted", "dot-missing"] };
const CLI_LOOK: Record<ChatCliInfo["state"], Look> = { ready: "ok", signin: "warn", adapter: "warn", error: "err", found: "off", missing: "off" };
const PASEO_LOOK: Record<ChatAgentsInfo["paseo"]["state"], Look> = { ready: "ok", down: "err", missing: "off" };

function StateBadge({ look, text }: { look: Look; text: string }) {
  const [cls, dot] = BADGE[look];
  return <span className={`badge ${cls}`}><i className={`dot ${dot}`} />{text}</span>;
}

/** One change at a time per row; `what` says which button shows it is busy. */
function useChange(onInfo: OnInfo) {
  const { t } = useT();
  const [what, setWhat] = useState("");
  const [st, setSt] = useState<Status>(null);
  const run = async (name: string, call: () => Promise<ChatAgentsInfo>, ok?: (i: ChatAgentsInfo) => string | undefined): Promise<boolean> => {
    setWhat(name); setSt({ kind: "busy" });
    try {
      const r = await call(); onInfo(r);
      const text = ok?.(r); setSt(text ? { kind: "ok", text } : null);
      return true;
    } catch (e) {
      setSt({ kind: "error", text: e instanceof ApiError && e.status === 403 ? t("settings.cli.remoteOnly") : (e as Error)?.message ?? String(e) });
      return false;
    } finally { setWhat(""); }
  };
  return { what, run, line: <StatusLine s={st?.kind === "busy" ? null : st} /> };
}

export function ChatAgentsPage() {
  const { t } = useT();
  const info = useApi<ChatAgentsInfo>("/api/chat/agents");
  const { reload } = info;
  const busy = !!info.data?.clis.some((c) => c.busy);
  useEffect(() => onAgentsChanged(reload), [reload]); // a check from the chat beside this page
  // a check or an install started elsewhere, or before the page was opened
  useEffect(() => { if (!busy) return; const id = setInterval(reload, 3000); return () => clearInterval(id); }, [busy, reload]);
  return (
    <div className="page plugins-page">
      <h1>{t("settings.title")}</h1>
      <SettingsTabs />
      <p className="plugin-desc">{t("settings.cli.lead")}</p>
      <Async state={info}>{(d) => <AgentsBody info={d} onInfo={(r) => { info.set(r); notifyAgentsChanged(); }} onLook={() => { reload(); notifyAgentsChanged(); }} looking={info.loading} />}</Async>
    </div>
  );
}

export function AgentsBody({ info, onInfo, onLook, looking }: { info: ChatAgentsInfo; onInfo: OnInfo; onLook: () => void; looking?: boolean }) {
  const { t } = useT();
  const { canChange } = info;
  // a command that finds nothing stays a card: that is where it is corrected or removed
  const absent = (c: ChatCliInfo) => c.state === "missing" && !c.custom && !c.commandChanged;
  const here = info.clis.filter((c) => !absent(c)), others = info.clis.filter(absent);
  return (
    <>
      {!canChange && <div className="callout callout-warn small">{t("settings.cli.remoteOnly")}</div>}
      <PaseoCard paseo={info.paseo} canChange={canChange} onInfo={onInfo} />
      <section className="stack">
        <div className="block-head"><h2>{t("settings.cli.here")}</h2>
          <button type="button" className="btn" onClick={onLook} disabled={looking} title={t("settings.cli.lookHint")}>{looking && <i className="spin" />}{t("settings.cli.look")}</button></div>
        {here.length === 0 && <div className="empty">{t("settings.cli.noneHere")}</div>}
        {here.map((c) => <CliCard key={c.id} c={c} canChange={canChange} onInfo={onInfo} />)}
      </section>
      {others.length > 0 && (
        <details className="card details">
          <summary>{t("settings.cli.others", { n: others.length })}</summary>
          <p className="muted small">{t("settings.cli.othersHint")}</p>
          <ul className="list">{others.map((c) => <AbsentCli key={c.id} c={c} canChange={canChange} onInfo={onInfo} />)}</ul>
        </details>
      )}
      <AddCli canChange={canChange} onInfo={onInfo} />
    </>
  );
}

function PaseoCard({ paseo, canChange, onInfo }: { paseo: ChatAgentsInfo["paseo"]; canChange: boolean; onInfo: OnInfo }) {
  const { t } = useT();
  const { what, run, line } = useChange(onInfo);
  return (
    <section className="card block agent-card">
      <div className="agent-row">
        <h2>Paseo</h2>
        <StateBadge look={PASEO_LOOK[paseo.state]} text={t("settings.cli.paseo." + paseo.state)} />
        <span className="grow" />
        <Switch checked={paseo.enabled} disabled={!canChange} busy={!!what} label={t("settings.cli.use")} onChange={(enabled) => void run("switch", () => api.put("/api/chat/agents/paseo", { enabled }))} />
      </div>
      <p className="muted small plugin-desc">{t("settings.cli.paseoWhat")} {paseo.state === "missing" && <a href="https://paseo.sh" target="_blank" rel="noreferrer">{t("chat.setupInstall")} ↗</a>}</p>
      {paseo.state === "down" && <div className="callout callout-warn small">{t("settings.cli.paseoDown")}{paseo.message && <div className="mono agent-msg">{paseo.message}</div>}</div>}
      {line}
    </section>
  );
}

export function CliCard({ c, canChange, onInfo }: { c: ChatCliInfo; canChange: boolean; onInfo: OnInfo }) {
  const { t, lang } = useT();
  const { what, run, line } = useChange(onInfo);
  const [removing, setRemoving] = useState(false);
  const url = `/api/chat/agents/${seg(c.id)}`;
  const checking = what === "check" || c.busy === "check", installing = what === "install" || c.busy === "install";
  const busy = !!what || !!c.busy;
  const check = () => run("check", () => api.post(url + "/check"), (r) => {
    const x = r.clis.find((y) => y.id === c.id);
    return x?.state === "ready" ? t("settings.cli.answered", { n: x.models }) : undefined; // anything else is told by the card itself
  });
  return (
    <article className="card block agent-card">
      <div className="agent-row">
        <h2><AgentMark agent={c.id} label={c.label} />{c.label}</h2>
        {c.version && <span className="muted small mono">{c.version}</span>}
        <StateBadge look={CLI_LOOK[c.state]} text={t("settings.cli.state." + c.state)} />
        {c.custom && <span className="tag tag-muted">{t("settings.cli.custom")}</span>}
        <span className="grow" />
        {c.state !== "adapter" && <button type="button" className="btn" onClick={() => void check()} disabled={busy || !c.enabled} title={t(c.enabled ? "settings.cli.checkHint" : "settings.cli.checkOff")}>
          {checking ? <><i className="spin" />{t("settings.cli.checking")}</> : t("settings.cli.check")}</button>}
        <Switch checked={c.enabled} disabled={!canChange || busy} busy={what === "switch"} label={t("settings.cli.use")} onChange={(enabled) => void run("switch", () => api.put(url, { enabled }))} />
      </div>
      {c.state === "adapter" && c.adapter && (
        <div className="callout callout-warn small stack">
          <span>{t("settings.cli.adapterWhy", { agent: c.label })}</span>
          <div><button type="button" className="btn btn-primary agent-install" disabled={!canChange || busy} onClick={() => void run("install", () => api.post(url + "/install"), () => t("settings.cli.installed"))}>
            {installing ? <><i className="spin" />{t("settings.cli.installing")}</> : t("settings.cli.install", { name: c.adapter.package })}</button></div>
          {c.message && <span className="mono agent-msg">{c.message}</span>}
        </div>
      )}
      {c.state === "signin" && (
        <div className="callout callout-warn small">
          {c.login ? <>{t("settings.cli.signin")} <code className="mono agent-code">{c.login}</code></> : t("settings.cli.signinOwn", { agent: c.label })}
          {c.message && <div className="mono agent-msg">{c.message}</div>}
        </div>
      )}
      {c.state === "error" && <div className="callout callout-error small" role="alert"><b>{t("settings.cli.failed")}</b>{c.message && <div className="mono agent-msg">{c.message}</div>}</div>}
      {c.state === "missing" && <div className="callout callout-warn small">{t("settings.cli.commandMissing")}{c.message && <div className="mono agent-msg">{c.message}</div>}</div>}
      {c.asks === "own" && <span className="muted small">{t("settings.cli.asksOwn", { agent: c.label })}</span>}
      {!c.tested && <span className="muted small">{t("settings.cli.untested")}</span>}
      {line}
      <details className="sub">
        <summary>{t("settings.cli.details")}</summary>
        <div className="stack agent-details">
          <CommandForm c={c} canChange={canChange} onInfo={onInfo} />
          <dl className="kv small">
            {c.path && <><dt>{t("settings.cli.path")}</dt><dd className="mono">{c.path}</dd></>}
            {c.adapter && <><dt>{t("settings.cli.adapter")}</dt><dd className="mono">{c.adapter.package}</dd></>}
            {c.login && <><dt>{t("settings.cli.login")}</dt><dd className="mono">{c.login}</dd></>}
            {c.checkedAt && <><dt>{t("settings.cli.checkedAt")}</dt><dd>{new Date(c.checkedAt).toLocaleString(lang)}{c.state === "ready" && ` · ${t("settings.cli.models", { n: c.models })}`}</dd></>}
          </dl>
          {c.url && <a className="small" href={c.url} target="_blank" rel="noreferrer">{t("settings.cli.site")} ↗</a>}
          {c.custom && <div className="row wrap gap">{removing
            ? <><span className="small">{t("settings.cli.removeConfirm", { agent: c.label })}</span>
              <button type="button" className="btn danger" disabled={!canChange || busy} onClick={() => void run("remove", () => api.del(url))}>{t("plugins.remove")}</button>
              <button type="button" className="btn" onClick={() => setRemoving(false)}>{t("app.cancel")}</button></>
            : <button type="button" className="btn" disabled={!canChange || busy} onClick={() => setRemoving(true)}>{t("plugins.remove")}</button>}</div>}
        </div>
      </details>
    </article>
  );
}

function CommandForm({ c, canChange, onInfo }: { c: ChatCliInfo; canChange: boolean; onInfo: OnInfo }) {
  const { t } = useT();
  const { what, run, line } = useChange(onInfo);
  const [cmd, setCmd] = useState(c.command);
  useEffect(() => setCmd(c.command), [c.command]);
  const put = (command: string) => run(command ? "save" : "reset", () => api.put(`/api/chat/agents/${seg(c.id)}`, { command }), () => t("app.saved"));
  const off = !canChange || !!what || !!c.busy;
  return (
    <form className="stack agent-command" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) void put(cmd.trim()); }}>
      <label className="field"><span>{t("settings.cli.command")}</span>
        <input className="agent-input" value={cmd} disabled={off} onChange={(e) => setCmd(e.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" /></label>
      <div className="row wrap gap">
        <button className="btn" type="submit" disabled={off || !cmd.trim() || cmd.trim() === c.command}>{what === "save" && <i className="spin" />}{t("app.save")}</button>
        {c.commandChanged && !c.custom && <button className="btn" type="button" disabled={off} onClick={() => void put("")}>{what === "reset" && <i className="spin" />}{t("settings.cli.reset")}</button>}
        {line}
      </div>
    </form>
  );
}

/** Not found: where to get it, and its command for someone who has it in an unusual place. */
function AbsentCli({ c, canChange, onInfo }: { c: ChatCliInfo; canChange: boolean; onInfo: OnInfo }) {
  const { t } = useT();
  return (
    <li className="agent-absent">
      <AgentMark agent={c.id} label={c.label} /><b className="grow">{c.label}</b>
      {c.url && <a href={c.url} target="_blank" rel="noreferrer">{t("settings.cli.get")} ↗</a>}
      <details className="sub"><summary>{t("settings.cli.haveIt")}</summary><CommandForm c={c} canChange={canChange} onInfo={onInfo} /></details>
    </li>
  );
}

function AddCli({ canChange, onInfo }: { canChange: boolean; onInfo: OnInfo }) {
  const { t } = useT();
  const { what, run, line } = useChange(onInfo);
  const [label, setLabel] = useState("");
  const [command, setCommand] = useState("");
  const add = async () => {
    const name = label.trim();
    if (await run("add", () => api.post("/api/chat/agents", { label: name, command: command.trim() }), () => t("settings.cli.added", { agent: name }))) { setLabel(""); setCommand(""); }
  };
  const off = !canChange || !!what;
  return (
    <section className="card block">
      <h2>{t("settings.cli.addTitle")}</h2>
      <p className="muted small plugin-desc">{t("settings.cli.addHint")} <a href="https://agentclientprotocol.com" target="_blank" rel="noreferrer">Agent Client Protocol ↗</a></p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <label className="field"><span>{t("settings.cli.name")}</span><input value={label} disabled={off} onChange={(e) => setLabel(e.target.value)} placeholder="My agent" autoComplete="off" /></label>
        <label className="field"><span>{t("settings.cli.command")}</span><input className="agent-input" value={command} disabled={off} onChange={(e) => setCommand(e.target.value)} placeholder="my-agent acp" spellCheck={false} autoCapitalize="off" autoComplete="off" /></label>
        <div className="row wrap gap"><button className="btn btn-primary" type="submit" disabled={off || !label.trim() || !command.trim()}>{what ? <i className="spin" /> : "＋ "}{t("app.add")}</button>{line}</div>
      </form>
    </section>
  );
}
