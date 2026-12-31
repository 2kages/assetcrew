import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { audioPickIds, conceptRef, uiOnScreen } from "../../../../packages/schema/src/redo";
import { onScreen } from "../components/Review";
import { Demo, NeedsInstall, AGENTS, PROVIDERS, STORE_KEY, type Snapshot } from "../fixtures/demo/handler";

/** The online demo against the real server: same reads, same rules for every review decision. */
const script = pathToFileURL(join(__dirname, "../../../../scripts/build-demo.mjs")).href;
interface Build { startServer(): Promise<Server>; takeSnapshot(s: Server, repo?: string): Promise<Snapshot>; scrub(v: unknown, tmp: string): unknown; fileUrls(v: unknown): Set<string>; readGames(file: string): { file: string; game: object }[] }
interface Server { url: string; tmp: string; stop(): Promise<void> }
let build: Build; let server: Server; let snap: Snapshot;
beforeAll(async () => {
  build = (await import(/* @vite-ignore */ script)) as Build;
  server = await build.startServer();
  snap = await build.takeSnapshot(server, "https://github.com/example/studio");
}, 90_000);
afterAll(() => server?.stop());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

const P = "/api/p/lanternwood";
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(server.url + path, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { ok: r.ok, data: build.scrub(await r.json(), server.tmp) };
};
const storage = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
const READS = () => ["/api/projects", ...["overview", "entities", "entities?archived=true", "entities?archived=all", "entities?kind=enemy", "audio", "maps", "ui", "design", "org/suggest", "org/suggest?domain=ui"].map((x) => `${P}/${x}`),
  ...snap.projects[0].entities.map((e) => `${P}/entities/${e.id}`)];
async function sameReads(demo: Demo) {
  for (const p of READS()) expect(JSON.parse(JSON.stringify(demo.handle("GET", p))), p).toEqual((await call("GET", p)).data);
}

describe("online demo", () => {
  it("takes a list of games made with the studio: pictures beside the list and https links only", () => {
    const dir = mkdtempSync(join(tmpdir(), "assetcrew-games-")); const list = join(dir, "games.json"); writeFileSync(join(dir, "a.webp"), "x");
    const game = { name: "Moss", text: { en: "A game." }, image: "a.webp", links: [{ label: { en: "Play" }, url: "https://example.com/" }] };
    const read = (g: object) => { writeFileSync(list, JSON.stringify([g])); return build.readGames(list); };
    try {
      expect(read({ ...game, note: "internal" })[0].game).toEqual({ ...game, image: "games/a.webp" }); // nothing else gets published
      for (const bad of [{ image: "../a.webp" }, { image: "b.webp" }, { links: [{ label: { en: "x" }, url: "javascript:alert(1)" }] }, { text: {} }, { name: "" }]) expect(() => read({ ...game, ...bad }), JSON.stringify(bad)).toThrow("--games");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("answers reads like the server, before and after review decisions", async () => {
    const store = storage(); const demo = new Demo(snap, store);
    await sameReads(demo);
    const e = `${P}/entities`, org = (...ops: object[]) => ["POST", `${P}/org/apply`, { ops }] as const;
    // what the server refuses is marked: a rule both sides lost must not pass as "same"
    const refused = (...w: [string, string, unknown?]) => { no.add(w); return w; }; const no = new Set<unknown>();
    // what the page shows of a version: an approval sends it back
    const { details, audio, ui, maps } = snap.projects[0];
    const files = (id: string, cand?: string) => uiOnScreen(ui.components.find((c) => c.id === id)!, cand);
    const slot = (id: string, s: string, v: string) => onScreen(details[id].slots.find((x) => x.id === s)!.versions.find((x) => x.id === v));
    const option = (id: string, ref: string) => onScreen(conceptRef(details[id].concept.rounds, ref)!.option); const take = (id: string, ref: string) => { const a = audio.find((x) => x.id === id)!; return onScreen(a.takes[audioPickIds(a).indexOf(ref)]); };
    const writes: (readonly [string, string, unknown?])[] = [
      ["POST", `${e}/thornhound/slots/walk/pick`, { version: "v02" }],
      ["POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", ...slot("thornhound", "walk", "v02") }], // closes the redo note
      refused("POST", `${e}/thornhound/status`, { target: "slot:nope", state: "approved" }),
      refused("POST", `${e}/thornhound/status`, { target: "slot:walk" }), // no state, no note
      ["POST", `${e}/thornhound/status`, { target: "slot:walk", note: "paws are fine" }], // the note alone
      ["POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved" }], // approved already
      ["POST", `${e}/thornhound/slots/walk/pick`, { version: "v01" }],
      refused("POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", note: "from a page loaded before" }),
      ["POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", version: "v02", note: "this one", ...slot("thornhound", "walk", "v02") }],
      refused("POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", version: "v02" }), // does not say what was on screen
      refused("POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", version: "v01", ...slot("thornhound", "walk", "v02") }), // another version was
      refused("POST", `${e}/thornhound/status`, { target: "slot:walk", state: "approved", version: "v77" }),
      refused("POST", `${e}/fennick/status`, { target: "concept", state: "approved", version: "r1" }), // a round, not an option
      ["POST", `${e}/fennick/status`, { target: "concept", state: "approved", version: "r1/A", ...option("fennick", "r1/A") }],
      refused("POST", `${e}/fennick/status`, { target: "concept", state: "approved", version: "r1/B", ...option("fennick", "r1/B"), rev: "older" }), // overwritten since
      ["POST", `${e}/fennick/status`, { target: "concept", note: "scarf" }],
      ["POST", `${e}/thornhound/concept/pick`, { round: 1, roundId: "r1", key: "A" }],
      refused("POST", `${e}/thornhound/concept/pick`, { round: 9, key: "A" }),
      ["POST", `${e}/wren/status`, { target: "concept", state: "redo", note: "bigger hat" }],
      ["POST", `${e}/bramble/concept/pick`, { clear: true }],
      ["DELETE", `${e}/fennick`],
      ["DELETE", `${e}/gloamling`],
      ["POST", `${e}/gloamling/restore`],
      ["POST", e, { id: "moth", kind: "enemy", names: { en: "Moth" }, group: "The Gloam" }],
      ["POST", `${e}/moth/slots`, { id: "fly", names: { en: "Fly" }, directions: [], loop: true }],
      ["DELETE", `${e}/moth/slots/death`],
      refused("POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "approved" }), // three candidates, none picked
      org({ op: "pick", id: "icon/moonstone", candidate: "teal" }),
      refused("POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "approved" }), // the files are not named
      ["POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "approved", ...files("icon/moonstone", "teal") }],
      ["POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { note: "cooler" }],
      refused("POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "approved", version: "teal", ...files("icon/moonstone", "teal"), files: ["asset-studio/ui/icon/other.png"] }),
      refused("POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "approved", version: "nope" }),
      ["POST", `${P}/ui/${encodeURIComponent("button/primary")}/status`, { state: "approved", ...files("button/primary") }],
      refused("POST", `${P}/ui/${encodeURIComponent("icon/wave")}/status`, { state: "approved", note: "from a page loaded before" }),
      org({ op: "pick", id: "icon/moonstone", candidate: "original" }), // back to review
      ["POST", `${P}/design/layout/status`, { state: "approved" }],
      ["POST", `${P}/maps/gloam-marsh/status`, { state: "redo", note: "darker water", ...onScreen(maps.find((m) => m.id === "gloam-marsh")) }],
      ["POST", `${P}/maps/gloam-marsh/status`, { state: "redo", addNote: "no bridge" }],
      refused("POST", `${P}/maps/gloam-marsh/status`, { state: "approved" }), // the file is not named
      refused("POST", `${P}/maps/gloam-marsh/status`, { state: "redo", rev: "older" }),
      refused("POST", `${P}/maps/gloam-marsh/status`, { state: "redo", version: "v02" }),
      ["POST", `${P}/maps/gloam-marsh/status`, { state: "approved", ...onScreen(maps.find((m) => m.id === "gloam-marsh")) }],
      ["POST", `${P}/maps/gloam-marsh/status`, { note: "lanterns are right" }],
      ["POST", `${P}/maps/mossbridge-hollow/status`, { state: "pending" }],
      refused("POST", `${P}/maps/nowhere/status`, { state: "pending" }),
      refused("POST", `${P}/audio/gloam-death/status`, { state: "approved" }), // no take chosen
      ["POST", `${P}/audio/gloam-death/status`, { state: "approved", pick: "v01:A", ...take("gloam-death", "v01:A") }],
      ["POST", `${P}/audio/gloam-death/status`, { note: "short" }],
      ["POST", `${P}/design/layout/status`, { note: "4:3 too" }],
      ["POST", `${P}/audio/gloam-battle/status`, { state: "pending", pick: "v02:A" }], // another take chosen on the audio page
      refused("POST", `${P}/audio/arrow-shot/status`, { state: "pending", pick: "v99:Z" }),
      ["DELETE", `${P}/audio/ui-click`],
      ["POST", `${P}/audio`, { id: "rain", kind: "sound", names: { en: "Rain" } }],
      org({ op: "classify", domain: "entity", ids: ["wren", "nobody"], addTags: ["Mood:Cozy"], removeTags: ["role:caster"], category: "Main Cast" }),
      org({ op: "classify", domain: "ui", ids: ["icon/wave"], category: "component" }, { op: "classify", domain: "audio", ids: ["gloam-battle"], feature: null, tags: [] }),
      org({ op: "status", domain: "audio", ids: ["firefly-swarm", "lanternwood-theme"], state: "approved" }), // one has no pick
      org({ op: "status", domain: "audio", ids: ["firefly-swarm", "gloam-battle"], state: "approved", on: { "gloam-battle": { version: "v01:A", ...take("gloam-battle", "v01:A") }, "firefly-swarm": { version: "v88:A" } } }),
      org({ op: "status", domain: "audio", ids: ["gloam-battle"], state: "approved", on: { "gloam-battle": { version: "v02:A", ...take("gloam-battle", "v01:A") } } }), // another take was on screen
      org({ op: "status", domain: "ui", ids: ["icon/ember"], state: "approved", on: { "icon/ember": { files: [], rev: "" } } }),
      org({ op: "archive", domain: "ui", ids: ["panel/frame"] }, { op: "dismiss", ids: ["classify:audio:gloam-death"] }),
    ];
    for (const w of writes) {
      const [method, path, body] = w;
      const real = await call(method, path, body); expect(real.ok, `server: ${method} ${path}`).toBe(!no.has(w)); let mine: unknown; let ok = true;
      try { mine = JSON.parse(JSON.stringify(demo.handle(method, path, body))); } catch { ok = false; }
      expect(ok, `${method} ${path} ${JSON.stringify(body)}`).toBe(real.ok);
      if (ok) expect(mine, path).toEqual(real.data);
    }
    await sameReads(demo);
    expect((demo.handle("GET", `${P}/entities/wren`) as { tags: string[] }).tags).toEqual(["mood:cozy"]);
    const events = (await call("GET", `${P}/history?entity=thornhound`)).data as { action: string; detail: unknown }[];
    expect((demo.handle("GET", `${P}/history?entity=thornhound`) as typeof events).map((x) => [x.action, x.detail])).toEqual(events.map((x) => [x.action, x.detail]));

    await sameReads(new Demo(snap, store)); // a reload keeps the decisions
    demo.reset();
    expect([demo.changed, store.m.size, new Demo(snap, store).changed]).toEqual([false, 0, false]);
    expect(demo.handle("GET", `${P}/entities`)).toEqual(snap.projects[0].entities.filter((x) => !x.archived));
  }, 60_000);

  it("drops decisions made on another snapshot and works without storage", () => {
    const store = storage(); store.m.set(STORE_KEY, JSON.stringify({ hash: "older", log: [{ at: "", method: "DELETE", path: `${P}/entities/wren` }] }));
    expect(new Demo(snap, store).changed).toBe(false);
    const full = { ...storage(), setItem: () => { throw new Error("quota"); } };
    const demo = new Demo(snap, full); demo.handle("DELETE", `${P}/entities/wren`);
    expect((demo.handle("GET", `${P}/entities`) as { id: string }[]).some((x) => x.id === "wren")).toBe(false);
  });

  it("the snapshot has no path or account of this machine, and every file it names is served", async () => {
    expect(JSON.stringify(snap)).not.toMatch(/\/(?:Users|home|tmp|private)\/|[A-Z]:\\\\/);
    expect(PROVIDERS.map((p) => p.id)).toEqual(["claude", "codex", "antigravity"]);
    expect(AGENTS.clis.some((c) => c.path || c.custom || c.checkedAt)).toBe(false);
    const urls = [...build.fileUrls(snap)]; expect(urls.length).toBeGreaterThan(100);
    const bad = (await Promise.all(urls.map(async (u) => [u, (await fetch(server.url + u, { method: "HEAD" })).status]))).filter(([, s]) => s !== 200);
    expect(bad).toEqual([]);
  }, 60_000);

  it("the app asks no server: one snapshot request, no event stream; what needs a server says install", async () => {
    vi.stubEnv("MODE", "demo");
    const store = storage(); const asked: string[] = [];
    vi.stubGlobal("location", { href: "https://example.org/some/repo/index.html#/p/x", reload() {} });
    vi.stubGlobal("localStorage", store);
    vi.stubGlobal("EventSource", class { constructor() { throw new Error("event stream opened"); } });
    vi.stubGlobal("fetch", async (u: string) => { asked.push(u); return new Response(JSON.stringify(snap)); });
    const { api, openStream, uploadChatFile, watchProject } = await import("../api/client");
    const { useDemo } = await import("../fixtures/demo");
    for (const p of [...READS(), "/api/plugins", "/api/tools", "/api/plugin-host/dirs", "/api/plugin-host/image-tools/logs", "/api/chat/providers", "/api/chat/agents", "/api/chat/status", "/api/chat/sessions?project=lanternwood", ...["tools", "skills", "history?entity=wren"].map((x) => `${P}/${x}`)]) await api.get(p);
    expect((await api.get<{ thumb: string }[]>(`${P}/entities`))[0].thumb).toMatch(/^\/some\/repo\/files\/lanternwood\//);
    watchProject("lanternwood")(); openStream("s", () => {}, () => {})();
    await expect(api.post("/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "slot", id: "wren", slot: "attack", label: "Wren attack" }] })).resolves.toMatchObject({ text: expect.stringContaining("state: redo") });
    const needs: [string, () => Promise<unknown>][] = [["chat", () => api.post("/api/chat/sessions", {})], ["upload", () => uploadChatFile("lanternwood", {} as File)], ["tool", () => api.post(`${P}/tools/image-tools/webp/run`, {})],
      ["import", () => api.post("/api/import/scan", { root: "x" })], ["folders", () => api.get("/api/import/dirs?path=~")], ["plugin", () => api.post("/api/plugin-host/image-tools/enabled", { enabled: false })], ["settings", () => api.put("/api/plugin-host/image-tools/settings", {})],
      ["agent CLI", () => api.put("/api/chat/agents/codex", { enabled: false })], ["agent check", () => api.post("/api/chat/agents/codex/check")],
      ["edit", () => api.post(`${P}/entities/wren/edits`, {})], ["brief", () => api.post(`${P}/design/brief`, {})], ["merge", () => api.post(`${P}/org/apply`, { ops: [{ op: "merge", ids: ["icon/wave"], into: "icon/ember" }] })]];
    for (const [name, run] of needs) await expect(run(), name).rejects.toThrow("github.com/example/studio");
    expect(useDemo.getState()).toMatchObject({ changed: false, repo: "https://github.com/example/studio" });
    expect(useDemo.getState().asked).toBeGreaterThan(0);
    expect(asked).toEqual(["/some/repo/snapshot.json"]);
    expect(new NeedsInstall()).toBeInstanceOf(Error);
  });
});
