import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ChatItem, ChatProvider, ChatSession } from "../../../../packages/schema/src/index.ts";
import { ls, now, writeJsonAtomic } from "../util.ts";
import { AcpConn, AcpError, readOffer, type Offer } from "./acp.ts";
import type { ChatBackend, CreateOpts, SendOpts } from "./backend.ts";
import { modeOk, type CliDef } from "./catalog.ts";
import { hello, type CliAgents } from "./cliAgents.ts";

const IDLE_MS = 10 * 60_000;
const DETAIL_MAX = 4000;
export const CLI_SESSION = "cli-";
const cap = (s: string) => (s.length > DETAIL_MAX ? `${s.slice(0, DETAIL_MAX)}\n…` : s);
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
type Perm = Extract<ChatItem, { type: "permission" }>;

/** What is kept of a session. `acpId` is the CLI's own id; it can be resumed once a prompt was `sent`. */
interface Rec extends ChatSession { agent: string; cwd: string; env?: Record<string, string>; acpId?: string; sent?: boolean; message?: string }
type Waiting = SendOpts & { /** its text is in the timeline already */ shown?: boolean };
interface Live {
  rec: Rec; items: Map<string, ChatItem>;
  subs: Set<(c: ChatItem) => void>; queue: Waiting[]; pumping: boolean; cancelled: boolean; turn: string;
  /** What `conn` was started as: the settings can change under it. */
  def?: CliDef; command?: string;
  conn?: AcpConn; ready: boolean; images: boolean; offer?: Offer; mode?: string;
  /** Merged tool calls by the CLI's id: updates carry only what changed. `over` = its turn has ended. */
  calls: Map<string, any>;
  last?: { kind: string; mid?: string; id: string; text: string };
  perms: Map<string, { item: Perm; options: any[]; answer: (optionId?: string) => void }>;
  /** New items that arrived while a question is open: shown after the answer, or the card would no longer be the last thing. */
  held: ChatItem[];
  idle?: NodeJS.Timeout; saving?: NodeJS.Timeout;
}

// ---- ACP → ChatItem
const KINDS: Record<string, string> = { execute: "shell", read: "read", edit: "edit", delete: "edit", move: "edit", search: "search", fetch: "fetch", switch_mode: "plan" };
const NAMES: Record<string, string> = { shell: "Shell", read: "Read", edit: "Edit", search: "Search", fetch: "Fetch", plan: "Plan", other: "Tool" };
const commandOf = (raw: any): string | undefined => { const c = raw?.command ?? raw?.CommandLine ?? raw?.cmd; return Array.isArray(c) ? c.join(" ") : str(c); };
const lines = (p: string, s: unknown) => (str(s) ? (s as string).split("\n").map((l) => p + l).join("\n") : "");

/**
 * What a consent card shows of a call: its command, every other field of the input (`sandbox: false` matters as much as a
 * path), and the change it carries. Never shortened, nothing left out: what the person allows is what they read.
 */
export function callInput(c: any): string | undefined {
  const raw = c?.rawInput, cmd = commandOf(raw), out: string[] = [];
  if (cmd) {
    const used = ["command", "CommandLine", "cmd"].find((k) => raw[k] !== undefined && raw[k] !== null);
    const rest = Object.entries(raw).filter(([k]) => k !== used);
    out.push(cmd); if (rest.length) out.push(JSON.stringify(Object.fromEntries(rest), null, 2));
  } else if (str(raw)) out.push(raw);
  else if (raw && typeof raw === "object" && Object.keys(raw).length) out.push(JSON.stringify(raw, null, 2));
  for (const d of Array.isArray(c?.content) ? c.content : []) if (d?.type === "diff") out.push([d.path, lines("- ", d.oldText), lines("+ ", d.newText)].filter(Boolean).join("\n"));
  return out.join("\n") || undefined;
}
export function toolItem(c: any): Extract<ChatItem, { type: "tool" }> {
  const kind = KINDS[c.kind] ?? "other", content: any[] = Array.isArray(c.content) ? c.content : [];
  const diffs = content.filter((x) => x?.type === "diff");
  const file = str(diffs[0]?.path) ?? (kind === "shell" ? undefined : str(c.locations?.[0]?.path));
  const raw = c.rawOutput;
  const said = content.map((x) => (x?.type === "content" ? str(x.content?.text) : undefined)).filter(Boolean).join("\n");
  const out = str(raw) ?? [raw?.output_for_prompt, raw?.formatted_output, raw?.aggregated_output, raw?.output, raw?.stdout, raw?.error, raw?.message].map(str).find(Boolean);
  const done = c.status === "completed" || c.status === "failed";
  const output = diffs.length ? diffs.map((d) => [lines("- ", d.oldText), lines("+ ", d.newText)].filter(Boolean).join("\n")).join("\n") : done ? out ?? str(said) : undefined;
  const input = kind === "shell" ? commandOf(c.rawInput) ?? str(c.title) : kind === "other" ? callInput(c) : file ?? str(c.title);
  return { type: "tool", id: `t-${c.toolCallId}`, name: str(c.name) ?? NAMES[kind], summary: str(c.title) ?? NAMES[kind], kind, status: c.status === "failed" ? "error" : c.status === "completed" ? "ok" : "running",
    ...(file ? { path: file } : {}), ...(input ? { input: cap(input) } : {}), ...(output ? { output: cap(output) } : {}) };
}

/** An item from an earlier run of the studio: nothing in it is running or waiting for an answer any more. */
const settled = (it: ChatItem): ChatItem => (it.type === "permission" ? { ...it, resolved: true } : it.type === "tool" && it.status === "running" ? { ...it, status: "error" } : it);

/** Chat sessions with agent CLIs the studio runs itself, over ACP. One process per session while it is used; the transcript is the studio's own. */
export class CliBackend implements ChatBackend {
  private live = new Map<string, Live>();
  private dir: string;
  constructor(readonly agents: CliAgents, private idleMs = IDLE_MS) {
    agents.onOff = (id) => { for (const s of this.live.values()) if (s.rec.agent === id) { void this.stop(s.rec.id); s.conn?.kill(); } };
    this.dir = path.join(agents.dataDir, "chat", "cli");
    for (const f of ls(this.dir)) {
      if (!/^cli-[\w-]+\.json$/.test(f)) continue;
      try { const rec = JSON.parse(fs.readFileSync(path.join(this.dir, f), "utf8")) as Rec; if (rec.status === "running" || rec.status === "permission") rec.status = "idle"; this.add(rec); } catch { /* damaged: not listed */ }
    }
  }
  private add(rec: Rec): Live {
    const s: Live = { rec, items: new Map(), subs: new Set(), queue: [], pumping: false, cancelled: false, turn: "", ready: false, images: true, calls: new Map(), perms: new Map(), held: [] };
    this.live.set(rec.id, s); return s;
  }
  private get(id: string): Live {
    const s = this.live.get(id); if (!s) throw new Error(`session ${id} is gone`);
    if (!s.items.size) try { for (const it of JSON.parse(fs.readFileSync(path.join(this.dir, `${id}.items.json`), "utf8")) as ChatItem[]) s.items.set(it.id, settled(it)); } catch { /* new */ }
    return s;
  }
  private save(s: Live) {
    clearTimeout(s.saving); s.saving = undefined;
    try {
      writeJsonAtomic(path.join(this.dir, `${s.rec.id}.json`), s.rec, 0o600);
      writeJsonAtomic(path.join(this.dir, `${s.rec.id}.items.json`), [...s.items.values()], 0o600);
    } catch (e) { console.error(`[chat] could not save ${s.rec.id}:`, (e as Error).message); } // the next change tries again
  }

  // ---- items
  private emit(s: Live, it: ChatItem) {
    if (it.type !== "status" && it.type !== "permission" && s.perms.size && !s.items.has(it.id)) {
      const i = s.held.findIndex((x) => x.id === it.id); if (i >= 0) s.held[i] = it; else s.held.push(it);
      return;
    }
    if (it.type !== "status") s.items.set(it.id, it);
    for (const f of s.subs) f(it);
    s.saving ??= setTimeout(() => this.save(s), 1000).unref();
  }
  private statusItem = (s: Live): ChatItem => ({ type: "status", id: "status", status: s.rec.status, ...(s.rec.status === "error" && s.rec.message ? { message: s.rec.message } : {}) });
  private status(s: Live, st: ChatSession["status"], message?: string) {
    if (s.rec.status === st && s.rec.message === message) return;
    s.rec.status = st; s.rec.message = message; s.rec.updated = now();
    this.emit(s, this.statusItem(s));
  }
  private update(s: Live, u: any) {
    const text = (kind: "assistant" | "thinking", chunk: string | undefined) => {
      if (!chunk) return;
      const mid = str(u.messageId);
      if (s.last?.kind !== kind || s.last.mid !== mid) s.last = { kind, mid, id: `${kind[0]}-${crypto.randomUUID().slice(0, 12)}`, text: "" };
      s.last.text += chunk;
      this.emit(s, { type: kind, id: s.last.id, text: s.last.text });
    };
    switch (u.sessionUpdate) {
      case "agent_message_chunk": return text("assistant", str(u.content?.text) ?? (str(u.content?.uri) && `[${u.content.name ?? u.content.uri}](${u.content.uri})`));
      case "agent_thought_chunk": return text("thinking", str(u.content?.text));
      case "tool_call": case "tool_call_update": {
        const id = str(u.toolCallId); if (!id) return;
        const c = { ...s.calls.get(id), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) };
        s.calls.set(id, c); s.last = undefined;
        const it = toolItem(c), old = c.over ? s.items.get(it.id) : undefined;
        return this.emit(s, old?.type === "tool" ? { ...old, ...it, status: it.status === "running" ? old.status : it.status } : it); // a late word on a call of an ended turn does not start it again
      }
      case "plan": if (Array.isArray(u.entries)) this.emit(s, { type: "todo", id: `todo-${s.turn}`, items: u.entries.map((e: any) => ({ text: String(e?.content ?? ""), done: e?.status === "completed", ...(e?.status === "in_progress" ? { active: true } : {}) })) }); return;
      case "current_mode_update": return this.modeNow(s, str(u.currentModeId));
      case "config_option_update": return this.modeNow(s, readOffer({ configOptions: u.configOptions }).mode);
    }
  }
  /** The CLI says which mode it is in. It may move by itself (leaving plan mode), but not into one the chat never runs. */
  private modeNow(s: Live, mode?: string) {
    if (!mode || mode === s.mode) return;
    s.mode = mode;
    if (!s.ready) return; // still being set up: configure() decides
    const def = s.def!;
    if (mode !== s.rec.mode && !this.agents.modes(def).modes.some((m) => m.id === mode)) {
      s.conn?.kill();
      return this.status(s, "error", `${def.label} switched itself to the mode "${mode}", which the chat does not allow. It was stopped.`);
    }
    s.rec.mode = mode;
  }

  // ---- consent
  private ask(s: Live, p: any): Promise<unknown> {
    const id = str(p?.toolCall?.toolCallId);
    // the request may repeat only the id of a call it already described
    const known = id ? s.calls.get(id) : undefined, call = { ...known, ...p?.toolCall };
    const input = callInput(p?.toolCall) ?? callInput(known);
    const title = str(call.title), name = str(call.name) ?? (KINDS[call.kind] ? NAMES[KINDS[call.kind]] : title?.split("\n")[0]) ?? "tool";
    const rid = crypto.randomUUID().slice(0, 12), options: any[] = Array.isArray(p?.options) ? p.options : [];
    const item: Perm = { type: "permission", id: `perm-${rid}`, requestId: rid, summary: input ? `${name}: ${input}` : title && title !== name ? `${name}: ${title}` : name, ...(input ? {} : { detailsUnavailable: true }) };
    return new Promise((ok) => {
      s.perms.set(rid, { item, options, answer: (optionId) => {
        s.perms.delete(rid);
        this.emit(s, { ...item, resolved: true });
        if (!s.perms.size) { for (const h of s.held.splice(0)) this.emit(s, h); if (s.rec.status === "permission") this.status(s, s.pumping ? "running" : "idle"); }
        ok({ outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" } });
      } });
      this.emit(s, item); this.status(s, "permission");
    });
  }
  async permit(id: string, requestId: string, allow: boolean) {
    const p = this.get(id).perms.get(requestId); if (!p) throw new Error("this question was already answered");
    // one time only: "always" would change the CLI's own settings from a card that does not say so
    const pick = p.options.find((o) => o?.kind === (allow ? "allow_once" : "reject_once"));
    if (allow && !pick) throw new Error("this agent offers no one-time approval for this; answer it in a terminal, or deny it");
    p.answer(pick ? String(pick.optionId) : undefined);
  }

  // ---- the process
  private async ensure(s: Live): Promise<AcpConn> {
    const def = this.agents.defs().find((d) => d.id === s.rec.agent);
    if (!def) throw new AcpError("This agent was removed in Settings > Chat agents. Start a new session with another one.");
    if (!this.agents.enabled(def.id)) throw new AcpError(`${def.label} is switched off in Settings > Chat agents.`);
    const command = this.agents.command(def);
    if (s.conn && !s.conn.closed && !s.conn.closing && s.ready) { if (s.command === command) return s.conn; s.conn.kill(); } // the settings name another program now
    fs.mkdirSync(s.rec.cwd, { recursive: true });
    s.ready = false; s.mode = undefined; s.def = def; s.command = command; s.calls.clear();
    const conn = this.agents.start(def, s.rec.cwd, s.rec.env); s.conn = conn;
    conn.onClose = () => { if (s.conn !== conn) return; s.conn = undefined; s.ready = false; for (const p of [...s.perms.values()]) p.answer(); };
    conn.onUpdate = (u) => { if (s.conn !== conn) return; if (s.ready || /mode_update|config_option/.test(String(u.sessionUpdate))) this.update(s, u); }; // before that: the replay of a loaded session
    conn.onRequest = async (method, params) => {
      if (method === "session/request_permission" && s.ready && s.conn === conn) return this.ask(s, params);
      throw new AcpError("not supported", -32601);
    };
    try {
      const init = await hello(conn);
      const caps = init.agentCapabilities ?? {}; s.images = caps.promptCapabilities?.image === true;
      const base = { cwd: s.rec.cwd, mcpServers: [] };
      let r: any;
      if (s.rec.acpId && s.rec.sent) {
        const how = caps.sessionCapabilities?.resume ? "session/resume" : caps.loadSession ? "session/load" : undefined;
        if (!how) throw new AcpError("this CLI cannot continue a session it has closed. Start a new session.");
        r = await conn.request(how, { ...base, sessionId: s.rec.acpId }, 120_000);
      } else { r = await conn.request("session/new", base, 120_000); s.rec.acpId = String(r.sessionId); }
      s.offer = readOffer(r); s.mode ??= s.offer.mode;
      if (!s.rec.sent) this.agents.learn(def, s.offer, init.agentInfo?.version); // a resumed one is in the mode it was left in, and may not list them again
      await this.configure(s, conn, def);
      while (s.rec.mode && s.rec.mode !== s.mode) await this.applyMode(s, conn, def);
      s.ready = true;
      return conn;
    } catch (e) { conn.kill(); if (s.cancelled) throw e; throw this.agents.failed(def, e); }
  }
  private async option(s: Live, conn: AcpConn, configId: string, value: string) {
    const r = await conn.request("session/set_config_option", { sessionId: s.rec.acpId, configId, value }, 30_000);
    if (Array.isArray(r?.configOptions)) { const o = readOffer(r); s.offer = { ...s.offer!, ...(o.thinking.length ? { thinking: o.thinking, thinkingId: o.thinkingId } : {}) }; if (o.mode) s.mode = o.mode; }
  }
  /** Model, thinking, then the mode, last: a model change can move the mode. The first prompt is sent only when the mode is known to be right. */
  private async configure(s: Live, conn: AcpConn, def: CliDef) {
    const o = s.offer!, { model, thinking } = s.rec;
    if (model && model !== o.model && !(model === "default" && !o.models.some((m) => m.id === "default"))) {
      if (!o.models.some((m) => m.id === model)) throw new AcpError(`it has no model "${model}". Start a new session with another one.`);
      if (o.setModel?.configId) await this.option(s, conn, o.setModel.configId, model);
      else await conn.request("session/set_model", { sessionId: s.rec.acpId, modelId: model }, 30_000);
    }
    const th = s.offer!; // a model may think at other levels than the one before it
    if (thinking && th.thinkingId && th.thinking.some((x) => x.id === thinking)) await this.option(s, conn, th.thinkingId, thinking);
    await this.applyMode(s, conn, def);
  }
  private async applyMode(s: Live, conn: AcpConn, def: CliDef) {
    const o = s.offer!, asked = s.rec.mode, want = asked || this.agents.modes(def).default;
    if (want && !o.modes.length && s.mode !== want) { // it does not say which modes it has, or is in: make sure
      await conn.request("session/set_mode", { sessionId: s.rec.acpId, modeId: want }, 30_000).catch((e) => { throw new AcpError(`it did not switch to the mode "${want}": ${e.message}`); });
      s.mode = want;
    }
    if (want && o.modes.length) {
      if (!o.modes.some((m) => m.id === want)) throw new AcpError(`it has no mode "${want}". Start a new session.`);
      if (s.mode !== want) {
        if (o.setMode) { await conn.request("session/set_mode", { sessionId: s.rec.acpId, modeId: want }, 30_000); s.mode = want; }
        else { s.mode = undefined; await this.option(s, conn, o.modeId!, want); s.mode ??= want; }
      }
      if (s.mode !== want) throw new AcpError(`it did not switch to the mode "${want}"`);
    }
    const cur = o.modes.find((m) => m.id === s.mode) ?? (s.mode ? { id: s.mode, label: s.mode } : undefined);
    if (cur && !modeOk(def, cur)) throw new AcpError(`it starts in the mode "${cur.label}", which the chat does not allow. Change its own default to one that asks.`);
    if (cur && s.rec.mode === asked) s.rec.mode = cur.id; // unless the person picked another one meanwhile
  }

  // ---- turns
  private blocks(s: Live, o: SendOpts) {
    const out: any[] = [{ type: "text", text: o.prompt }], left: string[] = [];
    for (const f of o.images) {
      const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" }[path.extname(f).toLowerCase()];
      if (!s.images || !mime) { left.push(f); continue; }
      try { out.push({ type: "image", mimeType: mime, data: fs.readFileSync(f).toString("base64") }); } catch { left.push(f); }
    }
    if (left.length) out.push({ type: "text", text: `Image files:\n${left.join("\n")}` });
    return out;
  }
  private async pump(s: Live) {
    if (s.pumping) return; s.pumping = true; clearTimeout(s.idle);
    try {
      for (let o = s.queue.shift(); o; o = s.queue.shift()) {
        const batch: Waiting[] = [o];
        s.cancelled = false; s.turn = crypto.randomUUID().slice(0, 12); s.last = undefined;
        this.show(s, o);
        this.status(s, "running");
        let error: string | undefined;
        try {
          const conn = await this.ensure(s);
          if (!s.cancelled) {
            // interjections that came while it was starting go with the message they are about
            while (s.queue[0] && s.queue[0].behavior !== "queue") { const x = s.queue.shift()!; this.show(s, x); batch.push(x); }
            s.rec.sent = true;
            const r = await conn.request("session/prompt", { sessionId: s.rec.acpId, prompt: batch.flatMap((x) => this.blocks(s, x)) }, 0);
            if (r.stopReason === "refusal") error = "The agent refused this message.";
            else if (r.stopReason === "max_tokens" || r.stopReason === "max_turn_requests") error = "The agent reached its limit before it finished. Send another message to go on.";
          }
        } catch (e) { if (!s.cancelled) error = (e as Error).message; }
        // the turn is over: nothing is running or waiting any more
        for (const p of [...s.perms.values()]) p.answer();
        for (const [id, c] of s.calls) s.calls.set(id, { ...c, content: undefined, rawOutput: undefined, over: true });
        for (const it of s.items.values()) if (it.type === "tool" && it.status === "running") this.emit(s, { ...it, status: s.cancelled || error ? "error" : "ok" });
        if (error !== undefined) this.status(s, "error", s.rec.status === "error" && s.rec.message ? s.rec.message : error);
        else if (!s.queue.length) this.status(s, "idle");
        s.rec.updated = now(); this.save(s);
      }
    } finally {
      s.pumping = false;
      this.rest(s);
    }
  }
  /** Stop the process when it was not needed for a while; not under an open question. */
  private rest(s: Live) { clearTimeout(s.idle); s.idle = setTimeout(() => (s.perms.size ? this.rest(s) : s.conn?.kill()), this.idleMs).unref(); }
  private show(s: Live, o: Waiting) { if (!o.shown) this.emit(s, { type: "user", id: `u-${crypto.randomUUID().slice(0, 12)}`, text: o.prompt }); o.shown = true; }
  private run(s: Live) { this.pump(s).catch((e) => console.error(`[chat] ${s.rec.id}:`, e)); }
  private cancel(s: Live) {
    if (!s.pumping) { for (const p of [...s.perms.values()]) p.answer(); return; } // asked after its turn
    if (s.cancelled) return;
    s.cancelled = true;
    const conn = s.conn, turn = s.turn;
    for (const p of [...s.perms.values()]) p.answer();
    if (!conn) return;
    if (!s.ready) { conn.kill(); return; }
    conn.notify("session/cancel", { sessionId: s.rec.acpId });
    setTimeout(() => { if (s.pumping && s.turn === turn && s.conn === conn) conn.kill(); }, 8000).unref(); // it did not listen; the next message resumes the session
  }

  // ---- ChatBackend
  policy(provider: string) {
    if (!provider.startsWith("cli:")) return undefined;
    const p = this.agents.providers().find((x) => x.id === provider); if (!p) return undefined;
    return { agent: p.agent, modes: new Set(p.modes.map((m) => m.id)), mode: p.defaults.mode || undefined };
  }
  async listProviders(): Promise<ChatProvider[]> { return this.agents.providers(); }
  private out = ({ id, title, project, provider, model, thinking, mode, status, created, updated }: Rec): ChatSession => ({ id, title, project, provider, model, thinking, mode, status, created, ...(updated ? { updated } : {}) });
  async listSessions(project?: string) { return [...this.live.values()].map((s) => s.rec).filter((r) => !project || r.project === project).map(this.out); }
  async find(id: string) { const s = this.live.get(id); return s && this.out(s.rec); }
  async create(o: CreateOpts): Promise<ChatSession> {
    const id = `${CLI_SESSION}${crypto.randomUUID()}`, at = now();
    const s = this.add({ id, title: o.title ?? "", project: o.project, provider: o.provider, agent: o.provider.slice("cli:".length), model: o.model, thinking: o.thinking, mode: o.mode, status: "running", created: at, updated: at, cwd: o.cwd, env: o.env });
    s.queue.push({ prompt: o.prompt, images: o.images, behavior: "queue" });
    this.run(s); // a CLI can take half a minute to start: the timeline shows it working
    return this.out(s.rec);
  }
  /** ACP runs one prompt at a time: "queue" waits for the turn, "steer" and "interrupt" end it and go next (the CLI keeps the context). */
  async send(id: string, o: SendOpts) {
    const s = this.get(id), w: Waiting = { ...o };
    if (o.behavior === "queue") s.queue.push(w);
    else {
      const i = s.queue.findIndex((x) => x.behavior === "queue"); s.queue.splice(i < 0 ? s.queue.length : i, 0, w); // after the interjections before it
      if (s.pumping && !s.ready && !s.cancelled) this.show(s, w); // still starting: pump() sends both together
      else this.cancel(s);
    }
    this.run(s);
  }
  async stop(id: string) { const s = this.get(id); s.queue = []; this.cancel(s); }
  async setMode(id: string, mode: string) {
    const s = this.get(id), old = s.rec.mode; s.rec.mode = mode;
    if (s.conn && s.ready) try { await this.applyMode(s, s.conn, s.def!); } catch (e) { s.rec.mode = old; throw e; }
    this.save(s);
  }
  async *stream(id: string, signal: AbortSignal): AsyncIterable<ChatItem> {
    const s = this.get(id); let wake: (() => void) | undefined;
    const queue: ChatItem[] = [...s.items.values(), this.statusItem(s)];
    const sub = (c: ChatItem) => { queue.push(c); wake?.(); };
    s.subs.add(sub); const stop = () => wake?.(); signal.addEventListener("abort", stop, { once: true });
    try {
      while (!signal.aborted) {
        while (queue.length && !signal.aborted) yield queue.shift()!;
        if (!queue.length && !signal.aborted) await new Promise<void>((r) => { wake = r; });
      }
    } finally { s.subs.delete(sub); signal.removeEventListener("abort", stop); }
  }
  close() { for (const s of this.live.values()) { clearTimeout(s.idle); if (s.saving) this.save(s); s.conn?.kill(); } }
}
