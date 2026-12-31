import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { create } from "zustand";
import { useApi } from "../api/hooks";
import { Async, Modal } from "../components/common";
import { useT } from "../i18n";
import { pickName, seg, thumbUrl, type ToolInfo, type ToolMedia } from "../types";
import { toolKey, toolsFor, type ToolRef } from "./helpers";
import { ToolRunner } from "./ToolRunner";

/** An asset the "Tools" button was pressed on. */
export interface ToolAsset { pid: string; ref: ToolRef; media: ToolMedia; label: string; thumb?: string; fps?: number }

const useToolDialog = create<{ open: ToolAsset | null }>(() => ({ open: null }));
/** Open the tools dialog on one asset (entity page, audio page, image viewer). */
export const openTools = (a: ToolAsset) => useToolDialog.setState({ open: a });

/** Mounted once in App: the dialog of the asset "Tools" buttons. */
export function ToolDialogHost() {
  const open = useToolDialog((s) => s.open);
  // another page (a link in the results, back button): the dialog belongs to the page it was opened on
  const path = useLocation().pathname;
  const at = useRef(path);
  useEffect(() => { if (at.current !== path) { at.current = path; useToolDialog.setState({ open: null }); } }, [path]);
  if (!open) return null;
  return <ToolDialog key={JSON.stringify(open.ref)} asset={open} onClose={() => useToolDialog.setState({ open: null })} />;
}

function ToolDialog({ asset, onClose }: { asset: ToolAsset; onClose: () => void }) {
  const { t } = useT();
  const tools = useApi<ToolInfo[]>(`/api/p/${seg(asset.pid)}/tools`);
  return (
    <Modal title={t("tools.dialogTitle", { name: asset.label })} onClose={onClose} wide>
      <div className="stack">
        <div className="tool-asset">
          {asset.thumb && <span className="mini stage-checker"><img src={thumbUrl(asset.thumb, 160)} alt="" /></span>}
          <b className="grow">{asset.label}</b>
          <span className="tag tag-muted">{t("tools.media." + asset.media)}</span>
        </div>
        <Async state={tools}>{(all) => <ToolChoice asset={asset} tools={toolsFor(all, asset.media)} onClose={onClose} />}</Async>
      </div>
    </Modal>
  );
}

function ToolChoice({ asset, tools, onClose }: { asset: ToolAsset; tools: ToolInfo[]; onClose: () => void }) {
  const { t, lang } = useT();
  const [chosen, setChosen] = useState(() => toolKey(tools.find((x) => x.available) ?? tools[0] ?? { plugin: "", id: "" }));
  const tool = tools.find((x) => toolKey(x) === chosen);
  if (!tools.length) return (
    <div className="empty stack">
      <span>{t("tools.noneForMedia", { media: t("tools.media." + asset.media) })}</span>
      <span><Link to={`/p/${seg(asset.pid)}/settings/plugins`} onClick={onClose}>{t("tools.morePlugins")} →</Link></span>
    </div>
  );
  return (
    <>
      <div className="row wrap gap" role="tablist" aria-label={t("tools.title")}>
        {tools.map((x) => (
          <button key={toolKey(x)} role="tab" aria-selected={toolKey(x) === chosen} className={`chip ${toolKey(x) === chosen ? "on" : ""} ${x.available ? "" : "chip-dim"}`}
            title={x.available ? text(x.description, lang) : t("tools.whyUnavailable", { reason: x.reason ?? "" })} onClick={() => setChosen(toolKey(x))}>
            {pickName(x.names, lang, x.id)}{!x.available && <em>{t("tools.unavailable")}</em>}
          </button>
        ))}
      </div>
      {tool && <ToolHead tool={tool} />}
      {tool && <ToolRunner key={chosen} pid={asset.pid} tool={tool} target={asset.ref} fps={asset.fps} media={asset.media} />}
    </>
  );
}

const text = (v: ToolInfo["description"], lang: "en" | "vi") => (typeof v === "string" ? v : pickName(v, lang));

/** Name, plugin, description, what it accepts and why it cannot run. */
export function ToolHead({ tool }: { tool: ToolInfo }) {
  const { t, lang } = useT();
  return (
    <div className="tool-head">
      <div className="row wrap gap"><h3>{pickName(tool.names, lang, tool.id)}</h3><span className="tag tag-muted">{pickName(tool.pluginName, lang, tool.plugin)}</span>
        {tool.accepts.map((m) => <span key={m} className="tag">{t("tools.media." + m)}</span>)}</div>
      {tool.description && <p className="muted small">{text(tool.description, lang)}</p>}
      {!tool.available && <div className="callout callout-warn small">⚠ {t("tools.whyUnavailable", { reason: tool.reason ?? t("tools.unavailable") })}</div>}
    </div>
  );
}
