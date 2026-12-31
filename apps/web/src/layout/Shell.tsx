import { useEffect, useMemo } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useApi } from "../api/hooks";
import { watchProject } from "../api/client";
import { useT } from "../i18n";
import { useStudio } from "../store";
import type { ProjectInfo } from "../types";
import { pickName } from "../types";
import { ChatPanel } from "../chat/ChatPanel";
import { SaveToast } from "../components/common";
import { EntityNav } from "./EntityNav";
import { ProjectContext, entityKinds } from "./project";
import { pagesOf, usePluginHost } from "../plugins";

/** The project Home opens: the last one if it can open, else the first that can, else the first. */
export function homeProject(projects: ProjectInfo[], last: string | null): ProjectInfo | undefined {
  const ok = projects.filter((p) => !p.unavailable);
  return ok.find((p) => p.id === last) ?? ok[0] ?? projects.find((p) => p.id === last) ?? projects[0];
}

export function Home() {
  const projects = useApi<ProjectInfo[]>("/api/projects");
  const { t } = useT();
  if (projects.data?.length) {
    const id = homeProject(projects.data, localStorage.getItem("assetcrew:project"))!.id;
    return <Navigate to={`/p/${id}/overview`} replace />;
  }
  if (projects.data) return <div className="pad"><p className="muted">{t("app.noProjects")}</p><Link className="btn btn-primary" to="/import">＋ {t("import.title")}</Link></div>;
  return <div className="pad muted">{projects.error ? <>{t("app.error")}: {projects.error}</> : t("app.loading")}</div>;
}

export function Shell() {
  const { pid = "" } = useParams();
  const { t, lang } = useT();
  const projects = useApi<ProjectInfo[]>("/api/projects");
  const { theme, navOpen, setNavOpen, chatOpen, setChatOpen, chatCollapsed, setChatCollapsed } = useStudio();
  const nav = useNavigate();
  const project = projects.data?.find((p) => p.id === pid);
  const unavailable = project?.unavailable;
  const active = usePluginHost((s) => s.active);
  const pluginPages = useMemo(() => pagesOf(active), [active]);
  const onSettings = /\/settings(\/|$)/.test(useLocation().pathname);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const known = !!project;
  useEffect(() => { if (known) localStorage.setItem("assetcrew:project", pid); setNavOpen(false); }, [pid, known, setNavOpen]);
  // a project that cannot open has no routes (404): no event stream
  const canWatch = !!project && unavailable === undefined;
  useEffect(() => (canWatch ? watchProject(pid) : undefined), [pid, canWatch]);

  const ctx = useMemo(() => (project && projects.data ? { projects: projects.data, project, reload: projects.reload } : null), [project, projects.data, projects.reload]);

  if (!projects.data) return <div className="pad muted">{projects.error ? <>{t("app.error")}: {projects.error}</> : t("app.loading")}</div>;
  if (!ctx) return <UnknownProject id={pid} projects={projects.data} />;
  const firstKind = entityKinds(ctx.project)[0]?.id;
  const closeAll = () => { setNavOpen(false); };

  return (
    <ProjectContext.Provider value={ctx}>
      <div className={`app ${chatCollapsed ? "app-chat-collapsed" : ""}`}>
        <aside className={`side ${navOpen ? "side-open" : ""}`} onClick={(e) => { if ((e.target as HTMLElement).closest("a")) closeAll(); }}>
          <div className="side-head">
            <strong className="brand">◆ {t("app.name")}</strong>
            <button className="btn btn-ghost only-phone" onClick={closeAll} aria-label={t("app.close")}>✕</button>
          </div>
          <label className="project-switch">
            <span className="sr-only">{t("app.project")}</span>
            <select value={pid} onChange={(e) => nav(`/p/${e.target.value}/overview`)} aria-label={t("app.project")}>
              {ctx.projects.map((p) => <option key={p.id} value={p.id}>{pickName(p.names, lang, p.id)}{p.importState === "draft" ? ` · ${t("import.draftTag")}` : ""}{p.unavailable ? ` · ⚠ ${t("project.unavailableTag")}` : ""}</option>)}
            </select>
          </label>
          <Link className="import-link small" to="/import">＋ {t("import.title")}</Link>
          <nav className="nav" aria-label={t("app.name")}>
            {unavailable === undefined && <>
            <NavLink to="overview">📊 {t("nav.overview")}</NavLink>
            <NavLink to="ui">🎨 {t("nav.ui")}</NavLink>
            <div className="nav-group">{t("nav.entities")}</div>
            <EntityNav project={ctx.project} />
            <div className="nav-group" />
            <NavLink to="maps">🗺️ {t("nav.maps")}</NavLink>
            <NavLink to="audio">🔊 {t("nav.audio")}</NavLink>
            <NavLink to="agent">🤖 {t("nav.agent")}</NavLink>
            <NavLink to="tools">🛠️ {t("nav.tools")}</NavLink>
            {pluginPages.length > 0 && <div className="nav-group">{t("nav.plugins")}</div>}
            {pluginPages.map(({ plugin, page }) => <NavLink key={plugin + "/" + page.id} to={`x/${plugin}/${page.id}`}>{page.icon ?? "🧩"} {pickName(page.names, lang, page.id)}</NavLink>)}
            <div className="nav-group" />
            </>}
            <NavLink to="settings">⚙️ {t("nav.settings")}</NavLink>
          </nav>
        </aside>

        <div className="content">
          <header className="topbar">
            <button className="btn btn-ghost only-phone" onClick={() => setNavOpen(true)} aria-label={t("app.more")}>☰</button>
            <span className="topbar-project only-phone">{pickName(ctx.project.names, lang, pid)}</span>
            <span className="grow" />
            <button className="btn only-wide" onClick={() => setChatCollapsed(!chatCollapsed)}>{chatCollapsed ? `💬 ${t("chat.expand")}` : t("chat.collapse")}</button>
            <button className="btn only-mid" onClick={() => setChatOpen(!chatOpen)}>💬 {t("nav.chat")}</button>
          </header>
          <main className="main">{unavailable !== undefined && !onSettings ? <Unavailable project={ctx.project} /> : <Outlet />}</main>
        </div>

        <ChatPanel />

        <nav className="tabs only-phone" aria-label={t("nav.chat")}>
          {unavailable === undefined ? <>
          <NavLink to="overview">📊<span>{t("nav.overview")}</span></NavLink>
          {firstKind && <NavLink to={`k/${firstKind}`}>🧑<span>{t("nav.entities")}</span></NavLink>}
          <NavLink to="audio">🔊<span>{t("nav.audio")}</span></NavLink>
          </> : <NavLink to="settings/plugins">🧩<span>{t("settings.plugins")}</span></NavLink>}
          <button onClick={() => setChatOpen(true)}>💬<span>{t("nav.chat")}</span></button>
          <button onClick={() => setNavOpen(true)}>☰<span>{t("app.more")}</span></button>
        </nav>
        <SaveToast />
      </div>
    </ProjectContext.Provider>
  );
}

/** The address names a project this studio does not have (an old link, a removed or renamed project). */
export function UnknownProject({ id, projects }: { id: string; projects: ProjectInfo[] }) {
  const { t, lang } = useT();
  return (
    <div className="page narrow">
      <section className="card block">
        <h1>{t("project.unknownTitle")}</h1>
        <p>{t("project.unknownLead")} <span className="mono">{id}</span></p>
        {projects.length > 0 && <><p className="muted small">{t("project.unknownOthers")}</p>
          <div className="row wrap gap">{projects.map((p) => <Link key={p.id} className="btn" to={`/p/${encodeURIComponent(p.id)}/overview`}>{pickName(p.names, lang, p.id)}</Link>)}</div></>}
        <div className="row wrap gap"><Link className="btn btn-primary" to="/import">＋ {t("import.title")}</Link></div>
      </section>
    </div>
  );
}

/** Shown instead of the project's pages while it cannot open: why, and what to do about it. */
export function Unavailable({ project }: { project: ProjectInfo }) {
  const { t, lang } = useT();
  const why = project.unavailableWhy ?? "adapter";
  return (
    <div className="page narrow">
      <section className="card block unavailable">
        <h1>⚠ {t("project.unavailableTitle", { name: pickName(project.names, lang, project.id) })}</h1>
        <p>{t(why === "adapter" ? "project.unavailableLead" : `project.unavailableLead.${why}`)}</p>
        <div className="callout callout-error mono small" role="alert">{project.unavailable || t("project.unavailableUnknown")}</div>
        <dl className="kv"><dt>{t("project.adapter")}</dt><dd className="mono">{project.adapter}</dd>{project.root && <><dt>{t("entity.path")}</dt><dd className="mono">{project.root}</dd></>}</dl>
        <p className="muted small">{t(why === "adapter" ? "project.unavailableHint" : `project.unavailableHint.${why}`)}</p>
        {why === "adapter" && <div className="row wrap gap"><Link className="btn btn-primary" to={`/p/${encodeURIComponent(project.id)}/settings/plugins`}>🧩 {t("project.openPlugins")}</Link></div>}
      </section>
    </div>
  );
}
