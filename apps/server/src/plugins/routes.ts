// HTTP routes of the plugin system (docs/contract.md "Plugins").
import type { Hono } from "hono";
import type { RouteContext } from "../../../../packages/plugin-sdk/src/types.ts";
import { PLUGIN_TOKEN_HEADER, hasPluginToken, isLocal, pluginToken } from "../auth.ts";
import { HttpError, type Studio } from "../studio.ts";
import type { PluginHost } from "./host.ts";
import { listTools, runTool } from "./tools.ts";

const asHttp = (e: any) => (e instanceof HttpError ? e : new HttpError(e?.status ?? 500, e?.message ?? String(e)));

export function pluginRoutes(app: Hono, host: PluginHost, st: (pid: string) => Studio) {
  const body = async (c: any) => { try { return await c.req.json(); } catch { throw new HttpError(400, "invalid JSON body"); } };
  const wrap = async <T>(f: () => Promise<T> | T) => { try { return await f(); } catch (e) { throw asHttp(e); } };
  const one = (id: string) => { const p = host.get(id); if (!p) throw new HttpError(404, `plugin ${id}`); return p; };

  // ---- management -------------------------------------------------------------------
  // Every change to the plugin set (folders, enable, reload, settings incl. secrets) runs or reconfigures code:
  // local requests only, with the token a page of another origin cannot read. Remote (key cookie) clients can read the
  // list and run tools, not change plugins.
  app.use("/api/plugin-host/*", async (c, next) => {
    if (c.req.method !== "GET" && !isLocal(c)) return c.json({ error: "plugins can only be changed from this computer" }, 403);
    if (c.req.method !== "GET" && !hasPluginToken(c)) return c.json({ error: `plugin changes need the ${PLUGIN_TOKEN_HEADER} header (GET /api/plugin-token)` }, 403);
    return next();
  });
  app.get("/api/plugin-token", (c) => {
    if (!isLocal(c)) return c.json({ error: "plugins can only be changed from this computer" }, 403);
    c.header("Cache-Control", "no-store");
    return c.json({ token: pluginToken() });
  });
  app.get("/api/plugins", (c) => c.json(host.list()));
  app.get("/api/plugin-host/dirs", (c) => c.json(host.dirsInfo()));
  app.post("/api/plugin-host/dirs", async (c) => {
    const b = await body(c);
    const added = await wrap(() => host.addDir(String(b?.dir ?? ""), { allowInGame: b?.allowInGame === true }));
    return c.json({ added: added.map((p) => host.info(p)), dirs: host.dirsInfo() });
  });
  app.delete("/api/plugin-host/dirs", async (c) => {
    const b = await body(c);
    await wrap(() => host.removeDir(String(b?.dir ?? "")));
    return c.json(host.dirsInfo());
  });
  app.get("/api/plugin-host/:id", (c) => c.json(host.info(one(c.req.param("id")))));
  app.post("/api/plugin-host/:id/enabled", async (c) => {
    const b = await body(c);
    if (typeof b?.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
    return c.json(host.info(await wrap(() => host.setEnabled(c.req.param("id"), b.enabled))));
  });
  app.post("/api/plugin-host/:id/reload", async (c) => c.json(host.info(await wrap(() => host.reload(c.req.param("id"))))));
  app.get("/api/plugin-host/:id/logs", (c) => c.json(one(c.req.param("id")).logs));
  app.get("/api/plugin-host/:id/settings", (c) => c.json(host.settingsInfo(one(c.req.param("id")))));
  app.put("/api/plugin-host/:id/settings", async (c) => {
    const b = await body(c);
    return c.json(wrapSync(() => host.setSettings(c.req.param("id"), b?.values)));
  });

  // ---- tools ------------------------------------------------------------------------
  app.get("/api/tools", async (c) => c.json(await listTools(host)));
  app.get("/api/p/:pid/tools", async (c) => { st(c.req.param("pid")); return c.json(await listTools(host)); });
  app.post("/api/p/:pid/tools/:plugin/:tool/run", async (c) => {
    const s = st(c.req.param("pid"));
    return c.json(await runTool(host, s, c.req.param("plugin"), c.req.param("tool"), await body(c)));
  });

  // ---- routes added by plugins: /api/plugins/<id>/<path> -------------------------------
  app.all("/api/plugins/:id/*", async (c) => {
    const p = host.running().find((x) => x.id === c.req.param("id"));
    if (!p) return c.json({ error: host.get(c.req.param("id")) ? `plugin ${c.req.param("id")} is not running` : `plugin ${c.req.param("id")}` }, 404);
    const sub = c.req.path.slice(`/api/plugins/${p.id}`.length) || "/";
    for (const r of p.routes) {
      if (r.method !== c.req.method) continue;
      const params = match(r.path, sub); if (!params) continue;
      const ctx: RouteContext = {
        req: { raw: c.req.raw, method: c.req.method, url: c.req.url, path: sub, param: (n) => params[n], query: (n) => c.req.query(n), header: (n) => c.req.header(n), json: () => c.req.json() },
        json: (d, status) => c.json(d as any, (status ?? 200) as any), text: (t, status) => c.text(t, (status ?? 200) as any),
      };
      try { return await r.handler(ctx); }
      catch (e) { host.log(p, "error", `${r.method} ${r.path}: ${(e as Error)?.message ?? e}`); throw asHttp(e); }
    }
    return c.json({ error: `no route ${c.req.method} ${sub} in plugin ${p.id}` }, 404);
  });
}

function wrapSync<T>(f: () => T): T { try { return f(); } catch (e) { throw asHttp(e); } }

/** "/runs/:id" against "/runs/abc" → { id: "abc" }; segments are decoded. */
export function match(pattern: string, p: string): Record<string, string> | undefined {
  const a = pattern.split("/").filter(Boolean), b = p.split("/").filter(Boolean);
  if (a.at(-1) === "*") { if (b.length < a.length - 1) return undefined; }
  else if (a.length !== b.length) return undefined;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "*") { out["*"] = b.slice(i).map(safeDecode).join("/"); break; }
    if (a[i].startsWith(":")) out[a[i].slice(1)] = safeDecode(b[i]);
    else if (a[i] !== b[i]) return undefined;
  }
  return out;
}
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
