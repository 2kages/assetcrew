import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ChatAttachment, ChatItem, MentionRef } from "../../../../packages/schema/src/index.ts";
import type { AppCtx } from "../app.ts";
import { HttpError, type Studio } from "../studio.ts";
import { PLUGIN_TOKEN_HEADER, hasPluginToken, isLocal } from "../auth.ts";
import { serveFile } from "../files.ts";
import { DATA_DIR, HOME, STUDIO_ROOT, now } from "../util.ts";
import type { PluginHost } from "../plugins/host.ts";
import { ChatUnavailable, type ChatBackend } from "./backend.ts";
import { AGENTS, agentOf, allowedModes } from "./agents.ts";
import { MentionError, resolveMentions } from "./mentions.ts";
import { AgentSettingError } from "./cliAgents.ts";
import { MultiBackend } from "./multi.ts";
import { MAX_UPLOAD_BYTES, UploadError, attachmentContext, loadAttachments, saveUpload } from "./uploads.ts";

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/; // never starts with "-": it is passed as a positional CLI argument
const CHAT_IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const BEHAVIORS = ["queue", "steer", "interrupt"] as const;
type Sent = { sessionId: string; at: string; text: string; mentions: MentionRef[]; attachments?: ChatAttachment[]; prompt: string };

/** The agent receives `prompt` (text + context blocks); the chat shows `text` + mention chips. Remember the pairing per session. */
class SentStore {
  private file(sid: string) { return path.join(DATA_DIR, "chat", `${sid.replace(/[^a-zA-Z0-9-]/g, "")}.json`); }
  list(sid: string): Sent[] { try { return JSON.parse(fs.readFileSync(this.file(sid), "utf8")); } catch { return []; } }
  add(s: Sent) {
    const l = this.list(s.sessionId); l.push(s);
    fs.mkdirSync(path.dirname(this.file(s.sessionId)), { recursive: true });
    fs.writeFileSync(this.file(s.sessionId), JSON.stringify(l));
  }
}

export function chatRoutes(app: Hono, ctx: AppCtx, backend: ChatBackend = new MultiBackend(), scratch = ["/tmp", "/private/tmp"]) {
  const store = new SentStore();
  const body = async (c: any) => { try { return await c.req.json(); } catch { throw new HttpError(400, "invalid JSON body"); } };
  const mentionsOf = (b: any): MentionRef[] => {
    if (b?.mentions === undefined) return [];
    if (!Array.isArray(b.mentions)) throw new HttpError(400, "mentions must be an array");
    return b.mentions.map((m: any) => {
      if (!m || typeof m.project !== "string" || typeof m.type !== "string" || typeof m.id !== "string") throw new HttpError(400, "invalid mention");
      return { project: m.project, type: m.type, id: m.id, slot: m.slot, version: m.version, label: String(m.label ?? m.id) } as MentionRef;
    });
  };
  const resolve = async (text: string, mentions: MentionRef[]) => {
    try { return await resolveMentions(ctx.studios, text, mentions); }
    catch (e) { if (e instanceof MentionError) throw new HttpError(400, e.message); throw e; }
  };
  /** Mentions + attachments → the prompt the agent receives and the image files sent with it. */
  const compose = async (st: Studio, text: string, mentions: MentionRef[], rawAtts: unknown) => {
    let atts: ChatAttachment[];
    try { atts = loadAttachments(st, rawAtts); } catch (e) { if (e instanceof UploadError) throw new HttpError(400, e.message); throw e; }
    if (!text.trim() && !atts.length && !mentions.length) throw new HttpError(400, "text required");
    const r = await resolve(text, mentions);
    const a = await attachmentContext(st, atts);
    return { atts, prompt: [r.text, a.block].filter(Boolean).join("\n\n"), images: [...r.imageFiles, ...a.imageFiles] };
  };
  const backendErr = (e: any) => {
    if (e instanceof ChatUnavailable) throw new HttpError(503, e.message);
    throw new HttpError(502, `chat backend: ${String(e?.message ?? e).slice(0, 300)}`); };

  const find = async (id: string) => (backend.find ? backend.find(id) : (await backend.listSessions()).find((s) => s.id === id));
  /** Agent family, allowed modes and default mode of a provider, or undefined when the chat does not offer it. */
  const policy = (provider: string) => {
    const own = backend.policy?.(provider); if (own) return own;
    const agent = agentOf(provider); return agent ? { agent, modes: allowedModes(provider), mode: AGENTS[agent].defaults.mode } : undefined;
  };

  // B1: act only on sessions that carry label studio=<configured project>. Anything else is 404 before the backend is touched.
  app.use("/api/chat/sessions/:id/*", async (c, next) => {
    const id = c.req.param("id")!;
    if (!SESSION_ID.test(id)) throw new HttpError(400, "invalid session id");
    const s = await find(id).catch(backendErr);
    if (!s || !ctx.studios.has(s.project)) throw new HttpError(404, `session ${id}`);
    await next();
  });
  // The chat runtime is optional: when it is not installed, list nothing instead of failing; `status` says why the lists are empty.
  const absent = (e: any) => e instanceof ChatUnavailable && e.state === "missing";
  const orEmpty = <T>(p: Promise<T[]>) => p.catch((e) => (absent(e) ? [] : backendErr(e)));
  app.get("/api/chat/status", async (c) => {
    try { await backend.listProviders(); await backend.listSessions(); return c.json({ state: "ready" }); }
    catch (e: any) { return c.json({ state: absent(e) ? "missing" : "down", message: String(e?.message ?? e).slice(0, 300) }); }
  });

  // ---- Settings > Chat agents. A command here is a program that runs on this computer: like plugins, only a local request
  // with the token of the studio's own page may change it. A check only starts what is switched on already, as a message would.
  if (backend instanceof MultiBackend) {
    const { agents } = backend;
    const info = async (c: any) => c.json({ paseo: await backend.paseoState(), clis: agents.list(), canChange: isLocal(c) });
    const change = (f: (c: any) => unknown) => async (c: any) => {
      if (!isLocal(c)) return c.json({ error: "chat agents can only be changed from this computer" }, 403);
      if (!hasPluginToken(c)) return c.json({ error: `chat agent changes need the ${PLUGIN_TOKEN_HEADER} header (GET /api/plugin-token)` }, 403);
      return attempt(f)(c);
    };
    const attempt = (f: (c: any) => unknown) => async (c: any) => {
      try { await f(c); } catch (e) { if (e instanceof AgentSettingError) throw new HttpError(e.status, e.message); throw e; }
      return info(c);
    };
    const flag = (v: unknown) => { if (typeof v !== "boolean") throw new HttpError(400, "enabled must be true or false"); return v; };
    const text = (v: unknown, k: string) => { if (typeof v !== "string") throw new HttpError(400, `${k} must be a string`); return v; };
    app.get("/api/chat/agents", info);
    app.post("/api/chat/agents", change(async (c) => { const b = await body(c); agents.add(text(b?.label, "label"), text(b?.command, "command")); }));
    app.put("/api/chat/agents/paseo", change(async (c) => agents.setPaseo(flag((await body(c))?.enabled))));
    app.put("/api/chat/agents/:id", change(async (c) => {
      const b = await body(c);
      agents.set(c.req.param("id"), { ...(b?.enabled !== undefined ? { enabled: flag(b.enabled) } : {}), ...(b?.command !== undefined ? { command: text(b.command, "command") } : {}) });
    }));
    app.delete("/api/chat/agents/:id", change((c) => agents.remove(c.req.param("id"))));
    app.post("/api/chat/agents/:id/install", change((c) => agents.install(c.req.param("id"))));
    app.post("/api/chat/agents/:id/check", attempt((c) => agents.check(c.req.param("id"))));
  }

  app.get("/api/chat/providers", async (c) => c.json(await orEmpty(backend.listProviders())));
  app.get("/api/chat/sessions", async (c) => c.json(await orEmpty(backend.listSessions(c.req.query("project")))));

  app.post("/api/chat/sessions", async (c) => {
    const b = await body(c);
    const st = ctx.studios.get(String(b?.project)); if (!st) throw new HttpError(404, `project ${b?.project}`);
    if (typeof b.text !== "string") throw new HttpError(400, "text required");
    if (typeof b.provider !== "string" || typeof b.model !== "string") throw new HttpError(400, "provider and model required");
    for (const k of ["provider", "model", "thinking", "mode"]) if (b[k] !== undefined && (typeof b[k] !== "string" || b[k].startsWith("-"))) throw new HttpError(400, `invalid ${k}`);
    const rules = policy(b.provider); if (!rules) throw new HttpError(400, "this agent is not available in the chat (Settings > Chat agents)");
    // project config applies only to its own agent, run the same way: its mode/thinking ids mean something else on another one
    const its = st.cfg.paseo?.provider;
    const cfg = its && (its === b.provider || (!b.provider.startsWith("cli:") && agentOf(its) === rules.agent)) ? st.cfg.paseo : undefined;
    const mode: string | undefined = b.mode || cfg?.mode || rules.mode;
    if (mode !== undefined && !rules.modes.has(mode)) throw new HttpError(400, "mode not allowed from the studio"); // bypass / full access never
    const mentions = mentionsOf(b);
    const r = await compose(st, b.text, mentions, b.attachments);
    const cwd = path.join(DATA_DIR, "sandbox", st.cfg.id);
    fs.mkdirSync(cwd, { recursive: true });
    writeSandboxGuide(cwd, st.cfg, pluginSettings(ctx.plugins), ctx.plugins.skillDirs().map((x) => x.dir));
    const session = await backend.create({
      project: st.cfg.id, provider: b.provider, model: b.model, thinking: b.thinking ?? cfg?.thinking, mode,
      title: (b.title as string) || b.text.trim().slice(0, 60) || r.atts[0]?.name.slice(0, 60), prompt: r.prompt, images: r.images, cwd,
      // where plugin scripts find the settings file (a path, never a key: Paseo keeps env vars in a readable file)
      env: { ASSETCREW_DATA: path.dirname(ctx.plugins.settingsFile) },
    }).catch(backendErr);
    store.add({ sessionId: session.id, at: now(), text: b.text, mentions, attachments: r.atts, prompt: r.prompt });
    st.overlay.commit("chat.create", `agent:${session.id}`, undefined, { provider: b.provider, model: b.model, mentions: mentions.map((m) => m.label) });
    return c.json(session, 201);
  });

  app.post("/api/chat/sessions/:id/messages", async (c) => {
    const b = await body(c); const id = c.req.param("id")!;
    if (typeof b?.text !== "string") throw new HttpError(400, "text required");
    const behavior = b.behavior ?? "queue";
    if (!BEHAVIORS.includes(behavior)) throw new HttpError(400, "behavior must be queue|steer|interrupt");
    const mentions = mentionsOf(b);
    const s = (await find(id).catch(backendErr))!; // exists: checked by the middleware
    const r = await compose(ctx.studios.get(s.project)!, b.text, mentions, b.attachments);
    await backend.send(id, { prompt: r.prompt, images: r.images, behavior }).catch(backendErr);
    store.add({ sessionId: id, at: now(), text: b.text, mentions, attachments: r.atts, prompt: r.prompt });
    return c.json({ ok: true });
  });

  app.get("/api/chat/sessions/:id/stream", (c) => {
    const id = c.req.param("id")!; const sent = store.list(id);
    const decorate = (it: ChatItem): ChatItem => {
      if (it.type !== "user") return it;
      const hit = sent.find((s) => s.prompt === it.text);
      return hit ? { ...it, text: hit.text, mentions: hit.mentions, ...(hit.attachments?.length ? { attachments: hit.attachments } : {}) } : it;
    };
    return streamSSE(c, async (stream) => {
      const ac = new AbortController();
      stream.onAbort(() => ac.abort());
      try {
        for await (const item of backend.stream(id, ac.signal)) {
          if (stream.aborted) break;
          await stream.writeSSE({ data: JSON.stringify(decorate(item)) });
        }
      } catch (e: any) {
        await stream.writeSSE({ event: "error", data: JSON.stringify({ error: String(e?.message ?? e).slice(0, 300) }) });
      } finally { ac.abort(); }
    });
  });

  app.post("/api/chat/sessions/:id/mode", async (c) => {
    const b = await body(c); const id = c.req.param("id")!;
    const s = (await find(id).catch(backendErr))!; // exists: checked by the middleware
    if (typeof b?.mode !== "string" || !policy(s.provider)?.modes.has(b.mode)) throw new HttpError(400, "mode not allowed from the studio");
    await backend.setMode(id, b.mode).catch(backendErr);
    ctx.studios.get(s.project)?.overlay.commit("chat.mode", `agent:${id}`, undefined, { mode: b.mode });
    return c.json({ ok: true, mode: b.mode });
  });
  app.post("/api/chat/sessions/:id/stop", async (c) => { await backend.stop(c.req.param("id")!).catch(backendErr); return c.json({ ok: true }); });
  app.post("/api/chat/sessions/:id/permissions/:requestId", async (c) => {
    const b = await body(c);
    if (typeof b?.allow !== "boolean") throw new HttpError(400, "allow must be boolean");
    await backend.permit(c.req.param("id")!, c.req.param("requestId")!, b.allow).catch(backendErr);
    return c.json({ ok: true });
  });
  // Raw body upload (paste / drop / file picker): ?project=<pid>&name=<file name>, Content-Type = file type.
  app.post("/api/chat/uploads", async (c) => {
    const st = ctx.studios.get(String(c.req.query("project"))); if (!st) throw new HttpError(404, `project ${c.req.query("project")}`);
    if (Number(c.req.header("content-length") ?? 0) > MAX_UPLOAD_BYTES) throw new HttpError(413, "file too large");
    const buf = Buffer.from(await c.req.arrayBuffer());
    try { return c.json(saveUpload(st, c.req.query("name") ?? "file", c.req.header("content-type")?.split(";")[0], buf), 201); }
    catch (e) { if (e instanceof UploadError) throw new HttpError(e.message.startsWith("file larger") ? 413 : 400, e.message); throw e; }
  });
  // Images an agent shows in a message (`![x](file:///…)` or an absolute path). Raster images only, and only from
  // Paseo's attachment store, the studio data dir, the projects' own folders, or `scratch` (/tmp: agents' scratch renders).
  app.get("/api/chat/image", async (c) => {
    const raw = String(c.req.query("path") ?? "");
    let p: string; try { p = raw.startsWith("file://") ? fileURLToPath(raw) : raw; } catch { throw new HttpError(400, "bad path"); }
    // a network path (\\host\share) would make Windows log in to that host just to look at the file
    if (!path.isAbsolute(p) || /^[\\/]{2}/.test(p) || !CHAT_IMAGE.test(p)) throw new HttpError(400, "not an image path");
    let real: string; try { real = fs.realpathSync(p); } catch { throw new HttpError(404, "not found"); }
    const roots = [path.join(process.env.PASEO_HOME || path.join(HOME, ".paseo"), "paseo-attachments"), DATA_DIR, ...scratch,
      ...[...ctx.studios.values()].flatMap((st) => [st.cfg.root, st.cfg.dataDir])].map((r) => { try { return fs.realpathSync(r); } catch { return r; } });
    if (!CHAT_IMAGE.test(real) || !roots.some((r) => real.startsWith(r + path.sep))) throw new HttpError(403, "path not allowed");
    if (!fs.statSync(real).isFile()) throw new HttpError(404, "not found");
    const res = await serveFile(c, real, Number(c.req.query("w")) || undefined);
    const out = new Response(res.body, res);
    out.headers.set("X-Content-Type-Options", "nosniff");
    return out;
  });
  app.post("/api/chat/mentions/resolve", async (c) => {
    const b = await body(c);
    const r = await resolve(typeof b?.text === "string" ? b.text : "", mentionsOf(b));
    return c.json({ text: r.text, images: r.images });
  });
}

/** Settings of the running plugins that scripts read from an env var: names and the file they are saved in, never values. */
export interface GuideSettings { file: string; vars: { env: string; plugins: string[]; secret: boolean }[] }
export function pluginSettings(host: PluginHost): GuideSettings {
  const vars = new Map<string, { env: string; plugins: string[]; secret: boolean }>();
  for (const p of host.running()) for (const s of p.manifest?.settings ?? []) {
    if (!s.env) continue;
    const v = vars.get(s.env) ?? { env: s.env, plugins: [], secret: false }; vars.set(s.env, v);
    if (!v.plugins.includes(p.id)) v.plugins.push(p.id);
    v.secret ||= !!s.secret;
  }
  return { file: host.settingsFile, vars: [...vars.values()] };
}

const GUIDE_MARK = "<!-- generated by AssetCrew: edits are overwritten -->";
/** What the studio wrote before it was renamed: those guides are its own too. */
const OLD_GUIDE_MARK = "<!-- generated by Asset Studio: edits are overwritten -->";
/**
 * CLAUDE.md / AGENTS.md in the chat sandbox (the agent's cwd): where generated assets must go (docs/sync.md), and where
 * plugin scripts find their keys (names and the settings file only: a value never goes into this file). Hand-written files are left alone.
 */
export function writeSandboxGuide(dir: string, cfg: { id: string; root: string; adapter: string }, settings?: GuideSettings, skills: string[] = []) {
  const where = cfg.adapter === "native"
    ? `- Generated assets go into the game repo at the layout paths (\`assetcrew project which --project ${cfg.id}\`), a new round / version each time, never overwrite; write model, cost, prompt in round.json / meta.json.
- Check they show up: \`assetcrew entity ls --project ${cfg.id}\` (sounds, maps, UI: GET /api/p/${cfg.id}/audio | maps | ui).`
    : `- This game uses the code adapter \`${cfg.adapter}\`: generate with the game's own pipeline and skills, which write the formats the studio reads. Do not write into the game repo by hand from here; ask the person first when the pipeline must run in it.
- Check results show up: \`assetcrew entity ls --project ${cfg.id}\`.`;
  const text = `${GUIDE_MARK}
# AssetCrew chat · project \`${cfg.id}\`

This folder is scratch. Game repo: \`${cfg.root}\` (adapter \`${cfg.adapter}\`).
Follow skill \`assetcrew\` (\`${path.join(STUDIO_ROOT, "skills/assetcrew/SKILL.md")}\`; full rules: \`${path.join(STUDIO_ROOT, "docs/sync.md")}\`):
${where}
- Review state only through the server API (never edit overlay.json); the person approves.
- Design system and studio-made UI parts: \`design/\` here (docs/design-system.md).
${skills.length ? `- Skills of the studio's plugins; when a request names or fits one, read its file first: ${skills.map((d) => `\`${path.basename(d)}\` (\`${path.join(d, "SKILL.md")}\`)`).join(", ")}.\n` : ""}${settings?.vars.length ? `- Plugin settings: ${settings.vars.map((v) => `\`${v.env}\`${v.secret ? " (secret)" : ""} (${v.plugins.join(", ")})`).join(", ")}. The plugins' scripts read each from the environment, else from \`${settings.file}\` (Settings > Plugins in the studio), so run them as they are. Never print, echo or log a secret, and never copy one into a file, a prompt or a message; if a key is missing, ask the person to save it in Settings > Plugins.
` : ""}`;
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const f = path.join(dir, name);
    let cur: string | undefined; try { cur = fs.readFileSync(f, "utf8"); } catch { /* absent */ }
    if (cur === text || (cur !== undefined && !cur.startsWith(GUIDE_MARK) && !cur.startsWith(OLD_GUIDE_MARK))) continue;
    fs.writeFileSync(f, text);
  }
}
