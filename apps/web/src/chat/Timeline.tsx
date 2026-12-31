import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useT } from "../i18n";
import { act } from "../store";
import { seg, type ChatAttachment, type ChatItem, type ChatSession } from "../types";
import { useAssetLink } from "./assetLinks";
import { Icon, toolIcon } from "./icons";
import { Markdown } from "./Markdown";
import { buildRows, clock, shortTarget, summarize, type PermItem, type Row, type ThinkItem, type ToolItem, type WorkItem } from "./turns";

type Status = ChatSession["status"];

/** Conversation: messages, folded tool work per turn, permission cards and a footer that always says what the agent is doing. */
export function Timeline({ items, sid, status, broken, agentLabel, roots, empty }: {
  items: ChatItem[]; sid: string | null; status: Status; broken: boolean; agentLabel: string; roots: string[]; empty: React.ReactNode;
}) {
  const { t } = useT();
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => buildRows(items), [items]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  useEffect(() => setOpen(new Set()), [sid]);

  // Follow new output only while the reader is at the bottom; scrolled up, show a "new messages" button instead.
  const atBottom = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const toBottom = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; atBottom.current = true; setUnseen(false); };
  const onScroll = () => {
    const el = box.current; if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (atBottom.current) setUnseen(false);
  };
  useEffect(() => { toBottom(); }, [sid]); // switching session starts at the latest message
  const last = items[items.length - 1];
  useEffect(() => {
    if (!items.length) return;
    if (atBottom.current || last?.type === "user") toBottom(); // own message just sent: always jump down
    else if (last?.type !== "status") setUnseen(true);
  }, [items.length, last]); // eslint-disable-line react-hooks/exhaustive-deps
  // rows that grow without a new item (streamed text, an expanded row, images loading) keep the view pinned
  useEffect(() => {
    const el = inner.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (atBottom.current) { const b = box.current; if (b) b.scrollTop = b.scrollHeight; } });
    ro.observe(el); return () => ro.disconnect();
  }, []);

  // working timer: a turn starts when this view sees it start (a new user message, or running with none seen yet);
  // brief idle blips between tool calls do not reset it
  const running = status === "running" || status === "permission";
  const [since, setSince] = useState<number | null>(null);
  const [lastRun, setLastRun] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastUser = [...items].reverse().find((x) => x.type === "user")?.id;
  const seenUser = useRef<string | undefined>(undefined);
  const loaded = useRef(false);
  useEffect(() => { setSince(null); setLastRun(null); seenUser.current = undefined; loaded.current = false; }, [sid]);
  useEffect(() => {
    if (!loaded.current) { loaded.current = items.length > 0; seenUser.current = lastUser; } // history replay is not a new turn
    else if (lastUser && lastUser !== seenUser.current) { seenUser.current = lastUser; setSince(Date.now()); setLastRun(null); }
  }, [lastUser, items.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (running) { setLastRun(null); if (since === null) setSince(Date.now()); }
    else if (since !== null && loaded.current) setLastRun(Date.now() - since);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!running) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [running]);

  const said = [...items].reverse().find((x) => x.type === "status");
  const lastWork = [...rows].reverse().find((r) => r.kind === "work")?.id;
  // a pending permission cannot name its call: keep the steps right above it open so the person sees what led to it
  const shown = new Set(open);
  rows.forEach((r, i) => { const prev = rows[i - 1]; if (r.kind === "permission" && r.pending && prev?.kind === "work") shown.add(prev.id); });
  const lastIsUserOrWork = rows.length > 0 && (rows[rows.length - 1].kind === "user" || rows[rows.length - 1].kind === "work");

  return (
    <div className="chat-msgs" ref={box} onScroll={onScroll} onLoadCapture={() => { if (atBottom.current) toBottom(); }}>
      <div className="chat-msgs-in" ref={inner} aria-live="polite">
        {!sid && empty}
        {sid && rows.length === 0 && !broken && <div className="tl-loading"><i className="spin" />{t("app.loading")}</div>}
        {rows.map((r) => <RowView key={rowKey(r)} row={r} sid={sid} open={shown} toggle={toggle} roots={roots} live={running && r.kind === "work" && r.id === lastWork && lastIsUserOrWork} />)}
        {broken && <div className="tl-state tl-err" role="alert"><Icon name="alert" /> {t("chat.streamLost")}</div>}
        {sid && !broken && (
          status === "permission" ? <div className="tl-state tl-wait"><Icon name="shield" /> {t("chat.waitingYou", { agent: agentLabel })}</div>
            : status === "running" ? <div className="tl-state tl-run"><Dots /> <span>{t("chat.working", { agent: agentLabel })}</span>{since !== null && <span className="tl-clock">{clock(now - since)}</span>}</div>
              : status === "error" ? <div className="tl-state tl-err" role="alert"><Icon name="alert" /> <span className="tl-why"><span>{t("chat.failed", { agent: agentLabel })}</span>{said?.type === "status" && said.status === "error" && said.message && <span className="tl-msg">{said.message}</span>}</span></div>
                : lastRun !== null && rows.length > 0 ? <div className="tl-state tl-done"><Icon name="check" /> {t("chat.doneIn", { time: clock(lastRun) })}</div> : null
        )}
      </div>
      {unseen && <button className="chat-newmsg" onClick={toBottom}><Icon name="arrowDown" size={14} /> {t("chat.newMessages")}</button>}
    </div>
  );
}

const rowKey = (r: Row) => (r.kind === "work" ? r.id : r.item.id);

function RowView({ row, sid, open, toggle, roots, live }: { row: Row; sid: string | null; open: Set<string>; toggle: (id: string) => void; roots: string[]; live: boolean }) {
  switch (row.kind) {
    case "user": return <UserMsg it={row.item} />;
    case "assistant": return <div className="msg msg-ai"><Markdown text={row.item.text} /></div>;
    case "work": return <WorkGroup row={row} open={open} toggle={toggle} roots={roots} live={live} />;
    case "permission": return <PermissionCard it={row.item} pending={row.pending} sid={sid!} />;
    case "todo": return <TodoCard items={row.item.items} />;
  }
}

function UserMsg({ it }: { it: Extract<ChatItem, { type: "user" }> }) {
  return (
    <div className="msg msg-user">
      {it.mentions?.length ? <div className="msg-chips">{it.mentions.map((m, j) => <span key={j} className="mchip mchip-ro"><Icon name="at" size={12} />{m.label}</span>)}</div> : null}
      {it.text.trim() && <Markdown text={it.text} />}
      {it.attachments?.length ? <Attachments list={it.attachments} /> : null}
    </div>
  );
}

/** Attachment chips: image thumbnails or a file name; ✕ when removable (composer). */
export function Attachments({ list, onRemove }: { list: ChatAttachment[]; onRemove?: (i: number) => void }) {
  const { t } = useT();
  return (
    <div className="atts">
      {list.map((a, i) => (
        <span key={a.id + i} className={`att ${a.image ? "att-img" : ""}`} title={a.name}>
          <a href={a.url} target="_blank" rel="noopener noreferrer">{a.image ? <img src={`${a.url}?w=240`} alt={a.name} /> : <><Icon name="file" size={14} /><span className="att-name">{a.name}</span></>}</a>
          {onRemove && <button type="button" onClick={() => onRemove(i)} aria-label={t("chat.removeChip", { label: a.name })}><Icon name="x" size={12} /></button>}
        </span>
      ))}
    </div>
  );
}

/** Consecutive tool calls / thoughts of a turn: one summary row; a single step shows as its own row. */
function WorkGroup({ row, open, toggle, roots, live }: { row: Extract<Row, { kind: "work" }>; open: Set<string>; toggle: (id: string) => void; roots: string[]; live: boolean }) {
  const { t } = useT();
  const steps = row.items;
  if (steps.length === 1) return <div className="work"><Step it={steps[0]} open={open} toggle={toggle} roots={roots} live={live} /></div>;
  const isOpen = open.has(row.id);
  const current = live ? steps[steps.length - 1] : undefined;
  const failed = steps.some((s) => s.type === "tool" && s.status === "error");
  const parts = summarize(steps).map(({ kind, n }) => t(`chat.sum.${kind}.${n === 1 ? "one" : "other"}`, { n }));
  const label = parts.join(", ");
  return (
    <div className={`work ${isOpen ? "work-open" : ""}`}>
      <button type="button" className={`step step-group ${live ? "is-live" : ""}`} onClick={() => toggle(row.id)} aria-expanded={isOpen}>
        <span className="step-ic">{failed ? <Icon name="alert" className="c-err" size={14} /> : <Icon name="wrench" size={14} />}<Icon name="chevron" size={14} className="step-chev" /></span>
        <span className="step-name">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
        {current && !isOpen && <span className="step-sub">{current.type === "tool" ? `${current.name} ${shortTarget(current, roots)}` : t("chat.thinkingLabel")}</span>}
        {live && <i className="spin spin-sm" aria-label={t("chat.status.running")} />}
      </button>
      {isOpen && <div className="work-list">{steps.map((s) => <Step key={s.id} it={s} open={open} toggle={toggle} roots={roots} live={live && s === steps[steps.length - 1]} />)}</div>}
    </div>
  );
}

function Step({ it, open, toggle, roots, live }: { it: WorkItem; open: Set<string>; toggle: (id: string) => void; roots: string[]; live: boolean }) {
  return it.type === "thinking" ? <ThinkStep it={it} open={open.has(it.id)} onToggle={() => toggle(it.id)} live={live} />
    : <ToolStep it={it} open={open.has(it.id)} onToggle={() => toggle(it.id)} roots={roots} />;
}

function ThinkStep({ it, open, onToggle, live }: { it: ThinkItem; open: boolean; onToggle: () => void; live: boolean }) {
  const { t } = useT();
  return (
    <div className="step-wrap">
      <button type="button" className={`step ${live ? "is-live" : ""}`} onClick={onToggle} aria-expanded={open}>
        <span className="step-ic"><Icon name="sparkle" size={14} /><Icon name="chevron" size={14} className="step-chev" /></span>
        <span className="step-name">{live ? t("chat.thinkingNow") : t("chat.thought")}</span>
        {!open && <span className="step-sub step-sub-text">{it.text.trim().split("\n")[0]}</span>}
      </button>
      {open && <div className="step-detail step-think"><Markdown text={it.text} /></div>}
    </div>
  );
}

function ToolStep({ it, open, onToggle, roots }: { it: ToolItem; open: boolean; onToggle: () => void; roots: string[] }) {
  const { t } = useT();
  const target = shortTarget(it, roots);
  const asset = useAssetLink(it.path ?? "");
  const hasDetail = !!(it.input || it.output);
  return (
    <div className="step-wrap">
      <div className="step-line">
        <button type="button" className={`step ${it.status === "running" ? "is-live" : ""} ${it.status === "error" ? "is-err" : ""}`} onClick={hasDetail ? onToggle : undefined} aria-expanded={hasDetail ? open : undefined} disabled={!hasDetail}>
          <span className="step-ic">{it.status === "error" ? <Icon name="alert" size={14} className="c-err" /> : <Icon name={toolIcon(it.kind)} size={14} />}{hasDetail && <Icon name="chevron" size={14} className="step-chev" />}</span>
          <span className="step-name">{it.name}</span>
          {target && <span className="step-sub" title={target}>{target}</span>}
          {it.status === "running" && <i className="spin spin-sm" aria-label={t("chat.status.running")} />}
        </button>
        {asset && <Link className="step-open" to={asset.route} title={asset.label}>{t("chat.openAsset")}</Link>}
      </div>
      {open && hasDetail && (
        <div className={`step-detail ${it.status === "error" ? "step-detail-err" : ""}`}>
          {it.input && it.kind === "shell" ? <pre className="step-cmd">$ {it.input}</pre> : it.input && it.input !== it.path ? <pre className="step-cmd">{it.input}</pre> : null}
          {it.output && <pre className="step-out">{it.output}</pre>}
        </div>
      )}
    </div>
  );
}

/** Consent card. The text shown is the backend's own summary, in full (all lines, no path shortening): what you approve is what you read. */
function PermissionCard({ it, pending, sid }: { it: PermItem; pending: boolean; sid: string }) {
  const { t } = useT();
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [answer, setAnswer] = useState<"allow" | "deny" | null>(null);
  const respond = async (allow: boolean) => {
    setBusy(allow ? "allow" : "deny");
    const r = await act(t("app.saving"), allow ? t("chat.allowed") : t("chat.denied"),
      () => api.post(`/api/chat/sessions/${seg(sid)}/permissions/${seg(it.requestId)}`, { allow }));
    setBusy(null);
    if (r !== undefined) setAnswer(allow ? "allow" : "deny");
  };
  const sep = it.summary.indexOf(": ");
  const toolName = sep > 0 ? it.summary.slice(0, sep) : it.summary;
  const target = sep > 0 ? it.summary.slice(sep + 2) : "";
  const live = pending && !answer;
  return (
    <div className={`perm ${live ? "perm-live" : "perm-done"}`} role={live ? "alertdialog" : undefined} aria-label={t("chat.permission")}>
      <div className="perm-head"><Icon name="shield" size={16} /><b>{live ? t("chat.permAsk", { tool: toolName }) : toolName}</b>
        {!live && <span className={`perm-result ${answer === "deny" ? "c-err" : ""}`}>{answer !== "deny" && <Icon name="check" size={12} />}{answer === "deny" ? t("chat.denied") : answer === "allow" ? t("chat.allowed") : t("chat.answered")}</span>}</div>
      {target && <pre className="perm-target">{target}</pre>}
      {it.detailsUnavailable && live && <div className="perm-note"><Icon name="alert" size={14} />{t("chat.permNoDetail")}</div>}
      {live ? (
        <div className="perm-actions">
          <button type="button" className="btn perm-deny" disabled={!!busy} onClick={() => respond(false)}>{busy === "deny" ? <i className="spin" /> : <Icon name="x" size={14} />} {t("chat.deny")}</button>
          <button type="button" className="btn btn-primary perm-allow" disabled={!!busy} onClick={() => respond(true)}>{busy === "allow" ? <i className="spin" /> : <Icon name="check" size={14} />} {t("chat.allow")}</button>
        </div>
      ) : null}
    </div>
  );
}

function TodoCard({ items }: { items: { text: string; done: boolean; active?: boolean }[] }) {
  const { t } = useT();
  const done = items.filter((x) => x.done).length;
  return (
    <div className="todo">
      <div className="todo-head"><Icon name="list" size={14} /> {t("chat.tasks")} <span className="muted">{done}/{items.length}</span></div>
      <ul>{items.map((x, i) => <li key={i} className={x.done ? "done" : x.active ? "active" : ""}><span className="todo-box">{x.done ? <Icon name="check" size={12} /> : x.active ? <i className="spin spin-sm" /> : null}</span>{x.text}</li>)}</ul>
    </div>
  );
}

/** Six blinking dots: the agent is working. */
export function Dots() { return <span className="dots6" aria-hidden><i /><i /><i /><i /><i /><i /></span>; }
