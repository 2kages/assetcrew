// Plugin loader: finds plugin folders, runs their server entries in this process, keeps per-plugin status, logs,
// settings and contributions (adapters, tools, routes). A broken plugin ends in status "error"; the studio keeps running.
import fs from "node:fs";
import path from "node:path";
import { format } from "node:util";
import type { Names, PluginDirsInfo, PluginInfo, PluginLogLine, PluginManifest, PluginSettingInfo, PluginStatus } from "../../../../packages/schema/src/index.ts";
import type { AdapterFactory, HttpMethod, PluginServerContext, RouteHandler, ToolDef } from "../../../../packages/plugin-sdk/src/types.ts";
import { DATA_DIR, STUDIO_ROOT, expandHome, ls, writeJsonAtomic } from "../util.ts";
import { enableTypeScript, entryUrl, installResolveHooks, linkSdk } from "./resolve.ts";

export const MANIFEST = "assetcrew-plugin.json";
/** The manifest's name before the studio was renamed: such a folder is listed with what to change, not skipped in silence. */
const OLD_MANIFEST = "astudio-plugin.json";
const isPlugin = (dir: string) => fs.existsSync(path.join(dir, MANIFEST)) || fs.existsSync(path.join(dir, OLD_MANIFEST));
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LOG_MAX = 400;
const START_TIMEOUT = 20_000;
const RESERVED_ADAPTERS = new Set(["native"]);

export const STUDIO_VERSION: string = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(STUDIO_ROOT, "package.json"), "utf8")).version ?? "0.0.0"; } catch { return "0.0.0"; }
})();

export interface Route { method: HttpMethod; path: string; handler: RouteHandler }
export interface Plugin {
  id: string;
  dir: string;
  source: "bundled" | "external";
  manifest?: PluginManifest;
  status: PluginStatus;
  error?: string;
  logs: PluginLogLine[];
  tools: Map<string, ToolDef>;
  adapters: Map<string, AdapterFactory>;
  routes: Route[];
  cleanup?: () => void;
  loadedAt?: string;
  /** id of the game this folder is inside of, when the person has not confirmed it: its code does not run */
  inGame?: string;
}

export interface HostOptions {
  /** bundled plugins (default `<studio>/plugins`) */
  bundledDir?: string;
  /** extra folders (default `ASSETCREW_PLUGIN_DIRS`, path-separated) */
  envDirs?: string[];
  /** `{dirs, disabled}` (default `.data/plugins.json`) */
  configFile?: string;
  /** saved settings (default `.data/plugin-settings.json`) */
  settingsFile?: string;
  /** per-plugin data (default `.data/plugins`) */
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  /** games whose folders must not run plugin code unasked; createApp replaces it with the live project list */
  games?: () => Game[];
  /** mirror plugin log lines to the console (server: yes, tests: no) */
  console?: boolean;
}

/** A project folder. A game repo is content someone else may have written; a plugin is code run as you. */
export interface Game { id: string; root: string }
/** `allowInGame`: real paths of the plugin folders inside a game that the person confirmed, one by one */
interface HostConfig { dirs: string[]; disabled: string[]; allowInGame: string[] }

const real = (d: string) => { try { return fs.realpathSync.native(d); } catch { return path.resolve(d); } }; // native: also the letter case on disk
const within = (d: string, root: string) => (real(d) + path.sep).startsWith(real(root) + path.sep);

export class PluginHost {
  readonly bundledDir: string;
  readonly envDirs: string[];
  readonly configFile: string;
  readonly settingsFile: string;
  readonly dataDir: string;
  games: () => Game[];
  private env: NodeJS.ProcessEnv;
  private echo: boolean;
  /** in discovery order; ids are unique among entries that loaded (a duplicate id ends in "error") */
  plugins: Plugin[] = [];
  private listeners = new Set<(why: { adapters: boolean }) => void>();

  constructor(o: HostOptions = {}) {
    this.bundledDir = o.bundledDir ?? path.join(STUDIO_ROOT, "plugins");
    this.envDirs = o.envDirs ?? (process.env.ASSETCREW_PLUGIN_DIRS ?? "").split(path.delimiter).filter(Boolean).map((d) => path.resolve(expandHome(d)));
    this.configFile = o.configFile ?? path.join(DATA_DIR, "plugins.json");
    this.settingsFile = o.settingsFile ?? path.join(DATA_DIR, "plugin-settings.json");
    this.dataDir = o.dataDir ?? path.join(DATA_DIR, "plugins");
    this.env = o.env ?? process.env;
    this.echo = o.console ?? false;
    this.games = o.games ?? (() => []);
    installResolveHooks();
  }

  /** Host with no plugins (tests and tools that do not need any). */
  static empty() { return new PluginHost({ bundledDir: "/nonexistent", envDirs: [], configFile: "/nonexistent/plugins.json" }); }

  onChange(fn: (why: { adapters: boolean }) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private changed(adapters: boolean) { for (const f of this.listeners) { try { f({ adapters }); } catch (e) { console.error("[plugins] change listener:", e); } } }

  // ---- config (.data/plugins.json) ---------------------------------------------------
  config(): HostConfig {
    let j: any; try { j = JSON.parse(fs.readFileSync(this.configFile, "utf8")); } catch { /* none yet */ }
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((d): d is string => typeof d === "string") : []);
    return { dirs: list(j?.dirs), disabled: list(j?.disabled), allowInGame: list(j?.allowInGame) };
  }
  private saveConfig(c: HostConfig) { writeJsonAtomic(this.configFile, c); }
  dirsInfo(): PluginDirsInfo { return { dirs: this.config().dirs, env: this.envDirs, bundled: this.bundledDir }; }

  /** The game an added plugin folder is inside of, unless the person confirmed that exact folder. Asked every time the plugin starts: a game can gain a manifest later (git pull), or be imported later. */
  private unconfirmed(p: Plugin): string | undefined {
    if (p.source === "bundled") return undefined;
    const g = this.games().find((x) => within(p.dir, x.root));
    return g && !this.config().allowInGame.includes(real(p.dir)) ? g.id : undefined;
  }
  /** Remember that the person allowed these plugin folders to run although they are inside a game. */
  confirm(dirs: string[]) { const c = this.config(); c.allowInGame = [...new Set([...c.allowInGame, ...dirs.map(real)])]; this.saveConfig(c); }

  /** Plugin folders: a folder with a manifest is one plugin; any other folder is scanned one level deep. */
  private discover(): Array<{ dir: string; source: Plugin["source"] }> {
    const out: Array<{ dir: string; source: Plugin["source"] }> = []; const seen = new Set<string>();
    const roots: Array<[string, Plugin["source"]]> = [[this.bundledDir, "bundled"], ...[...this.envDirs, ...this.config().dirs.map((d) => path.resolve(expandHome(d)))].map((d) => [d, "external"] as [string, Plugin["source"]])];
    for (const [root, source] of roots) {
      const add = (dir: string) => { const k = path.resolve(dir); if (!seen.has(k)) { seen.add(k); out.push({ dir: k, source }); } };
      if (isPlugin(root)) { add(root); continue; }
      for (const d of ls(root)) if (!d.startsWith(".") && d !== "node_modules" && isPlugin(path.join(root, d))) add(path.join(root, d));
    }
    return out;
  }

  // ---- lifecycle ---------------------------------------------------------------------
  /** Discover and start every enabled plugin. Never throws. */
  async load(): Promise<void> {
    for (const { dir, source } of this.discover()) {
      if (this.plugins.some((p) => p.dir === dir)) continue;
      const p: Plugin = { id: path.basename(dir), dir, source, status: "disabled", logs: [], tools: new Map(), adapters: new Map(), routes: [] };
      this.plugins.push(p);
      p.inGame = this.unconfirmed(p);
      if (!this.readManifest(p)) continue;
      if (this.plugins.some((o) => o !== p && o.manifest && o.id === p.id)) { this.fail(p, `plugin id "${p.id}" is already used by ${this.plugins.find((o) => o !== p && o.id === p.id)!.dir}`); continue; }
      await this.start(p, false);
    }
    this.changed(true);
  }

  private readManifest(p: Plugin): boolean {
    let m: any;
    if (!fs.existsSync(path.join(p.dir, MANIFEST)) && fs.existsSync(path.join(p.dir, OLD_MANIFEST))) return this.fail(p, `rename ${OLD_MANIFEST} to ${MANIFEST} and import from @assetcrew/plugin-sdk (the studio was renamed), then reload the plugin`);
    try { m = JSON.parse(fs.readFileSync(path.join(p.dir, MANIFEST), "utf8")); } catch (e) { return this.fail(p, `${MANIFEST}: ${(e as Error).message}`); }
    const problems: string[] = [];
    if (typeof m?.id !== "string" || !ID_RE.test(m.id)) problems.push(`id must match ${ID_RE.source}`);
    if (typeof m?.name?.en !== "string" && typeof m?.name !== "string") problems.push("name.en is required");
    if (typeof m?.version !== "string") problems.push("version is required");
    for (const k of ["server", "web"] as const) if (m?.[k] !== undefined && (typeof m[k] !== "string" || !inside(p.dir, m[k]))) problems.push(`${k} must be a file inside the plugin folder`);
    if (m?.skills !== undefined && (!Array.isArray(m.skills) || m.skills.some((s: unknown) => typeof s !== "string" || !inside(p.dir, s)))) problems.push("skills must be folders inside the plugin");
    if (m?.settings !== undefined && (!Array.isArray(m.settings) || m.settings.some((s: any) => typeof s?.id !== "string"))) problems.push("settings must be a list of {id, label}");
    if (typeof m?.id === "string" && ID_RE.test(m.id)) p.id = m.id;
    if (problems.length) return this.fail(p, `${MANIFEST}: ${problems.join("; ")}`);
    p.manifest = { ...m, name: typeof m.name === "string" ? { en: m.name } : m.name, settings: (m.settings ?? []).map((s: any) => ({ ...s, label: typeof s.label === "string" ? { en: s.label } : s.label ?? { en: s.id } })) };
    if (m.studio && !satisfies(STUDIO_VERSION, String(m.studio))) return this.fail(p, `needs studio ${m.studio}, this studio is ${STUDIO_VERSION}`);
    return true;
  }

  private async start(p: Plugin, emit = true): Promise<void> {
    p.error = undefined;
    const m = p.manifest!;
    p.inGame = this.unconfirmed(p);
    // checked here so that no caller can start a plugin the person switched off (the id may have changed with the manifest)
    if (this.config().disabled.includes(p.id)) { p.status = "disabled"; this.log(p, "info", "disabled"); if (emit) this.changed(true); return; }
    if (p.inGame) {
      this.fail(p, `not started: this folder is inside the game "${p.inGame}", and a plugin runs its code on your computer. Read it, then add the folder ${p.dir} in Settings → Plugins and confirm`);
      if (emit) this.changed(true);
      return;
    }
    this.log(p, "info", `loading ${m.id}@${m.version} from ${p.dir}`);
    if (!m.server) { p.status = "running"; p.loadedAt = new Date().toISOString(); this.log(p, "info", "ready (no server entry)"); if (emit) this.changed(false); return; }
    const host = this;
    const pending: Plugin = { ...p, tools: new Map(), adapters: new Map(), routes: [] };
    let live = false; // after start, add* calls apply to the running plugin directly
    const target = () => (live ? p : pending);
    const ctx: PluginServerContext = {
      id: p.id, dir: p.dir, manifest: m, studioVersion: STUDIO_VERSION,
      get dataDir() { const d = path.join(host.dataDir, p.id); fs.mkdirSync(d, { recursive: true }); return d; },
      log: (...a) => this.log(p, "info", format(...a)),
      error: (...a) => this.log(p, "error", format(...a)),
      settings: { get: (id) => this.settingValue(p, id) },
      addAdapter: (name, factory) => {
        if (typeof name !== "string" || !name || typeof factory !== "function") throw new Error("addAdapter(name, factory): bad arguments");
        if (RESERVED_ADAPTERS.has(name)) throw new Error(`adapter "${name}" is built into the studio`);
        const other = this.plugins.find((o) => o !== p && o.status === "running" && o.adapters.has(name));
        if (other) throw new Error(`adapter "${name}" is already added by plugin ${other.id}`);
        target().adapters.set(name, factory);
        if (live) this.changed(true);
      },
      addTool: (def) => {
        if (!def || typeof def.id !== "string" || !ID_RE.test(def.id)) throw new Error(`addTool: id must match ${ID_RE.source}`);
        if (typeof def.run !== "function") throw new Error(`addTool ${def.id}: run() is required`);
        if (!Array.isArray(def.accepts) || !def.accepts.length) throw new Error(`addTool ${def.id}: accepts is required`);
        if (target().tools.has(def.id)) throw new Error(`addTool: tool "${def.id}" added twice`);
        target().tools.set(def.id, def);
        if (live) this.changed(false);
      },
      addRoute: (method, rpath, handler) => {
        const mm = String(method).toUpperCase() as HttpMethod;
        if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(mm)) throw new Error(`addRoute: method ${method}`);
        if (typeof rpath !== "string" || !rpath.startsWith("/") || typeof handler !== "function") throw new Error("addRoute(method, \"/path\", handler)");
        target().routes.push({ method: mm, path: rpath, handler });
      },
    };
    try {
      const file = path.join(p.dir, m.server);
      if (!fs.existsSync(file)) throw new Error(`server entry ${m.server} not found`);
      linkSdk(p.dir);
      if (p.source === "external") await enableTypeScript();
      const mod: any = await withTimeout(import(/* @vite-ignore */ entryUrl(p.dir, m.server)), START_TIMEOUT, "import");
      const entry = typeof mod?.default === "function" ? mod.default : typeof mod?.default?.default === "function" ? mod.default.default : undefined;
      if (!entry) throw new Error(`${m.server} must default-export a function contribute(ctx)`);
      const cleanup = await withTimeout(Promise.resolve(entry(ctx)), START_TIMEOUT, "contribute()");
      p.tools = pending.tools; p.adapters = pending.adapters; p.routes = pending.routes;
      p.cleanup = typeof cleanup === "function" ? cleanup : undefined;
      p.status = "running"; p.loadedAt = new Date().toISOString(); live = true;
      this.log(p, "info", `ready: ${count(p.tools.size, "tool")}, ${count(p.adapters.size, "adapter")}, ${count(p.routes.length, "route")}`);
    } catch (e) {
      this.fail(p, (e as Error)?.message ?? String(e), e);
      p.tools = new Map(); p.adapters = new Map(); p.routes = [];
    }
    if (emit) this.changed(true);
  }

  private stop(p: Plugin, status: PluginStatus = "disabled") {
    if (p.status === "running") this.log(p, "info", "stopping");
    try { p.cleanup?.(); } catch (e) { this.log(p, "error", `cleanup failed: ${(e as Error).message}`); }
    p.cleanup = undefined; p.tools = new Map(); p.adapters = new Map(); p.routes = [];
    p.status = status; if (status !== "error") p.error = undefined;
  }

  private fail(p: Plugin, msg: string, e?: unknown): false {
    p.status = "error"; p.error = msg;
    const stack = e instanceof Error && e.stack ? `\n${e.stack.split("\n").slice(1, 6).join("\n")}` : "";
    this.log(p, "error", msg + stack);
    return false;
  }

  /** Record an error thrown by plugin code outside a request (timer, event handler); the plugin keeps running. */
  report(p: Plugin, e: unknown) { this.log(p, "error", `uncaught: ${(e as Error)?.stack ?? String(e)}`); }

  /** The plugin whose folder holds a file named in this stack trace (to attribute uncaught errors). */
  ownerOf(stack: string): Plugin | undefined {
    return this.plugins.find((p) => [p.dir, real(p.dir)].some((d) => stack.includes(d + path.sep) || stack.includes(encodeURI(d + "/"))));
  }

  get(id: string): Plugin | undefined { return this.plugins.find((p) => p.id === id && p.manifest) ?? this.plugins.find((p) => p.id === id); }
  private must(id: string): Plugin { const p = this.get(id); if (!p) throw Object.assign(new Error(`plugin ${id}`), { status: 404 }); return p; }

  async setEnabled(id: string, on: boolean): Promise<Plugin> {
    const p = this.must(id);
    const c = this.config();
    c.disabled = on ? c.disabled.filter((x) => x !== p.id) : [...new Set([...c.disabled, p.id])];
    this.saveConfig(c);
    if (on && p.status !== "running") { if (this.readManifest(p)) await this.start(p); else this.changed(false); }
    if (!on) { this.stop(p); this.log(p, "info", "disabled"); this.changed(true); }
    return p;
  }

  /** Stop, re-read the manifest, import the current source and start again. A failed reload stays "error". */
  async reload(id: string): Promise<Plugin> {
    const p = this.must(id);
    this.stop(p);
    if (this.config().disabled.includes(p.id)) { this.log(p, "info", "disabled"); this.changed(true); return p; }
    if (this.readManifest(p)) await this.start(p); else this.changed(true);
    return p;
  }

  /**
   * Add a folder (one plugin, or a folder of plugins) to `.data/plugins.json` and start what it holds.
   * A folder that is inside a game, or holds one, is refused until the person confirms (`allowInGame`). That confirms the
   * plugins found now, not the ones that appear in the game later.
   */
  async addDir(raw: string, o: { allowInGame?: boolean } = {}): Promise<Plugin[]> {
    const dir = path.resolve(expandHome(String(raw ?? "").trim()));
    if (!raw || !path.isAbsolute(expandHome(String(raw).trim()))) throw Object.assign(new Error("give an absolute folder path"), { status: 400 });
    let st: fs.Stats; try { st = fs.statSync(dir); } catch { throw Object.assign(new Error(`folder not found: ${dir}`), { status: 400 }); }
    if (!st.isDirectory()) throw Object.assign(new Error(`not a folder: ${dir}`), { status: 400 });
    const found = [dir, ...ls(dir).map((d) => path.join(dir, d))].filter(isPlugin);
    const games = this.games();
    const inside = (d: string) => games.find((g) => within(d, g.root));
    if (!o.allowInGame) {
      const why = "a plugin runs its code on your computer. Read it first, then confirm (allowInGame: true)";
      const g = [dir, ...found].map(inside).find(Boolean); // the folder itself too: plugins added to it later start with the server
      if (g) throw Object.assign(new Error(`this folder is inside the game "${g.id}": ${why}`), { status: 409 });
      const held = games.find((x) => within(x.root, dir));
      if (held) throw Object.assign(new Error(`this folder holds the game "${held.id}": ${why}`), { status: 409 });
    }
    if (!found.length) throw Object.assign(new Error(`no ${MANIFEST} in ${dir} or its sub-folders`), { status: 400 });
    const c = this.config();
    if (!c.dirs.includes(dir) && !this.envDirs.includes(dir)) { c.dirs.push(dir); this.saveConfig(c); }
    const inGame = found.filter(inside); if (inGame.length) this.confirm(inGame);
    const before = new Set(this.plugins); const retry: Plugin[] = [];
    for (const p of this.plugins) if (p.inGame && !this.unconfirmed(p)) { retry.push(p); if (this.readManifest(p)) await this.start(p, false); }
    await this.load();
    return this.plugins.filter((p) => !before.has(p) || retry.includes(p));
  }

  /** Remove a folder from `.data/plugins.json`; its plugins stop and leave the list. */
  removeDir(raw: string) {
    const dir = path.resolve(expandHome(String(raw ?? "")));
    const c = this.config();
    if (!c.dirs.includes(dir)) throw Object.assign(new Error(`${dir} is not in the plugin folder list`), { status: 404 });
    c.dirs = c.dirs.filter((d) => d !== dir);
    c.allowInGame = c.allowInGame.filter((d) => d !== real(dir) && path.dirname(d) !== real(dir)); // adding it again asks again
    this.saveConfig(c);
    const gone = this.plugins.filter((p) => p.source === "external" && (p.dir === dir || path.dirname(p.dir) === dir) && !this.discover().some((x) => x.dir === p.dir));
    for (const p of gone) this.stop(p);
    this.plugins = this.plugins.filter((p) => !gone.includes(p));
    this.changed(true);
  }

  /** Stop every plugin (server shutdown). */
  stopAll() { for (const p of this.plugins) this.stop(p, p.status === "error" ? "error" : "disabled"); }

  // ---- lookups -----------------------------------------------------------------------
  running(): Plugin[] { return this.plugins.filter((p) => p.status === "running"); }
  adapter(name: string): AdapterFactory | undefined { for (const p of this.running()) { const f = p.adapters.get(name); if (f) return f; } return undefined; }
  /** Plugins that are enabled but did not start. */
  failed(): Plugin[] { return this.plugins.filter((p) => p.status === "error"); }
  tool(plugin: string, tool: string): { plugin: Plugin; def: ToolDef } | undefined {
    const p = this.running().find((x) => x.id === plugin); const def = p?.tools.get(tool);
    return p && def ? { plugin: p, def } : undefined;
  }
  allTools(): Array<{ plugin: Plugin; def: ToolDef }> { return this.running().flatMap((p) => [...p.tools.values()].map((def) => ({ plugin: p, def }))); }

  /** Enabled plugins' skill folders (those holding a SKILL.md). */
  skillDirs(): Array<{ plugin: Plugin; dir: string }> {
    return this.plugins.filter((p) => p.manifest && p.status === "running" && !this.unconfirmed(p)).flatMap((p) => (p.manifest!.skills ?? [])
      .map((s) => ({ plugin: p, dir: path.join(p.dir, s) })).filter((x) => fs.existsSync(path.join(x.dir, "SKILL.md"))));
  }

  // ---- logs --------------------------------------------------------------------------
  log(p: Plugin, level: PluginLogLine["level"], msg: string) {
    p.logs.push({ at: new Date().toISOString(), level, msg });
    if (p.logs.length > LOG_MAX) p.logs.splice(0, p.logs.length - LOG_MAX);
    if (this.echo) (level === "error" ? console.error : console.log)(`[plugin ${p.id}] ${msg}`);
  }

  // ---- settings ----------------------------------------------------------------------
  private savedSettings(): Record<string, Record<string, string>> {
    try { const j = JSON.parse(fs.readFileSync(this.settingsFile, "utf8")); return j && typeof j === "object" ? j : {}; } catch { return {}; }
  }
  settingValue(p: Plugin, id: string): string | undefined {
    const def = p.manifest?.settings?.find((s) => s.id === id);
    if (!def) return undefined;
    const saved = this.savedSettings()[p.id]?.[id];
    if (typeof saved === "string" && saved !== "") return saved;
    const env = def.env ? this.env[def.env] : undefined;
    if (env) return env;
    return def.default;
  }
  settingsInfo(p: Plugin): PluginSettingInfo[] {
    const saved = this.savedSettings()[p.id] ?? {};
    return (p.manifest?.settings ?? []).map((def) => {
      const s = typeof saved[def.id] === "string" && saved[def.id] !== "" ? saved[def.id] : undefined;
      const env = def.env ? this.env[def.env] || undefined : undefined;
      const value = s ?? env ?? def.default;
      const source: PluginSettingInfo["source"] = s !== undefined ? "saved" : env !== undefined ? "env" : def.default !== undefined ? "default" : "unset";
      return { ...def, source, ...(value === undefined ? {} : def.secret ? { masked: mask(value) } : { value }) };
    });
  }
  /** Save values (null or "" clears a saved value, so the env var / default applies again). Unknown ids are refused. */
  setSettings(id: string, values: Record<string, unknown>): PluginSettingInfo[] {
    const p = this.must(id);
    if (!values || typeof values !== "object") throw Object.assign(new Error("values must be an object"), { status: 400 });
    const defs = new Map((p.manifest?.settings ?? []).map((s) => [s.id, s]));
    const all = this.savedSettings(); const mine = { ...(all[p.id] ?? {}) };
    for (const [k, v] of Object.entries(values)) {
      if (!defs.has(k)) throw Object.assign(new Error(`unknown setting ${k}`), { status: 400 });
      if (v === null || v === "") delete mine[k];
      else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") { if (String(v).length > 4000) throw Object.assign(new Error(`${k}: too long`), { status: 400 }); mine[k] = String(v); }
      else throw Object.assign(new Error(`${k}: must be a string`), { status: 400 });
    }
    all[p.id] = mine; if (!Object.keys(mine).length) delete all[p.id];
    fs.mkdirSync(path.dirname(this.settingsFile), { recursive: true });
    const tmp = `${this.settingsFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all, null, 1), { mode: 0o600 }); fs.renameSync(tmp, this.settingsFile);
    this.log(p, "info", `settings saved: ${Object.keys(values).join(", ")}`);
    return this.settingsInfo(p);
  }

  // ---- API view ----------------------------------------------------------------------
  info(p: Plugin): PluginInfo {
    const m = p.manifest;
    return {
      id: p.id, name: m?.name ?? { en: p.id }, version: m?.version ?? "", description: m?.description, license: m?.license, homepage: m?.homepage,
      source: p.source, dir: p.dir, enabled: !this.config().disabled.includes(p.id), status: p.status, ...(p.error ? { error: p.error } : {}),
      tools: [...p.tools.keys()], adapters: [...p.adapters.keys()], routes: p.routes.length,
      skills: (m?.skills ?? []).filter((s) => fs.existsSync(path.join(p.dir, s, "SKILL.md"))).map((s) => path.basename(s)),
      web: !!m?.web, settings: this.settingsInfo(p), ...(p.loadedAt ? { loadedAt: p.loadedAt } : {}), ...(p.inGame ? { inGame: p.inGame } : {}),
    };
  }
  list(): PluginInfo[] { return this.plugins.map((p) => this.info(p)); }
}

export const pluginName = (p: Plugin): Names => p.manifest?.name ?? { en: p.id };

function inside(dir: string, rel: string) { const f = path.resolve(dir, rel); return f.startsWith(path.resolve(dir) + path.sep); }
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const mask = (v: string) => (v.length <= 8 ? "••••" : `••••${v.slice(-4)}`);

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${what} did not finish in ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t));
}

/** Minimal semver range check: `*`, `x.y.z`, `>=x.y.z`, `>x`, `<x`, `<=x`, `^x.y.z`, `~x.y.z`, space-separated (AND). */
export function satisfies(version: string, range: string): boolean {
  const v = parse(version); if (!v) return false;
  return range.trim().split(/\s+/).every((part) => {
    if (part === "*" || part === "") return true;
    const m = /^(>=|<=|>|<|=|\^|~)?v?(\d+(?:\.\d+){0,2})$/.exec(part); if (!m) return false;
    const r = parse(m[2])!; const c = cmp(v, r);
    switch (m[1]) {
      case ">=": return c >= 0; case "<=": return c <= 0; case ">": return c > 0; case "<": return c < 0;
      case "^": return c >= 0 && (r[0] > 0 ? v[0] === r[0] : r[1] > 0 ? v[0] === 0 && v[1] === r[1] : v[0] === 0 && v[1] === 0 && v[2] === r[2]);
      case "~": return c >= 0 && v[0] === r[0] && v[1] === r[1];
      default: return c === 0;
    }
  });
}
function parse(s: string): [number, number, number] | undefined {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(s.trim()); return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : undefined;
}
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
