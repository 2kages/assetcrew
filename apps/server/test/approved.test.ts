import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadProjects } from "../src/config.ts";
import { asPage } from "./helpers.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-approved-")));
const root = path.join(tmp, "game");
const put = (rel: string, data: string | Buffer = PNG) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
put("asset-studio/entities/lyra/entity.json", JSON.stringify({ kind: "hero", names: { en: "Lyra" } }));
put("asset-studio/entities/lyra/concept/r1/A.png"); put("asset-studio/entities/lyra/concept/r1/B.png");
put("asset-studio/entities/lyra/anim/idle/v01/0001.png"); put("asset-studio/entities/lyra/anim/idle/v01/0002.png");
put("asset-studio/entities/lyra/anim/idle/v01/meta.json", JSON.stringify({ fps: 8, anchor: [0.5, 0.9], loop: false }));
put("asset-studio/entities/lyra/anim/walk/v01/0001.png");
put("asset-studio/audio/sound/hit/v01/a.ogg", "x"); put("asset-studio/audio/sound/hit/v02/b.ogg", "x");
put("asset-studio/ui/buttons/play.png");

const { app } = createApp(loadProjects(path.join(tmp, "empty")), undefined, { registryDir: path.join(tmp, "registry"), sandboxDir: path.join(tmp, "sandbox"), dataRoot: path.join(tmp, "data") });
const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: any }> => {
  const [, base, below] = /^(\/api\/p\/[^/]+)(\/.*)$/.exec(url) ?? [];
  if (method === "POST" && below) body = await asPage(async (p) => (await call("GET", base + p)).json, below, body);
  const res = await app.request(`http://localhost:8790${url}`, { method, headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => undefined) as any };
};
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("approved manifest", () => {
  it("lists only approved picks, with absolute paths", async () => {
    expect((await call("POST", "/api/import", { root, id: "g" })).status).toBe(201);
    let m = (await call("GET", "/api/p/g/approved")).json;
    expect(m.items).toEqual([]);
    expect(m.notApproved).toMatchObject({ concept: 1, anim: 2, audio: 1, ui: 1 });

    // picking alone does not approve
    await call("POST", "/api/p/g/entities/lyra/concept/pick", { roundId: "r1", key: "B" });
    expect((await call("GET", "/api/p/g/approved")).json.items).toEqual([]);
    await call("POST", "/api/p/g/entities/lyra/status", { target: "concept", state: "approved" });
    await call("POST", "/api/p/g/entities/lyra/status", { target: "slot:idle", state: "approved", version: "v01" });
    await call("POST", "/api/p/g/audio/hit/status", { state: "approved", pick: "v02:b" });
    await call("POST", "/api/p/g/ui/buttons%2Fplay/status", { state: "approved", files: ["asset-studio/ui/buttons/play.png"] });

    m = (await call("GET", "/api/p/g/approved")).json;
    const by = (t: string) => m.items.find((x: any) => x.type === t);
    expect(by("concept")).toMatchObject({ id: "lyra", pick: "r1/B", files: [path.join(root, "asset-studio/entities/lyra/concept/r1/B.png")] });
    expect(by("anim")).toMatchObject({ id: "lyra", slot: "idle", pick: "v01", media: "frames", fps: 8, anchor: [0.5, 0.9], loop: false }); // meta.json wins over the kind
    expect(by("anim").files).toHaveLength(2);
    expect(by("audio")).toMatchObject({ id: "hit", pick: "v02:b", files: [path.join(root, "asset-studio/audio/sound/hit/v02/b.ogg")] });
    expect(by("ui")).toMatchObject({ id: "buttons/play", files: [path.join(root, "asset-studio/ui/buttons/play.png")] });
    expect(m.notApproved).toMatchObject({ anim: 1 }); // walk still pending
    for (const it of m.items) for (const f of it.files) expect(fs.existsSync(f)).toBe(true);
  });

  it("an approved studio edit resolves into the studio data dir", async () => {
    const png = `data:image/png;base64,${PNG.toString("base64")}`;
    const d = (await call("POST", "/api/p/g/entities/lyra/edits", { target: "concept", base: "asset-studio/entities/lyra/concept/r1/B.png", png })).json;
    const r = d.concept.rounds.at(-1);
    await call("POST", "/api/p/g/entities/lyra/concept/pick", { roundId: r.id, key: r.options[0].key });
    await call("POST", "/api/p/g/entities/lyra/status", { target: "concept", state: "approved" });
    const c = (await call("GET", "/api/p/g/approved")).json.items.find((x: any) => x.type === "concept");
    expect(c.paths[0]).toMatch(/^~overlay\//);
    expect(c.files[0].startsWith(path.join(tmp, "data", "g"))).toBe(true);
    expect(fs.existsSync(c.files[0])).toBe(true);
  });
});

describe("sync in: files written after the import show up", () => {
  it("a new concept round and a new sound take appear without a restart", async () => {
    put("asset-studio/entities/lyra/concept/r2/A.png");
    put("asset-studio/audio/sound/hit/v03/c.ogg", "x");
    put("asset-studio/entities/mira/entity.json", JSON.stringify({ kind: "hero", names: { en: "Mira" } }));
    put("asset-studio/entities/mira/concept/r1/A.png");
    await new Promise((r) => setTimeout(r, 3100)); // native catalog cache
    const d = (await call("GET", "/api/p/g/entities/lyra")).json;
    expect(d.concept.rounds.map((r: any) => r.id)).toContain("r2");
    const hit = (await call("GET", "/api/p/g/audio")).json.find((a: any) => a.id === "hit");
    expect(hit.takes.map((t: any) => t.path)).toContain("asset-studio/audio/sound/hit/v03/c.ogg");
    expect((await call("GET", "/api/p/g/entities")).json.find((e: any) => e.id === "mira")?.stages.concept).toBe("pending");
  });
  it("an approved UI part made in the studio design folder resolves to an absolute file", async () => {
    const f = path.join(tmp, "data", "sandbox", "g", "design", "ui", "panels", "shop", "default.png");
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, PNG);
    await call("POST", "/api/p/g/ui/panels%2Fshop/status", { state: "approved", files: ["~design/ui/panels/shop/default.png"] });
    const u = (await call("GET", "/api/p/g/approved")).json.items.find((x: any) => x.id === "panels/shop");
    expect(u.paths[0]).toBe("~design/ui/panels/shop/default.png");
    expect(u.files).toEqual([f]);
  });
});

describe("chat sandbox guide", async () => {
  const { writeSandboxGuide } = await import("../src/chat/routes.ts");
  it("a guide written before the rename is the studio's own: it gets the new text", () => {
    const dir = path.join(tmp, "sb-old"); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), "<!-- generated by Asset Studio: edits are overwritten -->\nrun the old command\n");
    writeSandboxGuide(dir, { id: "g", root: "/x/game", adapter: "native" });
    const c = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    expect(c).toMatch(/^<!-- generated by AssetCrew/); expect(c).not.toContain("the old command");
  });
  it("writes CLAUDE.md / AGENTS.md, refreshes its own, keeps hand-written ones", () => {
    const dir = path.join(tmp, "sb"); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# mine\n");
    writeSandboxGuide(dir, { id: "g", root: "/x/game", adapter: "native" });
    const c = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    expect(c).toContain("/x/game"); expect(c).toContain("assetcrew");
    expect(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe("# mine\n");
    writeSandboxGuide(dir, { id: "g", root: "/y/game", adapter: "native" });
    expect(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8")).toContain("/y/game");
    writeSandboxGuide(dir, { id: "g", root: "/y/game", adapter: "some-code-adapter" });
    const k = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    expect(k).toContain("game's own pipeline"); expect(k).not.toContain("layout paths");
  });
});
