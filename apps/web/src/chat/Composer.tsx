import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, uploadChatFile } from "../api/client";
import { useT } from "../i18n";
import { act, useStudio } from "../store";
import { seg, type AudioItem, type ChatAttachment, type ChatProvider, type ChatSession, type EntitySummary, type MapItem, type MentionRef } from "../types";
import { useProject } from "../layout/project";
import { modeName, resolvePick, sessionProvider } from "./agentPick";
import { Icon } from "./icons";
import { ModelPicker, type Pick } from "./ModelPicker";
import { useQueue, type Queued } from "./queue";
import { SuggestList, useSuggestItems, type SuggestItem } from "./Suggest";
import { Attachments } from "./Timeline";
import { triggerAt } from "./turns";

type Msg = { text: string; chips: MentionRef[]; atts: ChatAttachment[] };
const EMPTY: Queued[] = [];
const coarse = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

/** Send one message to an open session. Returns false when it failed (the error toast is already shown). */
export async function sendTo(sid: string, m: Msg, behavior: "queue" | "steer", t: (k: string) => string): Promise<boolean> {
  const attachments = m.atts.map(({ id, name, mime }) => ({ id, name, mime }));
  const r = await act(t("chat.sending"), t("chat.sent"), () => api.post(`/api/chat/sessions/${seg(sid)}/messages`, { text: m.text, mentions: m.chips, attachments, behavior }));
  return r !== undefined;
}

export function Composer({ providers, session, status, sid, onSession, onProviders, assets, unavailable }: {
  providers: ChatProvider[]; session?: ChatSession; status: ChatSession["status"]; sid: string | null; onSession: (s: ChatSession) => void;
  /** Loads the providers again (an agent just told its models). */
  onProviders: () => void;
  /** Why nothing can be sent right now (no agent found, or Paseo not answering); the draft stays. */
  unavailable?: string;
  assets: { entities?: EntitySummary[]; audio?: AudioItem[]; maps?: MapItem[] };
}) {
  const { t, lang } = useT();
  const { project } = useProject();
  const { chips, draft, setDraft, removeMention, clearComposer, addMention, defaults } = useStudio();
  const running = status === "running" || status === "permission";
  const [sel, setSel] = useState<Pick>({});
  const [preview, setPreview] = useState<{ text: string; images: string[] } | null>(null);
  const [atts, setAtts] = useState<ChatAttachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const queue = useQueue((s) => (sid ? s.bySession[sid] ?? EMPTY : EMPTY));
  const q = useQueue();

  // ---- attachments ----
  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploading((n) => n + files.length);
    await Promise.all(files.map(async (f) => {
      const a = await act(t("chat.uploading"), t("chat.uploaded"), () => uploadChatFile(project.id, f));
      if (a) setAtts((l) => (l.some((x) => x.id === a.id) ? l : [...l, a]));
      setUploading((n) => n - 1);
    }));
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files);
    if (files.length) { e.preventDefault(); addFiles(files); } // plain text paste stays default
  };
  const onDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files));
  };

  // ---- agent / model / thinking / mode ----
  const pick = resolvePick(providers, sel, [defaults, project.paseo ?? {}]);
  const { avail } = pick;
  // an open session shows its own agent / model (fixed) and its current mode (changeable while it runs)
  const [sessMode, setSessMode] = useState<string>();
  useEffect(() => setSessMode(undefined), [sid, session?.mode]); // the server knows better: an agent can leave plan mode by itself
  const sessProvider = session ? sessionProvider(providers, session.provider) : undefined;
  const provider = session ? sessProvider : pick.provider;
  const model = session ? (sessProvider?.models.find((m) => m.id === session.model) ?? { id: session.model, label: session.model, thinking: [] }) : pick.model;
  const thinking = session ? session.thinking : pick.thinking;
  const mode = session ? (sessMode ?? session.mode) : pick.mode;
  const changeMode = async (m: string) => {
    if (!sid || !session) { setSel({ ...sel, provider: provider?.id, model: model?.id, thinking, mode: m }); return; }
    if (m === mode) return;
    const prev = mode; setSessMode(m);
    const r = await act(t("app.saving"), t("chat.modeChanged", { mode: modeName(t, provider, provider?.modes.find((x) => x.id === m) ?? { id: m, label: m }) }),
      () => api.post(`/api/chat/sessions/${seg(sid)}/mode`, { mode: m }));
    if (r === undefined) setSessMode(prev); else onSession({ ...session, mode: m });
  };

  // ---- context preview of the @ chips ----
  const chipKey = useMemo(() => JSON.stringify(chips), [chips]);
  useEffect(() => {
    if (!chips.length) { setPreview(null); return; }
    let alive = true;
    const id = setTimeout(() => {
      api.post<{ text: string; images: string[] }>("/api/chat/mentions/resolve", { mentions: chips }).then((r) => alive && setPreview(r), () => alive && setPreview(null));
    }, 250);
    return () => { alive = false; clearTimeout(id); };
  }, [chipKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const last = chips[chips.length - 1];
  const quick = last ? (last.type === "audio" ? ["quick.sound"] : last.type === "slot" || last.type === "version" ? ["quick.redo", "quick.review"] : ["quick.concepts", "quick.animation", "quick.redo", "quick.review"]) : [];
  const quickTexts = quick.map((k) => t(k, { label: last!.label }));

  // ---- @ / slash suggestions ----
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const trig = triggerAt(draft, caret);
  const trigKey = trig ? `${trig.ch}${trig.start}` : null;
  const showSuggest = !!trig && dismissed !== trigKey;
  const sg = useSuggestItems(project.id, lang, showSuggest ? trig : undefined, assets, quickTexts);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [trig?.query, trig?.ch, sg.drill?.id]);
  const syncCaret = () => setCaret(ta.current?.selectionStart ?? draft.length);
  const choose = (it: SuggestItem) => {
    if (!trig) return;
    const before = draft.slice(0, trig.start), after = draft.slice(caret);
    if (it.mention) {
      addMention(it.mention, { text: before + after.replace(/^ /, "") }); // the chip replaces the typed @query
    } else {
      setDraft(it.text + after);
    }
    sg.closeDrill();
    requestAnimationFrame(() => { const el = ta.current; if (!el) return; el.focus(); const pos = it.mention ? before.length : it.text!.length; el.setSelectionRange(pos, pos); setCaret(pos); });
  };

  // ---- autosize ----
  useLayoutEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    el.style.overflowY = el.scrollHeight > 200 ? "auto" : "hidden";
  }, [draft]);

  // ---- send / queue / stop ----
  const hasInput = !!(draft.trim() || chips.length || atts.length);
  const msg = (): Msg => ({ text: draft.trim(), chips, atts });
  const clear = () => { clearComposer(); setAtts([]); setCaret(0); };
  // while the agent runs, a message goes straight to it (steer) like any other; "queue" holds it until the turn ends
  const send = async (behavior: "now" | "queue" = "now") => {
    if (!hasInput || uploading || busy || unavailable) return;
    const m = msg();
    if (sid && running && behavior === "queue") { q.add(sid, m); q.setPaused(sid, false); clear(); return; }
    setBusy(true);
    try {
      if (!sid) {
        const r = await act(t("chat.sending"), t("chat.sent"), async () => {
          if (!provider || !model) throw new Error(t("chat.noProviders"));
          const attachments = m.atts.map(({ id, name, mime }) => ({ id, name, mime }));
          return api.post<ChatSession>("/api/chat/sessions", { project: project.id, provider: provider.id, model: model.id, thinking, mode, title: m.text.slice(0, 48) || m.atts[0]?.name.slice(0, 48), text: m.text, mentions: m.chips, attachments });
        });
        if (r === undefined) return; // error is already shown; the draft stays
        onSession(r); clear();
      } else if (await sendTo(sid, m, running ? "steer" : "queue", t)) { q.setPaused(sid, false); clear(); }
    } finally { setBusy(false); }
  };
  const stop = async () => {
    if (!sid) return;
    q.setPaused(sid, true);
    await act(t("chat.stopping"), t("chat.stopped"), () => api.post(`/api/chat/sessions/${seg(sid)}/stop`));
  };
  const editQueued = (x: Queued) => {
    if (!sid) return;
    q.remove(sid, x.id);
    setDraft(x.text); for (const c of x.chips) addMention(c); setAtts(x.atts);
    requestAnimationFrame(() => ta.current?.focus());
  };
  const sendQueuedNow = async (x: Queued) => {
    if (!sid) return;
    q.update(sid, x.id, { sending: true, error: undefined });
    if (await sendTo(sid, x, running ? "steer" : "queue", t)) q.remove(sid, x.id);
    else q.update(sid, x.id, { sending: false, error: t("chat.sendFailed") });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME (Vietnamese telex, CJK) is still composing
    if (showSuggest) {
      const n = sg.items.length;
      if (e.key === "ArrowDown" && n) { e.preventDefault(); setActive((active + 1) % n); return; }
      if (e.key === "ArrowUp" && n) { e.preventDefault(); setActive((active - 1 + n) % n); return; }
      if ((e.key === "Enter" || e.key === "Tab") && n && !e.shiftKey) { e.preventDefault(); choose(sg.items[active]); return; }
      if (e.key === "ArrowRight" && sg.items[active]?.drill && (e.currentTarget.selectionStart ?? 0) === draft.length) { e.preventDefault(); sg.openDrill(sg.items[active].drill!); return; }
      if (e.key === "ArrowLeft" && sg.drill) { e.preventDefault(); sg.closeDrill(); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (sg.drill) sg.closeDrill(); else setDismissed(trigKey); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (coarse() && !(e.metaKey || e.ctrlKey)) return; // touch keyboards: Enter is a new line, the button sends
      e.preventDefault();
      send(e.metaKey || e.ctrlKey ? "queue" : "now");
    }
  };

  const sendTitle = unavailable ?? (!sid ? t("chat.sendNew") : running ? t(session?.provider.startsWith("cli:") ? "chat.steerHint" : "chat.queueHint") : t("action.send"));
  const placeholder = sid ? t("chat.placeholderReply") : t("chat.placeholderNew");

  return (
    <div className={`composer ${dragging ? "composer-drop" : ""}`} onDrop={onDrop}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}>
      {queue.length > 0 && sid && (
        <div className="queue" aria-label={t("chat.queued")}>
          <div className="queue-head"><Icon name="clock" size={14} />{q.paused[sid] && !running ? t("chat.queuePaused") : t("chat.queueWaiting")}</div>
          {queue.map((x) => (
            <div key={x.id} className={`qcard ${x.error ? "qcard-err" : ""}`}>
              <div className="qcard-text">{x.chips.map((c) => `@${c.label} `).join("")}{x.text || (x.atts.length ? t("chat.images", { n: x.atts.length }) : "")}</div>
              {x.error && <div className="qcard-msg">{x.error}</div>}
              <div className="qcard-act">
                <button type="button" className="ibtn" onClick={() => editQueued(x)} disabled={x.sending} title={t("chat.queueEdit")} aria-label={t("chat.queueEdit")}><Icon name="pencil" size={14} /></button>
                <button type="button" className="ibtn" onClick={() => sendQueuedNow(x)} disabled={x.sending} title={running ? t("chat.queueSteer") : t("chat.queueSend")} aria-label={running ? t("chat.queueSteer") : t("chat.queueSend")}>{x.sending ? <i className="spin" /> : <Icon name="send" size={14} />}</button>
                <button type="button" className="ibtn" onClick={() => q.remove(sid, x.id)} disabled={x.sending} title={t("chat.queueCancel")} aria-label={t("chat.queueCancel")}><Icon name="x" size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="cbox">
        {showSuggest && <SuggestList items={sg.items} active={active} setActive={setActive} onPick={choose} onDrill={sg.openDrill} loading={sg.loading}
          title={sg.drill ? (sg.drill.detail ? sg.items[0]?.label : t("app.loading")) : undefined} onBack={sg.closeDrill} />}
        {chips.length > 0 && (
          <div className="chips">
            {chips.map((c, i) => <span key={i} className="mchip"><Icon name="at" size={12} />{c.label}<button type="button" onClick={() => removeMention(i)} aria-label={t("chat.removeChip", { label: c.label })}><Icon name="x" size={12} /></button></span>)}
          </div>
        )}
        {(atts.length > 0 || uploading > 0) && (
          <div className="row wrap gap">
            <Attachments list={atts} onRemove={(i) => setAtts((l) => l.filter((_, j) => j !== i))} />
            {uploading > 0 && <span className="muted small"><i className="spin" /> {t("chat.uploading")}</span>}
          </div>
        )}
        <textarea ref={ta} onPaste={onPaste} value={draft} rows={1} placeholder={placeholder} aria-label={placeholder}
          aria-autocomplete="list" aria-expanded={showSuggest}
          onChange={(e) => { setDraft(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
          onSelect={syncCaret} onKeyDown={onKeyDown} onBlur={() => setDismissed(trigKey)} onFocus={() => { setDismissed(null); syncCaret(); }} />
        <div className="cbar">
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <button type="button" className="ibtn" onClick={() => fileInput.current?.click()} title={t("chat.attach")} aria-label={t("chat.attach")}><Icon name="clip" /></button>
          <ModelPicker avail={avail} provider={provider} model={model} thinking={thinking} mode={mode} locked={!!sid} unavailable={unavailable} onPick={(p) => setSel(p)} onMode={changeMode} onChecked={onProviders} />
          <span className="grow" />
          {running && <button type="button" className="disc disc-stop" onClick={stop} title={t("chat.stopHint")} aria-label={t("action.stop")}><Icon name="stop" size={12} /></button>}
          <button type="button" className="disc disc-send" onClick={() => send()} disabled={!hasInput || uploading > 0 || busy || !!unavailable || (!sid && !provider)}
            title={sendTitle} aria-label={sendTitle}>{busy ? <i className="spin spin-w" /> : <Icon name="send" size={16} />}</button>
        </div>
      </div>

      {(quick.length > 0 || preview) && (
        <div className="cextra">
          {quick.length > 0 && last && <div className="quick" aria-label={t("chat.quick")}>{quickTexts.map((x) => <button type="button" key={x} className="chip" onClick={() => { setDraft(x); ta.current?.focus(); }}>{x}</button>)}</div>}
          {preview && (
            <details className="preview"><summary>{t("chat.preview")}{preview.images.length > 0 && ` · ${t("chat.images", { n: preview.images.length })}`}</summary>
              <pre>{preview.text}</pre>
              {preview.images.some((u) => /^(\/|data:)/.test(u)) && <div className="row wrap gap">{preview.images.filter((u) => /^(\/|data:)/.test(u)).map((u, i) => <img key={i} src={u} alt="" className="pv-img" />)}</div>}
            </details>
          )}
        </div>
      )}
      <div className="chint" aria-hidden>{running ? t("chat.keysRunning") : t("chat.keys")}</div>
    </div>
  );
}
