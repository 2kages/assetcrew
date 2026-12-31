import fs from "node:fs";
import path from "node:path";
import type { ChatCliInfo, ChatProvider } from "../../../../packages/schema/src/index.ts";
import { DATA_DIR, now, writeJsonAtomic } from "../util.ts";
import { AcpConn, AcpError, adapterDir, agentEnv, findProgram, joinCommand, launch, killTree, readOffer, splitCommand, type Offer, type Opt } from "./acp.ts";
import { CLIS, offeredModes, type CliDef } from "./catalog.ts";

export class AgentSettingError extends Error { constructor(message: string, public status: 400 | 404 | 409 = 400) { super(message); } }

interface Saved { paseo?: boolean; clis?: Record<string, { enabled?: boolean; command?: string[]; /** where the CLI behind an adapter is, when the person said so */ cli?: string }>; custom?: { id: string; label: string; command: string[] }[] }
/** What a CLI said the last time it was started. Counts only for the same command. */
interface Told { command: string; at: string; state: "ready" | "signin" | "error"; message?: string; version?: string; models: Opt[]; model?: string; thinking: Opt[]; modes: Opt[]; mode?: string }

const CUSTOM: Omit<CliDef, "id" | "label" | "bin" | "args"> = { asks: "own", tested: false, url: "" };
const ANY_MODEL = [{ id: "default", label: "Default" }];
const SIGN_IN = /auth|sign(ed)?[ -]?in|log(ged)?[ -]?in|api key|credential/i;

const CLIENT = { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "assetcrew", title: "AssetCrew", version: "0.1.0" } };

/** The handshake. A program that does not speak ACP mostly prints its help and waits. */
export const hello = (c: AcpConn) => c.request("initialize", CLIENT, 30_000).catch((e) => {
  if (e instanceof AcpError && e.code === undefined) throw new AcpError(`${e.message}\nIt does not seem to speak the Agent Client Protocol. An older version may not: update it, or check the command in Settings > Chat agents.`);
  throw e;
});

/** The agent CLIs: which there are, which are switched on, how each is started and what it offers. */
export class CliAgents {
  private file: string; private toldFile: string;
  private busy = new Map<string, "check" | "install">();
  private found = new Map<string, { at: number; path?: string }>();
  private told: Record<string, Told>;
  private installing: Promise<void> = Promise.resolve();
  /** An agent was removed or switched off: what runs with it stops. */
  onOff: (id: string) => void = () => {};
  constructor(readonly dataDir = DATA_DIR, private catalog = CLIS, private npm = process.env.ASSETCREW_NPM_BIN || "npm") {
    this.file = path.join(dataDir, "chat-agents.json"); this.toldFile = path.join(dataDir, "chat", "cli", "told.json");
    try { this.told = JSON.parse(fs.readFileSync(this.toldFile, "utf8")); } catch { this.told = {}; }
  }

  // ---- settings
  private read(): Saved { try { const j = JSON.parse(fs.readFileSync(this.file, "utf8")); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
  private write(s: Saved) { writeJsonAtomic(this.file, s, 0o600); }
  get paseo() { return this.read().paseo !== false; }
  setPaseo(on: boolean) { this.write({ ...this.read(), paseo: on }); }
  defs(): CliDef[] { return [...this.catalog, ...(this.read().custom ?? []).map((c) => ({ ...CUSTOM, id: c.id, label: c.label, bin: [], args: [] }))]; }
  def(id: string): CliDef { const d = this.defs().find((x) => x.id === id); if (!d) throw new AgentSettingError(`agent ${id}`, 404); return d; }
  enabled(id: string) { return this.read().clis?.[id]?.enabled !== false; }

  private parse(line: string): string[] {
    let argv: string[]; try { argv = splitCommand(line); } catch (e) { throw new AgentSettingError((e as Error).message); }
    if (!argv.length) throw new AgentSettingError("command required");
    if (line.length > 2000 || /[\0\r\n]/.test(line)) throw new AgentSettingError("the command is not one short line");
    if (!path.isAbsolute(argv[0]) && /[\\/~]/.test(argv[0])) throw new AgentSettingError("give the program's name, or its full path");
    return argv;
  }
  set(id: string, c: { enabled?: boolean; command?: string }) {
    const d = this.def(id), s = this.read(), custom = s.custom?.find((x) => x.id === id);
    const cur = { ...s.clis?.[id] };
    if (c.enabled !== undefined) cur.enabled = c.enabled;
    if (c.command !== undefined) {
      const argv = c.command.trim() ? this.parse(c.command) : undefined;
      const cli = d.adapter && argv?.length === 1 && path.isAbsolute(argv[0]) && path.basename(argv[0]).replace(/\.\w+$/, "") === d.adapter.cli ? argv[0] : undefined;
      if (d.adapter && (cli || !argv)) { delete cur.command; if (cli) cur.cli = cli; else delete cur.cli; }
      else if (custom) { if (!argv) throw new AgentSettingError("command required"); custom.command = argv; }
      else if (!argv || (argv.length === d.args.length + 1 && d.bin.includes(argv[0]) && d.args.every((a, i) => a === argv[i + 1]))) delete cur.command;
      else cur.command = argv;
    }
    this.write({ ...s, clis: { ...s.clis, [id]: cur } });
    if (c.enabled === false) this.onOff(id);
  }
  add(label: string, command: string): string {
    const name = label.trim(); if (!name || name.length > 40) throw new AgentSettingError("a name of 1 to 40 characters is required");
    const argv = this.parse(command), s = this.read();
    const base = `my-${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent"}`;
    let id = base; for (let n = 2; this.defs().some((d) => d.id === id); n++) id = `${base}-${n}`;
    this.write({ ...s, custom: [...(s.custom ?? []), { id, label: name, command: argv }] });
    return id;
  }
  remove(id: string) {
    const s = this.read(); this.def(id);
    if (!s.custom?.some((x) => x.id === id)) throw new AgentSettingError("only an agent you added can be removed; switch this one off instead");
    const { [id]: _, ...clis } = s.clis ?? {};
    this.write({ ...s, clis, custom: s.custom.filter((x) => x.id !== id) });
    this.forget(id); this.onOff(id);
  }

  // ---- the program
  private program(name: string, adapters = true): string | undefined {
    const key = `${adapters} ${name}`, hit = this.found.get(key); if (hit && Date.now() - hit.at < 5000) return hit.path;
    const p = findProgram(name, adapters ? this.dataDir : undefined); this.found.set(key, { at: Date.now(), path: p }); return p;
  }
  /** The CLI behind an adapter, as the person installed it: npm also puts a launcher of that name next to the adapter, without the program it starts. */
  private cliOf(d: CliDef) { return d.adapter && this.program(this.read().clis?.[d.id]?.cli ?? d.adapter.cli, false); }
  private argv(d: CliDef): { argv: string[]; changed: boolean } {
    const s = this.read();
    const own = s.custom?.find((x) => x.id === d.id)?.command; if (own) return { argv: own, changed: false };
    const cmd = s.clis?.[d.id]?.command; if (cmd) return { argv: cmd, changed: true };
    return { argv: [d.bin.find((b) => this.program(b)) ?? d.bin[0], ...d.args], changed: false };
  }
  /** The command as it would run now. */
  command(d: CliDef) { return joinCommand(this.argv(d).argv); }
  path(d: CliDef) { return this.program(this.argv(d).argv[0]); }
  start(d: CliDef, cwd: string, env: Record<string, string> = {}): AcpConn {
    const { argv } = this.argv(d); const file = this.program(argv[0]);
    if (!file) throw new AcpError(`${d.label} is not on this computer: "${argv[0]}" was not found. See Settings > Chat agents.`);
    const cli = this.installedCli(d);
    return new AcpConn(file, argv.slice(1), { cwd, env: agentEnv({ ...env, ...d.env, ...(cli && !process.env[d.adapter!.env] ? { [d.adapter!.env]: cli } : {}) }, process.env, this.dataDir) });
  }
  /** … when the adapter can run it: not a Windows batch file. */
  private installedCli(d: CliDef) { const f = this.cliOf(d); return f && !/\.(cmd|bat)$/i.test(f) ? f : undefined; }

  // ---- what it offers
  private hit(d: CliDef): Told | undefined { const t = this.told[d.id]; return t?.command === joinCommand(this.argv(d).argv) ? t : undefined; }
  private save() { try { writeJsonAtomic(this.toldFile, this.told, 0o600); } catch (e) { console.error("[chat] could not save what the agents said:", (e as Error).message); } }
  private forget(id: string) { if (this.told[id]) { delete this.told[id]; this.save(); } }
  /** `version` is that of the program started: behind an adapter it is not the CLI's, so it is not kept. */
  learn(d: CliDef, o: Offer, version?: string) {
    this.told[d.id] = { command: joinCommand(this.argv(d).argv), at: now(), state: "ready", ...(d.adapter ? {} : { version }), models: o.models, model: o.model, thinking: o.thinking, modes: o.modes, mode: o.mode };
    this.save();
  }
  /** Remember why it did not start, and say it for a person. What it offered before stays. */
  failed(d: CliDef, e: any): Error {
    const signin = e?.code === -32000 || SIGN_IN.test(String(e?.message));
    const why = String(e?.message ?? e).slice(0, 600);
    const message = signin && d.login ? `${d.label} is not signed in. Run "${d.login}" in a terminal, then try again.\n${why}` : `${d.label}: ${why}`;
    const old = this.hit(d);
    this.told[d.id] = { version: undefined, models: [], thinking: [], modes: [], ...old, command: joinCommand(this.argv(d).argv), at: now(), state: signin ? "signin" : "error", message };
    this.save();
    return new Error(message);
  }
  /** Modes on offer and the default one. */
  modes(d: CliDef) { const t = this.hit(d); return offeredModes(d, t?.modes.length || t?.state === "ready" ? { modes: t.modes, current: t.mode } : undefined); }

  providers(): ChatProvider[] {
    return this.defs().filter((d) => this.enabled(d.id) && this.path(d)).map((d) => {
      const t = this.hit(d), m = this.modes(d);
      const models = t?.models.length ? t.models : ANY_MODEL;
      return { id: `cli:${d.id}`, label: `${d.label} CLI`, agent: d.id, agentLabel: d.label, via: "cli", asks: d.asks, available: true, ...(t?.models.length || t?.state === "ready" ? {} : { unchecked: true }),
        modes: m.modes, models: models.map((x) => ({ ...x, thinking: t?.thinking ?? [] })), defaults: { model: d.model ?? t?.model ?? "default", thinking: "medium", mode: m.default } };
    });
  }

  list(): ChatCliInfo[] {
    const custom = new Set((this.read().custom ?? []).map((c) => c.id));
    return this.defs().map((d) => {
      const { argv, changed } = this.argv(d), file = this.program(argv[0]), t = this.hit(d), cli = changed ? undefined : this.read().clis?.[d.id]?.cli;
      const state = file ? t?.state ?? "found" : d.adapter && !changed && this.cliOf(d) ? "adapter" : "missing";
      return { id: d.id, label: d.label, custom: custom.has(d.id), enabled: this.enabled(d.id), state, ...(file && t?.message ? { message: t.message } : {}), command: cli ? joinCommand([cli]) : joinCommand(argv), commandChanged: changed || !!cli,
        ...(file ? { path: file } : {}), ...(t?.version ? { version: t.version } : {}), ...(d.adapter ? { adapter: { package: `${d.adapter.package}@${d.adapter.version}`, installed: !!this.program(d.bin[0]) } } : {}),
        ...(d.url ? { url: d.url } : {}), ...(d.login ? { login: d.login } : {}), tested: d.tested, asks: d.asks, models: t?.models.length ?? 0, ...(t ? { checkedAt: t.at } : {}), ...(this.busy.has(d.id) ? { busy: this.busy.get(d.id) } : {}) };
    });
  }

  private async exclusive(id: string, what: "check" | "install", f: () => Promise<void>) {
    if (this.busy.has(id)) throw new AgentSettingError(`${id}: ${this.busy.get(id)} is still running`, 409);
    this.busy.set(id, what);
    try { await f(); } finally { this.busy.delete(id); }
  }
  /** Start it, ask what it offers, stop it. No prompt is sent, so it costs nothing; the empty session is deleted where the CLI can. */
  async check(id: string) {
    const d = this.def(id);
    if (!this.enabled(id)) throw new AgentSettingError(`${d.label} is switched off`);
    if (!this.path(d)) throw new AgentSettingError(`${d.label} is not on this computer`);
    await this.exclusive(id, "check", async () => {
      const cwd = path.join(this.dataDir, "chat", "cli", "check"); fs.mkdirSync(cwd, { recursive: true });
      let c: AcpConn | undefined;
      try {
        c = this.start(d, cwd);
        const init = await hello(c);
        const s = await c.request("session/new", { cwd, mcpServers: [] }, 90_000);
        this.learn(d, readOffer(s), init.agentInfo?.version);
        if (init.agentCapabilities?.sessionCapabilities?.delete) await c.request("session/delete", { sessionId: s.sessionId }, 5000).catch(() => { /* stays in its history */ });
      } catch (e) { this.failed(d, e); }
      finally { c?.kill(); }
    });
  }
  /** Put the adapter from npm into the studio's data folder. Only the packages and versions of the catalog; their install scripts do not run. */
  async install(id: string) {
    const d = this.def(id); if (!d.adapter) throw new AgentSettingError(`${d.label} needs no adapter`);
    await this.exclusive(id, "install", () => (this.installing = this.installing.catch(() => {}).then(async () => { // one npm at a time in that folder
      const dir = adapterDir(this.dataDir); fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(path.join(dir, "package.json"))) fs.writeFileSync(path.join(dir, "package.json"), '{ "private": true }\n');
      const npm = findProgram(this.npm) ?? findProgram(path.join(path.dirname(process.execPath), this.npm));
      if (!npm) throw new AgentSettingError("npm was not found; it comes with Node.js");
      await new Promise<void>((ok, no) => {
        const p = launch(npm, ["install", "--ignore-scripts", ...(this.installedCli(d) ? ["--omit=optional"] : ["--include=optional"]), // optional = its own copy of the CLI
         "--no-audit", "--no-fund", "--prefix", dir, `${d.adapter!.package}@${d.adapter!.version}`], { cwd: dir, env: process.env });
        let out = ""; const keep = (b: Buffer) => { out = (out + b).slice(-1500); };
        p.stdout!.on("data", keep); p.stderr!.on("data", keep); p.stdin!.end();
        const t = setTimeout(() => killTree(p), 10 * 60_000);
        p.on("error", (e) => { clearTimeout(t); no(e); });
        p.on("close", (code) => { clearTimeout(t); if (code === 0) ok(); else no(new AgentSettingError(`npm install failed: ${out.trim().split("\n").slice(-5).join("\n") || `exit ${code}`}`)); });
      });
      this.found.clear(); this.forget(id);
    })));
  }
}
