import { useState } from "react";
import { useApi } from "../api/hooks";
import { Async } from "../components/common";
import { useT } from "../i18n";
import { useStudio } from "../store";
import { pickName, seg, type ChatSession } from "../types";
import { usePluginHost } from "../plugins";
import { useProject } from "../layout/project";

interface Skill { id: string; description: string; scope: "project" | "global" | "plugin"; plugin?: string }

export function AgentPage() {
  const { project } = useProject();
  const { t, lang } = useT();
  const s = useStudio();
  const plugins = usePluginHost((x) => x.plugins);
  const scopeLabel = (x: Skill) => x.scope === "plugin"
    ? t("agent.scopePlugin", { name: pickName(plugins?.find((p) => p.id === x.plugin)?.name, lang, x.plugin ?? "") })
    : t(x.scope === "project" ? "agent.scopeProject" : "agent.scopeGlobal");
  const [q, setQ] = useState("");
  const sessions = useApi<ChatSession[]>(`/api/chat/sessions?project=${seg(project.id)}`);
  const skills = useApi<Skill[]>(`/api/p/${seg(project.id)}/skills`);
  return (
    <div className="page">
      <h1>{t("agent.title")}</h1>
      <section className="card block"><h2>{t("agent.sessions")}</h2>
        <Async state={sessions}>{(list) => list.length === 0 ? <div className="empty">{t("agent.noSessions")}</div> : (
          <ul className="list">{list.map((x) => (
            <li key={x.id}><button className="linklike" onClick={() => { s.setSession(x.id); s.setChatOpen(true); s.setChatCollapsed(false); }}><b>{x.title}</b></button>
              <span className="grow" /><span className={`badge st-${x.status}`}>{t("chat.status." + x.status)}</span>
              <span className="muted small">{x.provider} · {x.model}</span></li>
          ))}</ul>
        )}</Async></section>
      <section className="card block"><h2>{t("agent.skills")}</h2>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("app.search")} aria-label={t("app.search")} />
        <Async state={skills}>{(list) => {
          const shown = list.filter((x) => !q || (x.id + x.description).toLowerCase().includes(q.toLowerCase()));
          return shown.length === 0 ? <div className="empty">{t("agent.noSkills")}</div> : (
            <ul className="list">{shown.map((x) => (
              <li key={x.id}><button className="skill" onClick={() => { s.setDraft(s.draft + (s.draft && !s.draft.endsWith(" ") ? " " : "") + t("agent.useSkill", { id: x.id })); s.setChatOpen(true); s.setChatCollapsed(false); }}>
                <b className="mono">{x.id}</b><span className="muted small">{x.description}</span></button>
                <span className={`badge ${x.scope === "plugin" ? "badge-plugin" : ""}`}>{scopeLabel(x)}</span></li>
            ))}</ul>
          );
        }}</Async></section>
    </div>
  );
}
