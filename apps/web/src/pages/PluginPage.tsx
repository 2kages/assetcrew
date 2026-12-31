import { createElement, useMemo, type ComponentType } from "react";
import { Link, useParams } from "react-router-dom";
import type { PluginPageProps } from "../../../../packages/plugin-sdk/src/web";
import { api } from "../api/client";
import { useT } from "../i18n";
import { pagesOf, usePluginHost } from "../plugins";
import { pickName, seg } from "../types";
import { useProject } from "../layout/project";

const pluginApi: PluginPageProps["api"] = { get: (url) => api.get(url), post: (url, body) => api.post(url, body) };

/** /p/:pid/x/:plugin/:page: a page a web plugin added with ctx.addPage. */
export function PluginPageRoute() {
  const { plugin = "", page = "" } = useParams();
  const { project } = useProject();
  const { t, lang } = useT();
  const active = usePluginHost((s) => s.active);
  const plugins = usePluginHost((s) => s.plugins);
  const loading = usePluginHost((s) => s.loading);
  const def = useMemo(() => pagesOf(active).find((x) => x.plugin === plugin && x.page.id === page)?.page, [active, plugin, page]);
  if (def) return createElement(def.Component as ComponentType<PluginPageProps>, { project, lang, t, api: pluginApi });
  const info = plugins?.find((p) => p.id === plugin);
  if (!plugins || loading.includes(plugin)) return <div className="pad muted">{t("app.loading")}</div>;
  return (
    <div className="page narrow">
      <div className="callout callout-warn stack">
        <b>{t("plugins.pageMissing")}</b>
        <span>{info ? t("plugins.pageNotRunning", { name: pickName(info.name, lang, info.id), status: t("plugins.status." + info.status) }) : t("plugins.pageUnknown", { id: plugin })}</span>
        <span><Link className="btn" to={`/p/${seg(project.id)}/settings/plugins`}>{t("plugins.open")} →</Link></span>
      </div>
    </div>
  );
}
