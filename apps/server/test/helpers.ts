import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.ts";
import { loadProjects } from "../src/config.ts";
import { audioPickIds, conceptRef, uiOnScreen, type OnScreen } from "../../../packages/schema/src/redo.ts";

/**
 * An approval as the page sends it: with the `files` and `rev` of what it shows. `get` reads a path below /api/p/<project>.
 * A body that has a `rev`, approves nothing or names what does not exist stays as it is.
 */
export async function asPage(get: (path: string) => Promise<any>, path: string, body: any): Promise<any> {
  const ui = async (id: string, version?: string) => { const c = (await get("/ui")).components.find((x: any) => x.id === id || x.members?.includes(id)); return c && { it: c, now: uiOnScreen(c, version ?? c.pick) }; };
  const audio = async (id: string, ref?: string) => { const a = (await get("/audio")).find((x: any) => x.id === id); const t = a?.takes[audioPickIds(a).indexOf(ref ?? a.pick)]; return a && { it: a, now: t && { files: [t.path], rev: t.rev } }; };
  if (path === "/org/apply") {
    const ops = await Promise.all((body?.ops ?? []).map(async (o: any) => {
      if (o.op !== "status" || o.state !== "approved") return o;
      const on: Record<string, object> = {};
      for (const id of o.ids) { const s = o.on?.[id]; const x = s && "rev" in s ? undefined : await (o.domain === "ui" ? ui : audio)(id, s?.version ?? body.ops.find((p: any) => p.op === "pick")?.candidate); on[id] = { ...x?.now, ...s }; }
      return { ...o, on };
    }));
    return { ...body, ops };
  }
  const [, area, id, sub] = /^\/(entities|audio|ui|maps)\/(.+)\/(status)$/.exec(path) ?? [];
  if (!sub || body?.state !== "approved" || "rev" in body) return body;
  const name = decodeURIComponent(id); let x: { it: any; now?: OnScreen } | undefined;
  if (area === "ui") x = await ui(name, body.version);
  else if (area === "maps") { const m = (await get("/maps")).find((y: any) => y.id === name); x = m && { it: m, now: { files: m.files, rev: m.rev } }; }
  else if (area === "audio") x = await audio(name, body.pick || body.version);
  else {
    const d = await get(`/entities/${id}`); if (!d?.slots) return body;
    if (body.target === "concept") { const p = d.concept.pick; const o = conceptRef(d.concept.rounds, body.version ?? (p && `${p.roundId ?? `r${p.round}`}/${p.key}`) ?? "")?.option; x = { it: d.concept, now: o && { files: [o.path], rev: o.rev! } }; }
    else { const s = d.slots.find((y: any) => `slot:${y.id}` === body.target); const v = s?.versions.find((y: any) => y.id === (body.version ?? s.pick)); x = s && { it: s, now: v && { files: v.files, rev: v.rev } }; }
  }
  return !x?.now || (x.it.state === "approved" && !body.version && !body.pick && !body.files) ? body : { ...x.now, ...body };
}

export function testApp(chat?: import("../src/chat/backend.ts").ChatBackend, existingTmp?: string) {
  const tmp = existingTmp ?? fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-test-"));
  // the bundled demo only: games registered on this machine (.data/projects) must not change the fixtures
  const projects = loadProjects(path.join(tmp, "no-registry"));
  for (const p of projects.values()) p.dataDir = path.join(tmp, p.id);
  const { app, ctx } = createApp(projects, chat);
  const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; text: string; res: Response }> => {
    const [, base, path] = /^(\/api\/p\/[^/]+)(\/.*)$/.exec(url) ?? [];
    if (method === "POST" && path) body = await asPage(async (p) => (await call("GET", base + p)).json, path, body);
    const res = await app.request(`http://localhost:8790${url}`, {
      method, headers: { host: "localhost:8790", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json, text, res };
  };
  return { app, ctx, call, tmp, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

/** A second app instance over the same data dir: simulates a server restart. */
export const testAppOn = (t: { tmp: string }, chat?: import("../src/chat/backend.ts").ChatBackend) => testApp(chat, t.tmp);

/** Text with Windows paths written the way the expectations are. */
export const slashes = (s: string) => s.replaceAll("\\", "/");
