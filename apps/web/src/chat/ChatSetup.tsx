import { useCallback, useEffect } from "react";
import { Link } from "react-router-dom";
import { useApi, type ApiState } from "../api/hooks";
import { useT } from "../i18n";
import { useProject } from "../layout/project";
import { useStudio } from "../store";
import { seg, type ChatProvider } from "../types";

/** GET /api/chat/status. "missing" = no agent CLI and no Paseo found or turned on, "down" = Paseo installed but not answering, and no CLI to use instead. */
export interface ChatStatus { state: "ready" | "missing" | "down"; message?: string }

/** Why the chat cannot be used, or undefined when it can (or when nothing is known). Asks the server only when the lists look wrong. */
export function useChatSetup(providers: ApiState<ChatProvider[]>, sessions?: Pick<ApiState<unknown>, "error" | "reload">) {
  const trouble = !!providers.error || !!sessions?.error || providers.data?.length === 0;
  const status = useApi<ChatStatus>(trouble ? "/api/chat/status" : null);
  const problem = trouble && status.data && status.data.state !== "ready" ? status.data : undefined;
  const [r1, r2, r3] = [status.reload, providers.reload, sessions?.reload];
  const check = useCallback(() => { r1(); r2(); r3?.(); }, [r1, r2, r3]);
  // the session list is polled: once it answers again, look again at the rest
  const failing = !!sessions?.error;
  useEffect(() => { if (!failing && trouble) check(); }, [failing]); // eslint-disable-line react-hooks/exhaustive-deps
  return { problem, check, checking: status.loading || providers.loading };
}

export function ChatSetup({ problem, check, checking }: { problem: ChatStatus; check: () => void; checking: boolean }) {
  const { t } = useT();
  const { project } = useProject();
  const setChatOpen = useStudio((s) => s.setChatOpen);
  const missing = problem.state === "missing";
  return (
    <div className="chat-empty" role="status">
      <b>{t(missing ? "chat.setupMissing" : "chat.setupDown")}</b>
      <p>{t(missing ? "chat.setupMissingLead" : "chat.setupDownLead")}</p>
      {!missing && problem.message && <p className="mono small">{problem.message}</p>}
      <div className="row wrap gap">
        {/* on a phone the chat covers the page the link opens */}
        <Link className={`btn ${missing ? "btn-primary" : ""}`} to={`/p/${seg(project.id)}/settings/agents`} onClick={() => setChatOpen(false)}>{t("chat.setupAgents")}</Link>
        <button type="button" className="btn" onClick={check} disabled={checking}>{checking && <i className="spin" />}{t("chat.setupCheck")}</button>
        {missing && <a href="https://paseo.sh" target="_blank" rel="noreferrer">{t("chat.setupInstall")} ↗</a>}
      </div>
      <p>{t("chat.setupRest")}</p>
      <p>{t("chat.setupTerminal")}</p>
      {missing && <p className="small">{t("chat.setupRestart")}</p>}
    </div>
  );
}
