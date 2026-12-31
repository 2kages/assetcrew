import fs from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { PAGE_PREFIX, auth, pageGrant, secureHeaders } from "./auth.ts";
import { loadProjects, noRoot, type BrokenProject, type ProjectConfig, type Projects } from "./config.ts";
import { serveFile, serveProjectFile, withoutGrant } from "./files.ts";
import { approvedManifest } from "./approved.ts";
import { componentBrief, designSystemBrief } from "./designBrief.ts";
import { listSkills } from "./skills.ts";
import { HttpError, Studio, UnknownAdapterError } from "./studio.ts";
import { PluginHost } from "./plugins/host.ts";
import { pluginRoutes } from "./plugins/routes.ts";
import { STUDIO_ROOT, isDir } from "./util.ts";
import type { ProjectInfo } from "../../../packages/schema/src/index.ts";
import { chatRoutes } from "./chat/routes.ts";
import type { ChatBackend } from "./chat/backend.ts";
import { MultiBackend } from "./chat/multi.ts";
import { importRoutes, type ImportOpts } from "./importer.ts";
import { orgRoutes } from "./orgRoutes.ts";

export interface AppCtx {
  projects: Map<string, ProjectConfig>; studios: Map<string, Studio>;
  /** projects whose adapter no running plugin adds: listed with `unavailable`, built when the adapter appears */
  waiting: Map<string, ProjectConfig>;
  /** projects that cannot open for another reason: listed with it, not served */
  broken: Map<string, BrokenProject>;
  plugins: PluginHost;
  chat: ChatBackend;
  /** Add or replace a project at runtime (import, mapping applied). */
  register(cfg: ProjectConfig): Studio;
  unregister(id: string): void;
  /** Set by index.ts: start the watcher / budget scan of a project registered at runtime; returns its stop function. */
  onRegister?: (s: Studio) => (() => void) | void;
}

export function createApp(projects: Projects = loadProjects(), chat: ChatBackend = new MultiBackend(), importOpts?: ImportOpts, plugins: PluginHost = PluginHost.empty()) {
  const studios = new Map<string, Studio>();
  const waiting = new Map<string, ProjectConfig>();
  const broken = new Map<string, BrokenProject>((projects.broken ?? []).map((b) => [b.id, b]));
  /** In `projects`, but its game folder is not there: `studio` when it was open before that. */
  const away = new Map<string, { cfg: ProjectConfig; studio?: Studio }>();
  plugins.games = () => [...[...broken.values()].filter((b) => b.root), ...projects.values(), ...waiting.values()].map((p) => ({ id: p.id, root: p.root }));
  const adapters = (name: string) => plugins.adapter(name);
  /** Build a project's studio; a project whose adapter is missing waits for a plugin to add it. */
  const build = (cfg: ProjectConfig): Studio | undefined => {
    try { const s = new Studio(cfg, adapters); s.adoptApprovals(); waiting.delete(cfg.id); return s; }
    catch (e) {
      if (e instanceof UnknownAdapterError) { waiting.set(cfg.id, cfg); console.warn(`[studio] ${e.message}`); }
      else { broken.set(cfg.id, { ...noRoot(cfg), why: "error", reason: `${(e as Error)?.message ?? e} (${cfg.file ?? cfg.id})` }); console.error(`skip project ${cfg.id}:`, e); }
      return undefined;
    }
  };
  const open = (cfg: ProjectConfig) => {
    if (!isDir(cfg.root)) { away.set(cfg.id, { cfg }); console.warn(`[studio] project ${cfg.id}: ${noRoot(cfg).reason}`); return; }
    const s = build(cfg); if (s) studios.set(cfg.id, s); else projects.delete(cfg.id);
    return s;
  };
  for (const b of broken.values()) console.error(`skip project ${b.id}: ${b.reason}`);
  for (const cfg of [...projects.values()]) open(cfg);
  const stops = new Map<string, () => void>();
  const ctx: AppCtx = {
    projects, studios, waiting, broken, plugins, chat,
    register(cfg) {
      const s = new Studio(cfg, adapters); s.adoptApprovals();
      stops.get(cfg.id)?.(); stops.delete(cfg.id);
      waiting.delete(cfg.id); away.delete(cfg.id);
      projects.set(cfg.id, cfg); studios.set(cfg.id, s);
      const stop = ctx.onRegister?.(s); if (stop) stops.set(cfg.id, stop);
      return s;
    },
    unregister(id) { stops.get(id)?.(); stops.delete(id); projects.delete(id); studios.delete(id); waiting.delete(id); away.delete(id); },
  };
  /**
   * A game folder can go (moved, a drive taken out) and come back while the studio runs. Without it every asset looks gone, so the
   * project is closed until it is there again: nothing reads that as the game's state or changes a review by it.
   */
  const checkRoots = () => {
    for (const [id, s] of [...studios]) if (!isDir(s.cfg.root)) { studios.delete(id); away.set(id, { cfg: s.cfg, studio: s }); }
    for (const [id, x] of [...away]) if (isDir(x.cfg.root)) {
      away.delete(id);
      if (x.studio) { x.studio.rescan(); studios.set(id, x.studio); continue; }
      const s = open(x.cfg); const stop = s && ctx.onRegister?.(s); if (stop) stops.set(id, stop);
    }
  };
  // A plugin that adds / drops / reloads an adapter: rebuild the projects that use it.
  plugins.onChange(({ adapters: changed }) => {
    if (!changed) return;
    for (const cfg of [...projects.values(), ...waiting.values()]) {
      const make = cfg.adapter === "native" ? undefined : plugins.adapter(cfg.adapter);
      if (cfg.adapter === "native") continue;
      const gone = away.get(cfg.id); if (gone) { if (gone.studio?.factory !== make) { stops.get(cfg.id)?.(); stops.delete(cfg.id); away.set(cfg.id, { cfg }); } continue; } // built again when its folder is back
      const cur = studios.get(cfg.id);
      if (!make) { if (cur) { ctx.unregister(cfg.id); waiting.set(cfg.id, cfg); console.warn(`[studio] project ${cfg.id}: adapter "${cfg.adapter}" is gone`); } continue; }
      if (!cur || cur.factory !== make) { try { ctx.register(cfg); } catch (e) { console.error(`project ${cfg.id}:`, e); } }
    }
  });
  const app = new Hono();
  app.use("*", secureHeaders); // outermost: refusals carry the headers too
  app.use("*", auth);
  app.use("/api/*", async (_c, next) => { checkRoots(); await next(); });
  // Remote key link landing: auth() already set the cookie and stripped ?key; send the browser back to the page.
  app.get("/api/login", (c) => {
    const base = "http://local.invalid";
    let to = "/";
    try { const u = new URL(c.req.query("next") ?? "/", base); if (u.origin === base) to = "/" + (u.pathname + u.search).replace(/^[\/\\]+/, ""); } catch { /* bad next */ }
    return c.redirect(to, 302);
  });
  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status as 400);
    if (e instanceof SyntaxError) return c.json({ error: "invalid JSON" }, 400);
    console.error(e);
    return c.json({ error: "internal error" }, 500);
  });
  const st = (id: string) => { const s = studios.get(id); if (!s) { const x = away.get(id); const why = x ? noRoot(x.cfg).reason : broken.get(id)?.reason; throw new HttpError(404, `project ${id}${why ? ` cannot open: ${why}` : ""}`); } return s; };
  const body = async (c: any) => { try { return await c.req.json(); } catch { throw new HttpError(400, "invalid JSON body"); } };

  app.get("/api/projects", (c) => c.json([
    ...[...studios.values()].map((s) => s.info()),
    ...[...waiting.values()].map((w) => waitingInfo(w, plugins)),
    ...[...[...away.values()].map((x) => noRoot(x.cfg)), ...broken.values()].map(({ why, reason, ...b }): ProjectInfo => ({ ...b, readOnly: true, kinds: [], counts: {}, unavailable: reason, unavailableWhy: why })),
  ]));

  const p = new Hono();
  p.get("/overview", (c) => c.json(st(c.req.param("pid")!).overview()));
  p.get("/entities", (c) => c.json(st(c.req.param("pid")!).summaries({ kind: c.req.query("kind"), state: c.req.query("state"), archived: c.req.query("archived") })));
  p.post("/entities", async (c) => c.json(st(c.req.param("pid")!).addEntity(await body(c)), 201));
  p.get("/entities/:id", (c) => c.json(st(c.req.param("pid")!).detail(c.req.param("id")!)));
  p.delete("/entities/:id", (c) => { st(c.req.param("pid")!).archive(c.req.param("id")!); return c.json({ ok: true }); });
  p.post("/entities/:id/restore", (c) => { st(c.req.param("pid")!).restore(c.req.param("id")!); return c.json({ ok: true }); });
  p.post("/entities/:id/concept/pick", async (c) => c.json(st(c.req.param("pid")!).pickConcept(c.req.param("id")!, await body(c))));
  p.post("/entities/:id/status", async (c) => c.json(st(c.req.param("pid")!).setStatus(c.req.param("id")!, await body(c))));
  p.post("/entities/:id/slots", async (c) => c.json(st(c.req.param("pid")!).addSlot(c.req.param("id")!, await body(c))));
  p.delete("/entities/:id/slots/:sid", (c) => c.json(st(c.req.param("pid")!).removeSlot(c.req.param("id")!, c.req.param("sid")!)));
  p.post("/entities/:id/slots/:sid/pick", async (c) => c.json(st(c.req.param("pid")!).pickSlot(c.req.param("id")!, c.req.param("sid")!, await body(c))));
  p.post("/entities/:id/edits", async (c) => c.json(st(c.req.param("pid")!).addEdit(c.req.param("id")!, await body(c))));
  p.get("/audio", (c) => c.json(st(c.req.param("pid")!).audio()));
  p.post("/audio", async (c) => c.json(st(c.req.param("pid")!).addAudio(await body(c)), 201));
  p.delete("/audio/:id", (c) => { st(c.req.param("pid")!).archiveAudio(c.req.param("id")!); return c.json({ ok: true }); });
  p.post("/audio/:id/restore", (c) => { st(c.req.param("pid")!).restoreAudio(c.req.param("id")!); return c.json({ ok: true }); });
  p.post("/audio/:id/status", async (c) => c.json(st(c.req.param("pid")!).audioStatus(c.req.param("id")!, await body(c))));
  /** Approved picks with absolute paths: what a game imports (docs/sync.md). Read-only. */
  p.get("/approved", (c) => c.json(approvedManifest(st(c.req.param("pid")!))));
  p.get("/maps", (c) => c.json(st(c.req.param("pid")!).maps()));
  p.post("/maps/:id{.+}/status", async (c) => c.json(st(c.req.param("pid")!).mapStatus(c.req.param("id")!, await body(c)))); // decoded already: a file name may hold a "%"
  p.post("/ui/:id{.+}/status", async (c) => c.json(st(c.req.param("pid")!).uiStatus(decodeURIComponent(c.req.param("id")!), await body(c))));
  p.get("/ui", (c) => c.json(st(c.req.param("pid")!).ui()));
  p.get("/design", (c) => c.json(st(c.req.param("pid")!).design()));
  /** What an agent loops on while writing the design file: errors, and what each section holds. */
  p.get("/design/check", (c) => {
    const kit = st(c.req.param("pid")!).ui(); const d = kit.design;
    const by = (src: string) => kit.components.filter((x) => (x.source ?? "game") === src).length;
    return c.json({
      ok: !d.problems.some((x) => x.level === "error"), files: d.files, problems: d.problems, tokens: kit.tokens.length, tokenFiles: d.tokenFiles,
      components: { game: by("game"), studio: by("studio"), specMissing: by("spec") },
      sections: d.sections.map((s) => ({ id: s.id, state: s.state, source: s.source, standard: s.standard, items: s.items.length, images: s.images.length, pages: s.pages.length, body: !!s.body })),
    });
  });
  p.post("/design/brief", async (c) => {
    const s = st(c.req.param("pid")!); const b = await body(c) ?? {};
    if (b.component !== undefined) {
      const k = b.component; if (!k || typeof k !== "object") throw new HttpError(400, "component must be an object");
      for (const f of ["id", "group", "name", "text"]) if (k[f] !== undefined && typeof k[f] !== "string") throw new HttpError(400, `component.${f} must be a string`);
      if (!k.id && !(k.group?.trim() && k.name?.trim())) throw new HttpError(400, "component needs id, or group and name");
      return c.json({ brief: componentBrief(s, k) });
    }
    if (b.section !== undefined && (typeof b.section !== "string" || !s.design().sections.some((x) => x.id === b.section))) throw new HttpError(404, `design section ${b.section}`);
    return c.json({ brief: designSystemBrief(s, b.section) });
  });
  p.post("/design/:id{.+}/status", async (c) => c.json(st(c.req.param("pid")!).designStatus(decodeURIComponent(c.req.param("id")!), await body(c))));
  orgRoutes(p, st, body);
  p.get("/skills", (c) => c.json(listSkills(st(c.req.param("pid")!).cfg.root, plugins.skillDirs().map((x) => ({ plugin: x.plugin.id, dir: x.dir })))));
  p.get("/history", (c) => c.json(st(c.req.param("pid")!).history(c.req.query("entity"))));
  p.get("/events", (c) => {
    const s = st(c.req.param("pid")!);
    return streamSSE(c, async (stream) => {
      const q: any[] = []; let wake: (() => void) | undefined;
      const off = s.subscribe((e) => { q.push(e); wake?.(); });
      stream.onAbort(() => { off(); wake?.(); });
      await stream.writeSSE({ event: "ready", data: "{}" });
      while (!stream.aborted && !stream.closed) {
        while (q.length) await stream.writeSSE({ data: JSON.stringify(q.shift()) });
        await Promise.race([new Promise<void>((r) => { wake = r; }), new Promise((r) => setTimeout(r, 15000))]);
        if (!q.length && !stream.aborted) await stream.writeSSE({ event: "ping", data: "{}" });
      }
    });
  });
  app.route("/api/p/:pid", p);

  const file = async (c: Context, pid: string, rel: string, granted?: string) => {
    const cfg = projects.get(pid); if (!cfg) return c.json({ error: "project" }, 404);
    try { return await serveProjectFile(c, cfg, rel, granted); }
    catch (e) { console.error(e); return c.json({ error: "cannot read file" }, 422); }
  };
  app.get(`${PAGE_PREFIX}*`, async (c): Promise<Response> => {
    const g = pageGrant(c.req.path);
    // A tab left open over a restart: back to the plain URL, which checks access and gives a new grant.
    return g ? file(c, g.pid, g.rel, g.dir) : c.redirect(withoutGrant(c.req.path), 302);
  });
  app.get("/files/:pid/*", (c) => { const pid = c.req.param("pid")!; return file(c, pid, c.req.path.slice(`/files/${pid}/`.length)); });

  pluginRoutes(app, plugins, st);

  chatRoutes(app, ctx, chat);
  importRoutes(app, ctx, importOpts);

  // built web app (optional)
  const dist = path.join(STUDIO_ROOT, "apps/web/dist");
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/files/")) return c.json({ error: "not found" }, 404);
    const dev = await fromViteDev(c.req.raw);
    if (dev) return dev;
    if (!fs.existsSync(dist)) return c.json({ error: "not found" }, 404);
    const rel = c.req.path === "/" ? "index.html" : c.req.path.slice(1);
    let r = resolveStatic(dist, rel) ?? resolveStatic(dist, "index.html");
    if (!r) return c.json({ error: "not found" }, 404);
    return serveFile(c, r);
  });
  return { app, ctx };
}

/** A project that cannot open: its adapter comes from a plugin that is missing, disabled or broken. */
function waitingInfo(cfg: ProjectConfig, plugins: PluginHost): ProjectInfo {
  const { adapterConfig: _a, dataDir: _d, skills: _s, file: _f, kinds, ...rest } = cfg;
  const broken = plugins.failed().map((p) => p.id);
  return { ...rest, kinds: kinds.map(({ match: _m, ...k }) => k), counts: {}, unavailableWhy: "adapter",
    unavailable: `adapter "${cfg.adapter}" is not added by any running plugin${broken.length ? ` (plugins with errors: ${broken.join(", ")})` : ""}` };
}

/** Vite dev server (apps/web `pnpm dev`, port 5320). While it runs, this server hands the UI to it so 8790 and the tunnel get hot reload; otherwise the built dist. */
export const VITE_DEV = process.env.NODE_ENV === "production" || process.env.WEB_DEV === "0" ? undefined : new URL(process.env.WEB_DEV_URL || "http://127.0.0.1:5320");

async function fromViteDev(req: Request): Promise<Response | undefined> {
  if (!VITE_DEV) return undefined;
  const u = new URL(req.url);
  const headers = new Headers(req.headers);
  for (const h of ["host", "accept-encoding", "connection"]) headers.delete(h);
  try {
    if (!/^\/(?!\/)/.test(u.pathname) || u.pathname.includes("\\")) return undefined;
    const target = new URL(VITE_DEV.href); // pinned origin: never resolve the request path as a URL reference
    target.pathname = u.pathname; target.search = u.search;
    if (target.origin !== VITE_DEV.origin) return undefined;
    const r = await fetch(target, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
    const out = new Headers(r.headers);
    for (const h of ["content-encoding", "content-length", "transfer-encoding", "connection"]) out.delete(h);
    return new Response(r.body, { status: r.status, headers: out });
  } catch { return undefined; } // vite not running: serve dist
}

function resolveStatic(dist: string, rel: string): string | undefined {
  const f = path.resolve(dist, rel);
  if (!f.startsWith(dist + path.sep) && f !== dist) return undefined;
  try { return fs.statSync(f).isFile() ? f : undefined; } catch { return undefined; }
}
