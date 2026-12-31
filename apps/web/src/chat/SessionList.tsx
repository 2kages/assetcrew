import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import type { ChatProvider, ChatSession } from "../types";
import { agentName, agentOfId, sessionModel } from "./agentPick";
import { relTime } from "./assetLinks";
import { Icon } from "./icons";
import { AgentMark } from "./ModelPicker";
import { fuzzy } from "./turns";

/** Session switcher: search, status dot, agent mark, model and last activity. Newest activity first. */
export function SessionList({ sessions, providers, current, onPick, onNew, onClose, error, onRetry }: {
  sessions?: ChatSession[]; providers: ChatProvider[]; current: string | null; onPick: (id: string) => void; onNew: () => void; onClose: () => void;
  error?: string; onRetry: () => void;
}) {
  const { t, lang } = useT();
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // keyboard users land in the search; touch screens keep the keyboard closed until the field is tapped
  useEffect(() => { if (!window.matchMedia?.("(pointer: coarse)").matches) box.current?.querySelector<HTMLInputElement>("input")?.focus(); }, []);
  const mark = (s: ChatSession) => { const agent = agentOfId(providers, s.provider); return <AgentMark agent={agent} label={agentName(providers, agent)} />; };
  const time = (s: ChatSession) => s.updated ?? s.created;
  const list = (sessions ?? []).filter((s) => !q || fuzzy(q, s.title)).sort((a, b) => (time(b) || "").localeCompare(time(a) || ""));
  return (
    <div className="sl" ref={box} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div className="sl-top">
        <div className="sl-search"><Icon name="search" size={14} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("chat.searchSessions")} aria-label={t("chat.searchSessions")} /></div>
        <button type="button" className="btn sl-new" onClick={onNew}><Icon name="plus" size={14} /> {t("action.newSession")}</button>
      </div>
      <ul className="sl-list" aria-label={t("chat.sessions")}>
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" className={`sl-row ${s.id === current ? "on" : ""}`} onClick={() => onPick(s.id)} aria-current={s.id === current ? "true" : undefined}>
              <span className={`sdot sdot-${s.status}`} title={t("chat.status." + s.status)} />
              <span className="sl-main">
                <span className="sl-title">{s.title}</span>
                <span className="sl-sub">{mark(s)}{sessionModel(providers, s)}<span aria-hidden>·</span>{s.status !== "idle" ? <span className={`sl-st st-${s.status}`}>{t("chat.status." + s.status)}</span> : relTime(time(s), lang)}</span>
              </span>
            </button>
          </li>
        ))}
        {error && <li className="sl-note sl-err">{t("chat.sessionsFailed")} <button type="button" className="linklike" onClick={onRetry}>{t("app.retry")}</button></li>}
        {!error && !sessions && <li className="sl-note"><i className="spin" />{t("app.loading")}</li>}
        {sessions && list.length === 0 && <li className="sl-note">{q ? t("chat.noMatch") : t("agent.noSessions")}</li>}
      </ul>
    </div>
  );
}
