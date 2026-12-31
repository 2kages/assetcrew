import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, HOME } from "../util.ts";

const WIN = process.platform === "win32";

/** Where the studio installs adapters (npm --prefix). */
export const adapterDir = (data = DATA_DIR) => path.join(data, "agents");

/** PATH plus the folders CLI installers use: a studio started from a desktop launcher does not get the shell's PATH. */
function searchDirs(data?: string): string[] {
  const own = data === undefined ? [] : [path.join(adapterDir(data), "node_modules", ".bin")];
  const extra = WIN ? [path.join(process.env.APPDATA ?? path.join(HOME, "AppData/Roaming"), "npm")]
    : [".local/bin", ".bun/bin", ".opencode/bin", ".grok/bin", ".cargo/bin", "Library/pnpm"].map((d) => path.join(HOME, d)).concat("/opt/homebrew/bin", "/usr/local/bin");
  return [...new Set([...own, ...(process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter((d) => path.isAbsolute(d)), ...extra])];
}

const isProgram = (f: string) => { try { if (!fs.statSync(f).isFile()) return false; if (!WIN) fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } };
/** Full path of a program: an absolute path, or a bare name looked up in searchDirs (with `data`, also among the adapters installed there). A relative path is never a program: it would depend on the folder. */
export function findProgram(name: string, data?: string): string | undefined {
  const exts = WIN && !/\.(exe|cmd|bat)$/i.test(name) ? [".exe", ".cmd", ".bat"] : [""];
  if (path.isAbsolute(name)) return exts.map((e) => name + e).find(isProgram);
  if (!name || /[\\/]/.test(name)) return undefined;
  for (const d of searchDirs(data)) for (const e of exts) { const f = path.join(d, name + e); if (isProgram(f)) return f; }
  return undefined;
}

/** A command line as typed ("my-agent --flag 'a b'") → argv. No shell is involved: $VAR, ~, | and ; mean nothing. */
export function splitCommand(line: string): string[] {
  const out: string[] = []; let cur: string | undefined; let q = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === q) q = ""; else if (ch === "\\" && q === '"' && /["\\]/.test(line[i + 1] ?? "")) cur += line[++i]; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; cur ??= ""; }
    else if (/\s/.test(ch)) { if (cur !== undefined) out.push(cur); cur = undefined; }
    else if (ch === "\\" && !WIN && i + 1 < line.length) cur = (cur ?? "") + line[++i];
    else cur = (cur ?? "") + ch;
  }
  if (q) throw new Error("a quote is not closed");
  if (cur !== undefined) out.push(cur);
  return out;
}
export const joinCommand = (argv: string[]) => argv.map((a) => (/^[\w@%+=:,./\\-]+$/.test(a) && (WIN || !a.includes("\\")) ? a : `"${a.replace(WIN ? /"/g : /["\\]/g, "\\$&")}"`)).join(" ");

/** Env of an agent process: what the agent that started this server left behind is removed, so the CLI does not think it runs inside another one. */
export function agentEnv(extra: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env, data = DATA_DIR): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^PASEO_(AGENT|WORKSPACE|PARENT|PROJECT)/.test(k) || /^CLAUDECODE$|^CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD|EXECPATH|MESSAGING|PARENT|REMOTE)/.test(k) || (WIN && /^path$/i.test(k))) continue;
    env[k] = v;
  }
  return { ...env, PATH: searchDirs(data).join(path.delimiter), ...extra };
}

/** Start a program. Node runs a Windows .cmd only through cmd.exe, where some characters are commands: those are refused. */
export function launch(file: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcess {
  const opts = { ...o, stdio: ["pipe", "pipe", "pipe"] as ["pipe", "pipe", "pipe"], windowsHide: true };
  if (!WIN || !/\.(cmd|bat)$/i.test(file)) return spawn(file, args, { ...opts, detached: !WIN }); // own process group: killTree reaches what an adapter starts
  if ([file, ...args].some((a) => /["%!^&|<>\r\n]/.test(a))) throw new Error("the command has characters cmd.exe treats as commands");
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${[file, ...args].map((a) => `"${a}"`).join(" ")}"`], { ...opts, windowsVerbatimArguments: true });
}

const alive = new Set<ChildProcess>();
export function killTree(p: ChildProcess, signal: NodeJS.Signals = "SIGTERM") {
  if (!p.pid) return;
  if (WIN) { spawn("taskkill", ["/pid", String(p.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true }).on("error", () => p.kill()); return; }
  try { process.kill(-p.pid, signal); } catch { /* gone */ }
}
const groupLives = (p: ChildProcess) => { if (WIN || !p.pid) return false; try { process.kill(-p.pid, 0); return true; } catch { return false; } };
/** End a program with all it started: asked first, then forced. What it started can outlive it, so the group counts, not the program. */
function end(p: ChildProcess) {
  killTree(p);
  setTimeout(() => { if (groupLives(p)) killTree(p, "SIGKILL"); alive.delete(p); }, 3000).unref();
}
/** Agents run in their own process groups, so they would outlive the studio. No timers run any more here: wait a moment, then force. */
process.on("exit", () => {
  for (const p of alive) killTree(p);
  const until = Date.now() + 800, nap = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() < until && [...alive].some(groupLives)) Atomics.wait(nap, 0, 0, 40);
  for (const p of alive) if (groupLives(p)) killTree(p, "SIGKILL");
});

/** Account names have no place in an error: it is saved, shown, and copied into bug reports. */
const noEmails = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "…");
export class AcpError extends Error { constructor(message: string, public code?: number) { super(noEmails(message)); } }

/** One running agent: JSON-RPC 2.0, one message per line. */
export class AcpConn {
  private p: ChildProcess;
  private n = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private err = "";
  closed = false;
  /** Told to stop, maybe not gone yet: take a new one. */
  closing = false;
  onUpdate: (u: any) => void = () => {};
  /** Answer a request of the agent; a throw becomes an error answer. */
  onRequest: (method: string, params: any) => Promise<unknown> = async () => { throw new AcpError("not supported", -32601); };
  onClose: () => void = () => {};

  constructor(file: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv }) {
    this.p = launch(file, args, o);
    alive.add(this.p);
    this.p.on("error", (e) => this.close(e.message));
    // "close", not "exit": what it printed last says why it stopped
    const over = (code: number | null, sig: string | null) => this.close(`it stopped (${sig ?? `exit ${code}`})`);
    this.p.on("close", over);
    // … but a program it started can keep the pipes open long after it is gone
    this.p.on("exit", (code, sig) => { setTimeout(() => { over(code, sig); }, 500).unref(); });
    this.p.stdin!.on("error", () => { /* it went away: "close" says so */ });
    this.p.stderr!.setEncoding("utf8").on("data", (d: string) => { this.err = (this.err + d).slice(-2000); });
    let buf = "";
    this.p.stdout!.setEncoding("utf8").on("data", (d: string) => {
      buf += d; let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        let m: any; try { m = JSON.parse(line); } catch { continue; } // a banner
        if (m && typeof m === "object") this.receive(m);
      }
    });
  }

  private close(why: string) {
    if (this.closed) return;
    this.closed = true; end(this.p);
    const tail = this.err.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim().split("\n").slice(-4).join("\n").slice(-400);
    const e = new AcpError([why, tail].filter(Boolean).join("\n"));
    for (const w of this.waiting.values()) w.no(e);
    this.waiting.clear(); this.onClose();
  }
  private write(m: object) { if (!this.closed) this.p.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`); }
  private receive(m: any) {
    if (typeof m.method === "string") {
      if (m.id === undefined || m.id === null) { if (m.method !== "session/update") return;
        try { this.onUpdate(m.params?.update ?? {}); } catch (e) { console.error("[chat] update dropped:", e); } // nothing an agent sends may stop the studio
        return;
      }
      void this.onRequest(m.method, m.params ?? {}).then((result) => this.write({ id: m.id, result: result ?? {} }),
        (e) => this.write({ id: m.id, error: { code: e?.code ?? -32603, message: String(e?.message ?? e) } }));
      return;
    }
    const w = this.waiting.get(m.id); if (!w) return;
    this.waiting.delete(m.id);
    if (m.error) w.no(new AcpError([m.error.message, typeof m.error.data === "string" ? m.error.data : m.error.data?.details ?? m.error.data?.message].filter((x) => typeof x === "string" && x).join(": ").slice(0, 600) || "error", m.error.code));
    else w.ok(m.result ?? {});
  }
  /** `ms` 0 = no limit (a turn takes as long as it takes). */
  request<T = any>(method: string, params: object, ms = 60_000): Promise<T> {
    if (this.closed) return Promise.reject(new AcpError("it is not running"));
    const id = this.n++;
    return new Promise<T>((ok, no) => {
      const timer = ms ? setTimeout(() => { this.waiting.delete(id); no(new AcpError(`no answer to ${method} after ${Math.round(ms / 1000)} s`)); }, ms) : undefined;
      this.waiting.set(id, { ok: (v) => { clearTimeout(timer); ok(v); }, no: (e) => { clearTimeout(timer); no(e); } });
      this.write({ id, method, params });
    });
  }
  notify(method: string, params: object) { this.write({ method, params }); }
  kill() {
    if (this.closed) return;
    this.closing = true;
    end(this.p);
  }
}

export interface Opt { id: string; label: string }
/** What a session offers, from both ways ACP has to say it: `configOptions`, and the older `models` / `modes`. */
export interface Offer {
  models: Opt[]; model?: string; setModel?: { configId?: string };
  thinking: Opt[]; thinkingNow?: string; thinkingId?: string;
  modes: Opt[]; mode?: string; modeId?: string; setMode: boolean;
}
export function readOffer(r: any): Offer {
  const opts: any[] = Array.isArray(r?.configOptions) ? r.configOptions : [];
  const of = (cat: string) => opts.find((o) => o?.type === "select" && (o.category === cat || (!o.category && o.id === cat)));
  const list = (o: any): Opt[] => (Array.isArray(o?.options) ? o.options : []).flatMap((x: any) => (Array.isArray(x?.options) ? x.options : [x]))
    .filter((x: any) => typeof x?.value === "string").map((x: any) => ({ id: x.value, label: String(x.name ?? x.value) }));
  const m = of("model"), th = of("thought_level"), md = of("mode");
  const old = (Array.isArray(r?.models?.availableModels) ? r.models.availableModels : []).map((x: any) => ({ id: String(x.modelId), label: String(x.name ?? x.modelId) }));
  const oldModes = (Array.isArray(r?.modes?.availableModes) ? r.modes.availableModes : []).map((x: any) => ({ id: String(x.id), label: String(x.name ?? x.id) }));
  return {
    models: m ? list(m) : old, model: m ? m.currentValue : r?.models?.currentModelId, setModel: m ? { configId: m.id } : old.length ? {} : undefined,
    thinking: list(th), thinkingNow: th?.currentValue, thinkingId: th?.id,
    modes: oldModes.length ? oldModes : list(md), mode: r?.modes?.currentModeId ?? md?.currentValue, modeId: md?.id, setMode: oldModes.length > 0,
  };
}
