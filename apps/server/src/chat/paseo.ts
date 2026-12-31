import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import { promisify } from "node:util";
import type { ChatItem, ChatProvider, ChatSession } from "../../../../packages/schema/src/index.ts";
import { AGENTS, agentOf } from "./agents.ts";
import { ChatUnavailable, type ChatBackend, type CreateOpts, type SendOpts } from "./backend.ts";

const execP = promisify(execFile);

/** Env for `paseo` calls: agent-scope variables removed so defaults never follow the agent that started this server. */
export function paseoEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^PASEO_(AGENT|WORKSPACE|PARENT|PROJECT)/.test(k)) continue;
    env[k] = v;
  }
  return env;
}


/** The JSON document in CLI output that may have banner / Electron noise lines before and after it. */
export function parseJson<T = any>(out: string): T {
  const lines = out.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*[[{]/.test(lines[i])) continue;
    for (let j = lines.length; j > i; j--) {
      try { return JSON.parse(lines.slice(i, j).join("\n")); } catch { /* try shorter */ }
    }
  }
  throw new Error(`no JSON in paseo output: ${out.slice(0, 200)}`);
}

function toolSummary(it: any): string {
  const d = it.detail;
  if (d && typeof d === "object") {
    if (typeof d.command === "string") return d.command.slice(0, 300);
    if (typeof d.filePath === "string") return d.filePath;
    if (typeof d.path === "string") return d.path;
    if (typeof d.text === "string") return d.text.slice(0, 200);
    if (typeof d.query === "string") return d.query;
    if (typeof d.url === "string") return d.url;
  }
  return it.name ?? "tool";
}

const DETAIL_MAX = 4000;
const capAt = (max: number) => (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === "") return undefined;
  const s = typeof v === "string" ? v : JSON.stringify(v, null, 2);
  return s.length > max ? `${s.slice(0, max)}\n…` : s;
};
const TOOL_KINDS = new Set(["shell", "read", "edit", "write", "search", "fetch", "sub_agent", "plan"]);
const prefixLines = (p: string, s: unknown) => (typeof s === "string" && s ? s.split("\n").map((l) => p + l).join("\n") : "");

/** Paseo tool detail → kind, file path and the input / output shown when the row is expanded. */
function toolDetail(it: any, max = DETAIL_MAX): { kind: string; path?: string; input?: string; output?: string } {
  const cap = capAt(max);
  const d = it.detail && typeof it.detail === "object" ? it.detail : {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const path = str(d.filePath) ?? str(d.path);
  let input: unknown, output: unknown;
  switch (d.type) {
    case "shell": input = d.command; output = [d.output, typeof d.exitCode === "number" && d.exitCode !== 0 ? `exit ${d.exitCode}` : ""].filter(Boolean).join("\n"); break;
    case "read": case "write": input = path; output = d.content; break;
    case "edit": input = path; output = d.unifiedDiff ?? [prefixLines("- ", d.oldString), prefixLines("+ ", d.newString)].filter(Boolean).join("\n"); break;
    case "search": input = d.query; output = d.content ?? (Array.isArray(d.filePaths) ? d.filePaths.join("\n") : undefined) ?? (Array.isArray(d.webResults) ? d.webResults.map((r: any) => `${r?.title} — ${r?.url}`).join("\n") : undefined); break;
    case "fetch": input = d.url; output = d.result; break;
    case "sub_agent": input = d.description; output = d.log; break;
    case "plan": case "plain_text": output = d.text; break;
    case "unknown": input = d.input; output = d.output; break;
  }
  if (it.error) output = [cap(output), typeof it.error === "string" ? it.error : JSON.stringify(it.error)].filter(Boolean).join("\n");
  const r: { kind: string; path?: string; input?: string; output?: string } = { kind: TOOL_KINDS.has(d.type) ? d.type : "other" };
  const i = cap(input), o = cap(output);
  if (path) r.path = path;
  if (i) r.input = i;
  if (o) r.output = o;
  return r;
}

/** One `paseo logs --json` item → ChatItem (or undefined for item types the chat does not show). */
export function toChatItem(it: any): ChatItem | undefined {
  switch (it?.type) {
    case "user_message": return { type: "user", id: String(it.messageId ?? it.clientMessageId ?? sha(it.text)), text: String(it.text ?? "") };
    case "assistant_message": return { type: "assistant", id: String(it.messageId ?? sha(it.text)), text: String(it.text ?? "") };
    case "reasoning": return { type: "thinking", id: `think-${sha(it.text)}`, text: String(it.text ?? "") };
    case "tool_call": {
      const st = String(it.status ?? "");
      return { type: "tool", id: String(it.callId ?? sha(JSON.stringify(it))), name: String(it.name ?? "tool"), summary: toolSummary(it),
        status: st === "running" ? "running" : it.error || st === "failed" || st === "error" || st === "canceled" ? "error" : "ok", ...toolDetail(it) };
    }
    case "todo": {
      if (!Array.isArray(it.items)) return undefined;
      return { type: "todo", id: String(it.id ?? "todo"), items: it.items.map((x: any) => ({
        text: String(x?.text ?? ""), done: !!x?.completed || x?.status === "completed", ...(x?.status === "in_progress" ? { active: true } : {}) })) };
    }
    default: return undefined;
  }
}
/** Tool calls in flight, by call id, with their FULL input (never capped): the only source a consent card may quote. */
export class RunningCalls {
  private calls = new Map<string, { name: string; input?: string }>();
  /** Feed every raw log item: a new user message starts a new turn, so earlier calls can no longer be pending. */
  track(raw: any) {
    if (raw?.type === "user_message") { this.calls.clear(); return; }
    if (raw?.type !== "tool_call" || raw.callId === undefined) return;
    const id = String(raw.callId);
    if (raw.status === "running") this.calls.set(id, { name: String(raw.name ?? "tool"), input: toolDetail(raw, Infinity).input });
    else this.calls.delete(id);
  }
  /** The turn ended (idle / error): nothing is in flight any more. */
  clear() { this.calls.clear(); }
  get(id: string) { return this.calls.get(id); }
}

/**
 * A pending permission as a consent card. The card quotes an input only when Paseo identifies it: the payload carries it
 * (`input` / `command` / `filePath` …) or names the call (`callId` …) of a running tool. Otherwise it gives the tool
 * name with `detailsUnavailable` set: never a guess from another call. Text is never shortened.
 */
export function permissionItem(p: any, calls: RunningCalls): Extract<ChatItem, { type: "permission" }> {
  const rid = String(p?.id ?? p?.requestId ?? p?.Id ?? p?.RequestId ?? sha(JSON.stringify(p)));
  const name = String(p?.tool ?? p?.toolName ?? p?.name ?? p?.title ?? "tool");
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const own = str(p?.input) ?? str(p?.command) ?? str(p?.filePath) ?? str(p?.path) ?? str(p?.url)
    ?? (p?.input !== undefined && p?.input !== null && typeof p.input === "object" ? JSON.stringify(p.input, null, 2) : undefined);
  const callId = p?.callId ?? p?.toolCallId ?? p?.toolUseId ?? p?.tool_call_id;
  const detail = own ?? (callId !== undefined ? calls.get(String(callId))?.input : undefined);
  return { type: "permission", id: `perm-${rid}`, requestId: rid, summary: detail ? `${name}: ${detail}` : name, ...(detail ? {} : { detailsUnavailable: true }) };
}
const sha = (s: unknown) => crypto.createHash("sha1").update(String(s ?? "")).digest("hex").slice(0, 12);

const MISSING = "Chat needs Paseo, which is not installed on the computer running the studio. Get it at https://paseo.sh, then check again.";
/** What a failed `paseo` call means. Only the spawn error says "not installed": a stopped daemon can also print ENOENT (its socket is gone). */
export function cliError(cmd: string, e: any): Error {
  if (e?.code === "ENOENT") return new ChatUnavailable("missing", MISSING);
  let err: any; try { err = parseJson(String(e?.stderr || e?.stdout || "")).error; } catch { /* plain text */ }
  if (err?.code === "DAEMON_UNREACHABLE") return new ChatUnavailable("down", `Paseo is installed but not answering: ${String(err.message).slice(0, 300)}`);
  return new Error(`paseo ${cmd} failed: ${String(err?.message || e?.stderr || e?.message).slice(0, 400)}`);
}

export class PaseoBackend implements ChatBackend {
  private providersCache?: { at: number; value: ChatProvider[] };
  private created = new Map<string, string>();
  constructor(private bin = process.env.ASSETCREW_PASEO_BIN || "paseo") {}

  private async cli(args: string[], timeout = 30000): Promise<string> {
    try {
      const r = await execP(this.bin, args, { env: paseoEnv(), timeout, maxBuffer: 64 * 1024 * 1024 });
      return String(r.stdout);
    } catch (e) { throw cliError(args[0], e); }
  }

  async listProviders(): Promise<ChatProvider[]> {
    if (this.providersCache && Date.now() - this.providersCache.at < 5 * 60_000) return this.providersCache.value;
    const rows = parseJson<any[]>(await this.cli(["provider", "ls", "--json"])).filter((r) => agentOf(String(r.provider)));
    const out = await Promise.all(rows.map(async (r): Promise<ChatProvider> => {
      const agent = agentOf(String(r.provider))!; const def = AGENTS[agent];
      const available = r.status === "available" && r.enabled !== "Disabled";
      // only modes the studio allows (no Bypass / Full Access), with the ids Paseo accepts
      const modes = String(r.modes ?? "").split(",").map((s: string) => s.trim()).filter((l) => def.modes[l]).map((label) => ({ id: def.modes[label], label }));
      let models: ChatProvider["models"] = [];
      if (available) {
        try {
          const ms = parseJson<any[]>(await this.cli(["provider", "models", r.provider, "--json"]));
          models = ms.map((m) => ({ id: String(m.id), label: String(m.model ?? m.id), thinking: (m.thinkingOptionIds ?? []).map((t: string) => ({ id: t, label: t })) }));
        } catch { /* provider listed but models unavailable */ }
      }
      return { id: r.provider, label: r.label ?? r.provider, agent, available, modes, models, defaults: def.defaults };
    }));
    out.sort((a, b) => AGENTS[a.agent].order - AGENTS[b.agent].order || (a.id === a.agent ? -1 : b.id === b.agent ? 1 : a.id.localeCompare(b.id)));
    // nothing usable yet (Paseo just installed, no agent signed in): ask again next time instead of caching it
    if (out.some((p) => p.available)) this.providersCache = { at: Date.now(), value: out };
    return out;
  }

  private async createdAt(id: string): Promise<string> {
    const hit = this.created.get(id); if (hit) return hit;
    try {
      const d = parseJson<any>(await this.cli(["inspect", id, "--json"]));
      const v = String(d.CreatedAt ?? ""); if (v) this.created.set(id, v);
      return v;
    } catch { return ""; }
  }

  private toSession(a: any, created: string): ChatSession {
    const [provider, ...rest] = String(a.provider ?? "").split("/");
    const status = String(a.status ?? "idle");
    return { id: a.id, title: a.name ?? a.id, project: a.labels?.studio ?? "", provider, model: rest.join("/"), thinking: a.thinking ?? undefined,
      mode: a.labels?.["studio.mode"] || undefined, status: status === "running" ? "running" : status === "error" ? "error" : status === "permission" ? "permission" : "idle", created,
      ...(typeof a.updatedAt === "string" && a.updatedAt ? { updated: a.updatedAt } : {}) };
  }

  async listSessions(project?: string): Promise<ChatSession[]> {
    const rows = parseJson<any[]>(await this.cli(["ls", "--json"])).filter((a) => a.labels?.studio && (!project || a.labels.studio === project));
    // `ls` carries createdAt; `inspect` (one CLI call per session) only for older CLIs that do not
    return Promise.all(rows.map(async (a) => this.toSession(a, typeof a.createdAt === "string" && a.createdAt ? a.createdAt : await this.createdAt(a.id))));
  }

  /** One Paseo workspace per sandbox dir: `run --cwd` alone would create a new workspace on every session. */
  private async sandboxWorkspace(cwd: string, project: string): Promise<string | undefined> {
    const find = async () => parseJson<any[]>(await this.cli(["workspace", "ls", "--json"])).find((w) => w.cwd === cwd)?.workspaceId as string | undefined;
    try {
      const hit = await find(); if (hit) return hit;
      await this.cli(["workspace", "create", "--path", cwd, "--isolation", "local", "--title", `AssetCrew · ${project}`, "--json"]);
      return await find();
    } catch { return undefined; } // fall back to `run --cwd` (Paseo makes its own workspace)
  }

  async create(o: CreateOpts): Promise<ChatSession> {
    const args = ["run", "--no-wait", "--json", "--provider", o.provider, "--model", o.model];
    if (o.thinking) args.push("--thinking", o.thinking);
    if (o.mode) args.push("--mode", o.mode);
    args.push("--cwd", o.cwd, "--label", `studio=${o.project}`);
    if (o.mode) args.push("--label", `studio.mode=${o.mode}`);
    for (const [k, v] of Object.entries(o.labels ?? {})) args.push("--label", `${k}=${v}`);
    for (const [k, v] of Object.entries(o.env ?? {})) args.push("--env", `${k}=${v}`); // not secrets: see CreateOpts.env
    if (o.title) args.push("--title", o.title);
    // `--workspace <id>` makes the agent's cwd the workspace root, so the workspace must be rooted at the sandbox.
    // ASSETCREW_PASEO_WORKSPACE (a workspace rooted elsewhere, e.g. the repo) is honoured only with ASSETCREW_PASEO_WORKSPACE_MODE=workspace.
    const ws = process.env.ASSETCREW_PASEO_WORKSPACE && process.env.ASSETCREW_PASEO_WORKSPACE_MODE === "workspace"
      ? process.env.ASSETCREW_PASEO_WORKSPACE : await this.sandboxWorkspace(o.cwd, o.project);
    if (ws) args.push("--workspace", ws);
    for (const img of o.images) args.push("--image", img);
    args.push("--", o.prompt);
    const r = parseJson<any>(await this.cli(args, 60000));
    const id = String(r.agentId);
    const created = await this.createdAt(id);
    return { id, title: o.title ?? id, project: o.project, provider: o.provider, model: o.model, thinking: o.thinking, mode: o.mode, status: "running", created };
  }

  async send(id: string, o: SendOpts): Promise<void> {
    const args = ["send", id, "--behavior", o.behavior, "--no-wait", "--prompt", o.prompt];
    for (const img of o.images) args.push("--image", img);
    await this.cli(args, 60000);
  }

  /** Takes effect mid-turn (claude: started in default, switched to auto, the next Bash ran unasked; codex / antigravity-cli checked idle only). `ls` does not report the mode, so keep the label in step. */
  async setMode(id: string, mode: string) {
    await this.cli(["agent", "mode", id, mode]);
    await this.cli(["agent", "update", id, "--label", `studio.mode=${mode}`]).catch(() => { /* label is display only */ });
  }

  async stop(id: string) { await this.cli(["stop", id]); }

  async permit(id: string, requestId: string, allow: boolean) {
    await this.cli(["permit", allow ? "allow" : "deny", id, requestId]);
  }

  async *stream(id: string, signal: AbortSignal): AsyncIterable<ChatItem> {
    const sent = new Map<string, string>();
    const fresh = (item: ChatItem | undefined): ChatItem | undefined => {
      if (!item) return undefined;
      const key = JSON.stringify(item);
      if (sent.get(item.id) === key) return undefined;
      sent.set(item.id, key); return item;
    };
    const calls = new RunningCalls(); // tools in flight (consent cards quote them only by call id)
    // 1) full history
    try {
      const h = parseJson<{ items: any[] }>(await this.cli(["logs", id, "--json"]));
      for (const it of h.items ?? []) { calls.track(it); const c = fresh(toChatItem(it)); if (c) yield c; }
    } catch (e: any) { yield { type: "status", id: "status", status: "error" }; throw e; }

    // 2) live: follow process + status poll, merged through one queue
    const queue: ChatItem[] = []; let wake: (() => void) | undefined;
    const push = (c: ChatItem | undefined) => { const f = fresh(c); if (f) { queue.push(f); wake?.(); } };
    const child = spawn(this.bin, ["logs", "-f", "--json", id], { env: paseoEnv(), stdio: ["ignore", "pipe", "pipe"] });
    // `logs -f` prints the last entries (replay, complete items), a "--- Following" marker, then live items. Live assistant_message /
    // reasoning items are DELTAS (one chunk each, same messageId): accumulate them. Replayed items are complete and replace.
    const text = new Map<string, string>(); let live = false; let lastLive = ""; let thinkN = 0; let think = "";
    for (const [, v] of sent) { const it = JSON.parse(v) as ChatItem; if (it.type === "assistant") text.set(it.id, it.text); }
    const onItem = (raw: any) => {
      if (!live || (raw?.type !== "assistant_message" && raw?.type !== "reasoning")) {
        lastLive = live ? String(raw?.type) : "";
        const c = toChatItem(raw);
        if (c?.type === "assistant") text.set(c.id, c.text);
        calls.track(raw);
        return push(c);
      }
      const chunk = String(raw.text ?? "");
      if (raw.type === "assistant_message") {
        // Protocol state, not content: after the "Following logs" marker every assistant item is a delta and is appended.
        const mid = String(raw.messageId ?? "live"); const full = (text.get(mid) ?? "") + chunk; text.set(mid, full);
        push({ type: "assistant", id: mid, text: full });
      } else {
        if (lastLive !== "reasoning") { thinkN++; think = ""; }
        think += chunk; push({ type: "thinking", id: `think-live-${thinkN}`, text: think });
      }
      lastLive = String(raw.type);
    };
    let buf = "";
    child.stderr.on("data", (d: Buffer) => { if (d.toString("utf8").includes("Following logs")) live = true; }); // marker is printed on stderr
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("{")) continue; // headers, banners, Electron noise
        try { onItem(JSON.parse(line)); } catch { /* partial / non-JSON line */ }
      }
    });
    const pendingPerms = new Map<string, ChatItem>();
    let lastStatus = "";
    const poll = async () => {
      try {
        const d = parseJson<any>(await this.cli(["inspect", id, "--json"], 15000));
        const perms: any[] = d.PendingPermissions ?? [];
        const st = perms.length ? "permission" : d.Status === "running" ? "running" : d.Status === "error" ? "error" : "idle";
        if (st !== lastStatus) { lastStatus = st; push({ type: "status", id: "status", status: st as ChatSession["status"] }); }
        if (st === "idle" || st === "error") calls.clear(); // turn over: no call can still be waiting
        const now = new Set<string>();
        for (const p of perms) {
          const item = permissionItem(p, calls); const rid = item.requestId; now.add(rid);
          pendingPerms.set(rid, item); push(item);
        }
        // a request that was pending and no longer is has been answered: re-emit the same item (same id) with resolved:true
        for (const [rid, item] of pendingPerms) if (!now.has(rid)) { pendingPerms.delete(rid); push({ ...(item as Extract<ChatItem, { type: "permission" }>), resolved: true }); }
      } catch { /* transient CLI failure: next tick */ }
    };
    const timer = setInterval(poll, 1500); void poll();
    const done = new Promise<void>((r) => signal.addEventListener("abort", () => r(), { once: true }));
    child.on("exit", () => wake?.());
    child.on("error", () => wake?.()); // the program went away: without a listener this would stop the server
    try {
      while (!signal.aborted) {
        while (queue.length) yield queue.shift()!;
        await Promise.race([new Promise<void>((r) => { wake = r; }), done, new Promise((r) => setTimeout(r, 15000))]);
      }
    } finally { clearInterval(timer); child.kill("SIGTERM"); }
  }
}
