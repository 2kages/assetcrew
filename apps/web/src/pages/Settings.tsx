import { Link, NavLink, useParams } from "react-router-dom";
import { useApi } from "../api/hooks";
import { optLabel, useT } from "../i18n";
import { useStudio } from "../store";
import { ChatSetup, useChatSetup } from "../chat/ChatSetup";
import { agentName, agentsOf, mainProvider, modeName, resolvePick } from "../chat/agentPick";
import type { ChatProvider } from "../types";

export function SettingsPage() {
  const { t } = useT();
  const s = useStudio();
  const providers = useApi<ChatProvider[]>("/api/chat/providers");
  const setup = useChatSetup(providers);
  // what a new chat would use with these settings (project config aside): shown next to "Default"
  const eff = resolvePick(providers.data ?? [], {}, [s.defaults]);
  const { avail } = eff;
  const provider = avail.find((p) => p.id === s.defaults.provider) ?? eff.provider;
  const agent = provider?.agent;
  const accounts = avail.filter((p) => p.agent === agent);
  const model = provider?.models.find((m) => m.id === s.defaults.model) ?? eff.model;
  const set = (k: keyof typeof s.defaults, v: string) => s.setDefaults({ ...s.defaults, provider: provider?.id, [k]: v || undefined });
  /** Another provider of the same agent may not have the saved model or mode: the default then counts, so show that. */
  const has = (list?: { id: string }[], id?: string) => (list?.some((x) => x.id === id) ? id : "");
  const auto = (value?: string) => <option value="">{value ? t("settings.autoValue", { value }) : t("settings.auto")}</option>;
  return (
    <div className="page narrow">
      <h1>{t("settings.title")}</h1>
      <SettingsTabs />
      <section className="card block form">
        <label className="field"><span>{t("settings.language")}</span>
          <div className="seg"><button className={s.lang === "en" ? "on" : ""} onClick={() => s.setLang("en")}>{t("settings.langEn")}</button><button className={s.lang === "vi" ? "on" : ""} onClick={() => s.setLang("vi")}>{t("settings.langVi")}</button></div></label>
        <label className="field"><span>{t("settings.theme")}</span>
          <div className="seg"><button className={s.theme === "dark" ? "on" : ""} onClick={() => s.setTheme("dark")}>{t("settings.dark")}</button><button className={s.theme === "light" ? "on" : ""} onClick={() => s.setTheme("light")}>{t("settings.light")}</button></div></label>
      </section>
      <section className="card block form"><div className="block-head"><h2>{t("settings.agentDefaults")}</h2><Link to="agents">{t("settings.agentsLink")} →</Link></div>
        {setup.problem && <ChatSetup problem={setup.problem} check={setup.check} checking={setup.checking} />}
        <label className="field"><span>{t("settings.agent")}</span>
          <select value={s.defaults.provider ? agent ?? "" : ""} onChange={(e) => s.setDefaults({ provider: e.target.value ? mainProvider(avail, e.target.value)?.id : undefined })}>
            {auto(eff.provider && agentName(avail, eff.provider.agent))}
            {agentsOf(avail).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
        {accounts.length > 1 && <label className="field"><span>{t("settings.account")}</span>
          <select value={provider?.id ?? ""} onChange={(e) => s.setDefaults({ ...s.defaults, provider: e.target.value })}>{accounts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>}
        <label className="field"><span>{t("settings.model")}</span>
          <select value={has(provider?.models, s.defaults.model)} disabled={!provider} onChange={(e) => s.setDefaults({ provider: provider?.id, model: e.target.value || undefined })}>{auto(eff.model?.label)}{provider?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <label className="field"><span>{t("settings.thinking")}</span>
          <select value={s.defaults.thinking ?? ""} disabled={!model} onChange={(e) => set("thinking", e.target.value)}>{auto(eff.thinking && optLabel(t, "thinking", { id: eff.thinking, label: eff.thinking }))}{model?.thinking.map((x) => <option key={x.id} value={x.id}>{optLabel(t, "thinking", x)}</option>)}</select></label>
        <label className="field"><span>{t("settings.mode")}</span>
          <select value={has(provider?.modes, s.defaults.mode)} disabled={!provider?.modes.length} onChange={(e) => set("mode", e.target.value)}>{auto(eff.mode && modeName(t, provider, provider?.modes.find((x) => x.id === eff.mode) ?? { id: eff.mode, label: eff.mode }))}{provider?.modes.map((x) => <option key={x.id} value={x.id}>{modeName(t, provider, x)}</option>)}</select></label>
      </section>
    </div>
  );
}

/** General | Chat agents | Plugins */
export function SettingsTabs() {
  const { t } = useT();
  const { pid = "" } = useParams();
  const base = `/p/${encodeURIComponent(pid)}/settings`;
  return (
    <nav className="seg seg-tabs" aria-label={t("settings.title")}>
      <NavLink to={base} end className={({ isActive }) => (isActive ? "on" : "")}>{t("settings.general")}</NavLink>
      <NavLink to={base + "/agents"} className={({ isActive }) => (isActive ? "on" : "")}>{t("settings.chatAgents")}</NavLink>
      <NavLink to={base + "/plugins"} className={({ isActive }) => (isActive ? "on" : "")}>🧩 {t("settings.plugins")}</NavLink>
    </nav>
  );
}
