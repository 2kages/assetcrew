import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api } from "../api/client";
import { optLabel, useT } from "../i18n";
import { seg, type ChatAgent, type ChatAgentsInfo, type ChatModel, type ChatProvider } from "../types";
import { agentName, agentsOf, mainProvider, modeName } from "./agentPick";
import { notifyAgentsChanged } from "./agentsChanged";
import { fuzzy } from "./turns";
import { Icon } from "./icons";

export type Pick = { provider?: string; model?: string; thinking?: string; mode?: string };

/** Agents with a colour of their own in chat.css. */
const BRAND = ["claude", "codex", "antigravity"];
/** The same colour for an id everywhere, dark enough for white text on every hue. */
export function agentColor(agent: ChatAgent): string {
  let h = 2166136261;
  for (const c of agent) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
  return `hsl(${h % 360} 55% 30%)`;
}

/** The agent's letter mark, coloured per family. */
export function AgentMark({ agent, label }: { agent?: ChatAgent; label?: string }) {
  const brand = !!agent && BRAND.includes(agent);
  const style: CSSProperties | undefined = agent && !brand ? { background: agentColor(agent) } : undefined;
  return <span className={`amark ${brand ? `amark-${agent}` : ""}`} style={style} title={label} aria-hidden>{agent === "codex" ? "Cx" : (label || agent || "?").charAt(0).toUpperCase()}</span>;
}

type Ask = "busy" | "failed";
type PickerProps = {
  avail: ChatProvider[]; provider?: ChatProvider; model?: ChatModel; thinking?: string; mode?: string; locked: boolean;
  onPick: (p: Pick) => void; onMode: (mode: string) => void;
};

/**
 * One pill for agent · model · thinking · mode. The popover changes them for a new session; an open session keeps its
 * agent / model / thinking and only the mode can change. Account names appear only inside the open popover.
 */
export function ModelPicker({ unavailable, onChecked, ...p }: PickerProps & { unavailable?: string; /** a CLI told its models: load the providers again */ onChecked: () => void }) {
  const { t } = useT();
  const { avail, provider, model, thinking, mode, locked } = p;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const agent = provider?.agent;
  const name = agent ? provider.agentLabel ?? agentName(avail, agent) : "";
  const modeOpt = provider?.modes.find((x) => x.id === mode) ?? (mode ? { id: mode, label: mode } : undefined);
  const modeLabel = modeOpt ? modeName(t, provider, modeOpt) : "";
  const thinkLabel = thinking ? optLabel(t, "thinking", { id: thinking, label: thinking }) : "";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  const close = () => { setOpen(false); pill.current?.focus(); };

  // a CLI starts only when the person looks at its models, and once: a failed check is repeated from Settings
  const asked = useRef(new Set<ChatAgent>());
  const [asks, setAsks] = useState<Record<ChatAgent, Ask | undefined>>({});
  const toAsk = open && !locked && provider?.unchecked ? provider.agent : undefined;
  useEffect(() => {
    if (!toAsk || asked.current.has(toAsk)) return;
    asked.current.add(toAsk);
    const done = (r: Ask | undefined) => { setAsks((a) => ({ ...a, [toAsk]: r })); onChecked(); notifyAgentsChanged(); };
    setAsks((a) => ({ ...a, [toAsk]: "busy" }));
    api.post<ChatAgentsInfo>(`/api/chat/agents/${seg(toAsk)}/check`)
      .then((r) => done(r.clis.find((c) => c.id === toAsk)?.state === "ready" ? undefined : "failed"), () => done("failed"));
  }, [toAsk, onChecked]);

  const summary = [model?.label, thinkLabel, modeLabel].filter(Boolean).join(" · ");
  const full = [name, summary].filter(Boolean).join(" · ");
  const shown = provider && (provider.available || !unavailable) ? summary || name : unavailable ?? t("chat.noProviders");
  return (
    <div className="mp" ref={wrap} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); } }}>
      <button ref={pill} type="button" className={`mp-pill ${open ? "on" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog"
        title={full} aria-label={`${t("chat.agentSettings")}: ${full}`}>
        <AgentMark agent={agent} label={name} />
        <span className="mp-sum">{shown}</span>
        <Icon name="chevronDown" size={14} className="mp-caret" />
      </button>
      {open && <div className="mp-pop" role="dialog" aria-label={t("chat.agentSettings")}><PickerBody {...p} ask={agent ? asks[agent] : undefined} close={close} /></div>}
    </div>
  );
}

/** Inside of the popover. `ask`: the CLI is being asked for its models, or did not give them. */
export function PickerBody({ avail, provider, model, thinking, mode, locked, onPick, onMode, ask, close }: PickerProps & { ask?: Ask; close: () => void }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const agent = provider?.agent;
  const name = agent ? provider.agentLabel ?? agentName(avail, agent) : "";
  const thinkLabel = thinking ? optLabel(t, "thinking", { id: thinking, label: thinking }) : "";
  const accounts = avail.filter((p) => p.agent === agent);
  const models = (provider?.models ?? []).filter((m) => !q || fuzzy(q, m.label, m.id));
  return (
    <div onKeyDown={(e) => { if (e.key === "Escape" && q) { e.stopPropagation(); setQ(""); } }}>
      {locked ? (
        <div className="mp-sec">
          <div className="mp-h">{t("chat.agent")}</div>
          <div className="mp-fixed"><AgentMark agent={agent} label={name} /><span>{[name, model?.label, thinkLabel].filter(Boolean).join(" · ")}</span></div>
          <div className="mp-note">{t("chat.fixedForSession")}</div>
        </div>
      ) : (
        <>
          <div className="mp-sec">
            <div className="mp-h">{t("chat.agent")}</div>
            <div className="mp-seg" role="radiogroup" aria-label={t("chat.agent")}>
              {agentsOf(avail).map((a) => (
                <button key={a.id} type="button" role="radio" aria-checked={a.id === agent} className={a.id === agent ? "on" : ""}
                  onClick={() => onPick({ provider: mainProvider(avail, a.id)?.id })}><AgentMark agent={a.id} label={a.label} />{a.label}</button>
              ))}
            </div>
            {accounts.length > 1 && (
              <label className="mp-acct"><span>{t("chat.account")}</span>
                <select value={provider?.id ?? ""} onChange={(e) => onPick({ provider: e.target.value, model: model?.id, thinking, mode })}>
                  {accounts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select></label>
            )}
          </div>
          <div className="mp-sec">
            <div className="mp-h">{t("chat.model")}</div>
            {ask === "busy" && <div className="mp-note" role="status"><i className="spin" />{t("chat.askingModels", { agent: name })}</div>}
            {ask === "failed" && provider?.unchecked && <div className="mp-note" role="status">{t("chat.askModelsFailed", { agent: name })}</div>}
            {(provider?.models.length ?? 0) > 8 && (
              <input className="mp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("chat.searchModels")} aria-label={t("chat.searchModels")} />
            )}
            <div className="mp-list" role="listbox" aria-label={t("chat.model")}>
              {models.map((m) => (
                <button key={m.id} type="button" role="option" aria-selected={m.id === model?.id} className={m.id === model?.id ? "on" : ""}
                  onClick={() => onPick({ provider: provider?.id, model: m.id, mode })}>
                  <span className="grow">{m.label}</span>{m.id === model?.id && <Icon name="check" size={14} />}
                </button>
              ))}
              {models.length === 0 && <div className="mp-note">{t("chat.noMatch")}</div>}
            </div>
          </div>
          {(model?.thinking.length ?? 0) > 0 && (
            <div className="mp-sec">
              <div className="mp-h">{t("chat.thinking")}</div>
              <div className="mp-chips" role="radiogroup" aria-label={t("chat.thinking")}>
                {model!.thinking.map((x) => (
                  <button key={x.id} type="button" role="radio" aria-checked={x.id === thinking} className={x.id === thinking ? "on" : ""}
                    onClick={() => onPick({ provider: provider?.id, model: model?.id, thinking: x.id, mode })}>{optLabel(t, "thinking", x)}</button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {provider && !provider.available && <div className="mp-sec"><div className="mp-note">{t("chat.agentGone", { agent: name })}</div></div>}
      {provider?.available && (provider.modes.length === 0 || provider.asks === "own") && ask !== "busy" && <div className="mp-sec"><div className="mp-note">{t("chat.ownModes", { agent: name })}</div></div>}
      {(provider?.modes.length ?? 0) > 0 && (
        <div className="mp-sec">
          <div className="mp-h">{t("chat.mode")}</div>
          <div className="mp-modes" role="radiogroup" aria-label={t("chat.mode")}>
            {provider!.modes.map((x) => {
              const hint = provider!.asks === "own" && x.id === "default" ? "chat.modeHint." : t(`chat.modeHint.${agent}.${x.id}`);
              const hint2 = hint !== "chat.modeHint." && hint.startsWith("chat.modeHint.") ? t(`chat.modeHint.${x.id}`) : hint;
              return (
                <button key={x.id} type="button" role="radio" aria-checked={x.id === mode} className={x.id === mode ? "on" : ""}
                  onClick={() => { onMode(x.id); if (locked) close(); }}>
                  <span className="mp-radio" aria-hidden />
                  <span className="grow"><span className="mp-mode">{modeName(t, provider, x)}</span>
                    {!hint2.startsWith("chat.modeHint.") && <span className="mp-hint">{hint2}</span>}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
