import { useEffect, useMemo, useRef, useState } from "react";
import { useApi } from "../api/hooks";
import { useT } from "../i18n";
import { useStudio } from "../store";
import { pickName, seg, type ChatProvider, type ChatSession } from "../types";
import { useProject } from "../layout/project";
import { agentName, sessionModel, sessionProvider } from "./agentPick";
import { onAgentsChanged } from "./agentsChanged";
import { AssetLinks, useAssetTargets } from "./assetLinks";
import { ChatSetup, useChatSetup } from "./ChatSetup";
import { Composer, sendTo } from "./Composer";
import { Icon } from "./icons";
import { useQueue } from "./queue";
import { SessionList } from "./SessionList";
import { Timeline } from "./Timeline";
import { useChatStream } from "./useChat";
import "./chat.css";

export function ChatPanel() {
  const { t, lang } = useT();
  const { project } = useProject();
  const s = useStudio();
  const [listOpen, setListOpen] = useState(false);
  const providers = useApi<ChatProvider[]>("/api/chat/providers");
  const sessions = useApi<ChatSession[]>(`/api/chat/sessions?project=${seg(project.id)}`);
  const sessionsReload = sessions.reload;
  const setup = useChatSetup(providers, sessions);
  const { items, live, broken } = useChatStream(s.sessionId);
  const session = sessions.data?.find((x) => x.id === s.sessionId);
  const status = live ?? session?.status ?? "idle";
  const assets = useAssetTargets(project, lang);
  const links = useMemo(() => ({ root: project.root, targets: assets.targets }), [project.root, assets.targets]);
  const roots = useMemo(() => [project.root], [project.root]);
  const list = providers.data ?? [];
  const agentLabel = session ? agentName(list, sessionProvider(list, session.provider).agent) : t("chat.agent");
  const modelName = session ? sessionModel(list, session) : "";

  useEffect(() => onAgentsChanged(setup.check), [setup.check]);
  // starting a session tells the server the models and modes of a CLI nobody had checked
  const news = !!session && !!live && live !== "running" && !!list.find((p) => p.id === session.provider)?.unchecked, providersReload = providers.reload;
  useEffect(() => { if (news) providersReload(); }, [news, providersReload]);
  // session list refresh (status changes) while the panel is mounted
  useEffect(() => { const id = setInterval(sessionsReload, 6000); return () => clearInterval(id); }, [sessionsReload]);
  useEffect(() => { if (live) sessionsReload(); }, [live, sessionsReload]);
  // a stored session from another project disappears from the list: fall back to a new one
  useEffect(() => { if (s.sessionId && sessions.data && !session) s.setSession(null); }, [sessions.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // queued messages go out one at a time when the live stream reports the session idle (not after Stop)
  const prevLive = useRef(live);
  useEffect(() => {
    const was = prevLive.current; prevLive.current = live;
    const sid = s.sessionId;
    // also on the first idle after (re)opening the session: a turn that ended while another session was open
    if (!sid || live !== "idle" || was === "idle") return;
    const st = useQueue.getState();
    const next = (st.bySession[sid] ?? []).find((x) => !x.sending && !x.error);
    if (!next || st.paused[sid]) return;
    st.update(sid, next.id, { sending: true });
    sendTo(sid, next, "queue", t).then((ok) => {
      if (ok) useQueue.getState().remove(sid, next.id);
      else useQueue.getState().update(sid, next.id, { sending: false, error: t("chat.sendFailed") });
    });
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  // phone sheet: drag the handle down to close
  const drag = useRef<{ y: number; dy: number } | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const onHandleDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY, dy: 0 }; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); };
  const onHandleMove = (e: React.PointerEvent) => {
    if (!drag.current || !sheet.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    sheet.current.style.transform = `translateY(${drag.current.dy}px)`; sheet.current.style.transition = "none";
  };
  const onHandleUp = () => {
    if (!drag.current || !sheet.current) return;
    const close = drag.current.dy > 90; drag.current = null;
    sheet.current.style.transform = ""; sheet.current.style.transition = "";
    if (close) s.setChatOpen(false);
  };

  const open = s.chatOpen, collapsed = s.chatCollapsed;
  const newSession = () => { s.setSession(null); setListOpen(false); };
  const title = session ? session.title : t("chat.newChat");

  const notice = setup.problem && <ChatSetup problem={setup.problem} check={setup.check} checking={setup.checking} />;
  const empty = notice ?? (
    <div className="chat-empty">
      <b>{t("chat.emptyTitle", { project: pickName(project.names, lang, project.id) })}</b>
      <p>{t("chat.draftHint")}</p>
      <ul>
        <li><Icon name="at" size={14} />{t("chat.tipMention")}</li>
        <li><Icon name="image" size={14} />{t("chat.tipImage")}</li>
        <li><Icon name="slash" size={14} />{t("chat.tipSlash")}</li>
      </ul>
    </div>
  );

  return (
    <>
      <div className={`chat-scrim ${open ? "on" : ""}`} onClick={() => s.setChatOpen(false)} aria-hidden />
      <aside ref={sheet} className={`chat ${open ? "chat-open" : ""} ${collapsed ? "chat-collapsed" : ""}`} aria-label={t("chat.title")}>
        <div className="chat-handle" onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={onHandleUp} aria-hidden><i /></div>
        <header className="chat-head">
          <button type="button" className={`chat-title ${listOpen ? "on" : ""}`} onClick={() => setListOpen(!listOpen)} aria-expanded={listOpen}
            aria-label={`${t("chat.sessions")}: ${title}`}>
            {session ? <span className={`sdot sdot-${status}`} title={t("chat.status." + status)} /> : <span className="sdot sdot-new" />}
            <span className="chat-title-main">
              <span className="chat-title-text">{title}</span>
              <span className="chat-title-sub">{pickName(project.names, lang, project.id)}{!session ? <> · {t("chat.notStarted")}</> : status !== "idle" ? <> · <span className={`st-${status}`}>{t("chat.status." + status)}</span></> : modelName ? <> · {modelName}</> : null}</span>
            </span>
            <Icon name="chevronDown" size={14} className="chat-title-caret" />
          </button>
          <button type="button" className="ibtn" onClick={newSession} title={t("action.newSession")} aria-label={t("action.newSession")}><Icon name="plus" /></button>
          <button type="button" className="ibtn only-notwide" onClick={() => s.setChatOpen(false)} aria-label={t("app.close")} title={t("app.close")}><Icon name="x" /></button>
        </header>
        {listOpen && (
          <SessionList sessions={sessions.data} providers={list} current={s.sessionId} error={sessions.error} onRetry={sessionsReload}
            onPick={(id) => { s.setSession(id); setListOpen(false); }} onNew={newSession} onClose={() => setListOpen(false)} />
        )}
        <AssetLinks.Provider value={links}>
          <Timeline items={items} sid={s.sessionId} status={status} broken={broken} agentLabel={agentLabel} roots={roots} empty={empty} />
        </AssetLinks.Provider>
        {s.sessionId && notice}
        <Composer providers={list} onProviders={providers.reload} session={session} status={status} sid={s.sessionId} assets={assets}
          unavailable={setup.problem && t(setup.problem.state === "missing" ? "chat.setupMissing" : "chat.setupDown")}
          onSession={(x) => { s.setSession(x.id); sessionsReload(); }} />
      </aside>
    </>
  );
}
