import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadProjects, type ProjectConfig } from "../src/config.ts";
import { asPage } from "./helpers.ts";

// The redo loop on a small game: a version is sent back, a newer one answers it, for every type that has versions.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-redo-")); const root = path.join(tmp, "game"); const dataDir = path.join(tmp, "data");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (rel: string) => { const f = path.join(root, "asset-studio", rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "x"); };
const remove = (rel: string) => fs.rmSync(path.join(root, "asset-studio", rel), { recursive: true });
for (const f of ["entities/ada/concept/r1/A.png", "entities/ada/concept/r1/B.png", "entities/ada/anim/idle/v01/1.png", "entities/ada/anim/idle/v02/1.png", "entities/ada/anim/walk/v01/1.png",
  "audio/sound/hit/v01/A.ogg", "audio/sound/hit/v01/B.ogg", "ui/icon/gem.png"]) put(f);

/** A server over the files as they are now: the scan of a running one is cached for some seconds. */
function studio() {
  const demo = loadProjects(path.join(tmp, "none")).get("lanternwood")!;
  const cfg = { ...demo, id: "g", root, dataDir, file: undefined, adapterConfig: {}, kinds: [] } as ProjectConfig;
  const { app, ctx } = createApp(new Map([["g", cfg]]));
  const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: any }> => {
    if (method === "POST") body = await asPage(async (p) => (await call("GET", p)).json, url, body);
    const r = await app.request(`http://localhost/api/p/g${url}`, { method, headers: { host: "localhost", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() as any };
  };
  const get = async (url: string) => (await call("GET", url)).json;
  return {
    s: ctx.studios.get("g")!, call, get,
    slot: async (id: string) => (await get("/entities/ada")).slots.find((x: any) => x.id === id),
    status: (body: object) => call("POST", "/entities/ada/status", body),
    audio: async () => (await get("/audio"))[0], gem: async () => (await get("/ui")).components.find((c: any) => c.id === "icon/gem"),
  };
}

describe("sending back and answering", () => {
  it("slot: redo names the version on screen, stays redo until a newer one exists, then waits for review with its note", async () => {
    let g = studio();
    expect((await g.status({ target: "slot:idle", state: "redo", version: "v09" })).status).toBe(400);
    // v02 was there already: it is not an answer to what the person says about v01
    await g.status({ target: "slot:idle", state: "redo", version: "v01", note: "feet slide" });
    expect(await g.slot("idle")).toMatchObject({ state: "redo", redoOn: "v01", note: "feet slide" });
    expect((await g.slot("idle")).answeredBy).toBeUndefined();
    expect(g.s.redo()).toEqual([{ type: "anim", id: "ada", kind: expect.any(String), slot: "idle", version: "v01", note: "feet slide", path: "asset-studio/entities/ada/anim/idle/v01" }]);
    expect((await g.get("/history"))[0].detail).toEqual({ target: "slot:idle", state: "redo", note: "feet slide", version: "v01" });
    // editing the note is the same request
    await g.status({ target: "slot:idle", state: "redo", note: "feet slide a lot" });
    expect((await g.slot("idle")).redoOn).toBe("v01");

    put("entities/ada/anim/idle/v03/1.png"); g = studio();
    expect(await g.slot("idle")).toMatchObject({ state: "pending", redoOn: "v01", answeredBy: "v03", note: "feet slide a lot" });
    // the same everywhere: roll-up, filter, overview, redo list
    const sum = (await g.get("/entities"))[0]; expect(sum.stages.animation).toBe("pending");
    expect(await g.get("/entities?state=redo")).toEqual([]);
    expect((await g.get("/overview")).rows.find((r: any) => r.byStage.animation).byStage.animation).toMatchObject({ redo: 0, pending: 1 });
    expect(g.s.redo()).toEqual([]);
    expect(g.s.redo(true)).toEqual([expect.objectContaining({ slot: "idle", version: "v01", answeredBy: "v03", path: "asset-studio/entities/ada/anim/idle/v03" })]);

    // saving a note or picking the answer keeps the link to the request; approving closes both
    await g.status({ target: "slot:idle", state: "pending", note: "better?" });
    await g.call("POST", "/entities/ada/slots/idle/pick", { version: "v03" });
    expect(await g.slot("idle")).toMatchObject({ state: "pending", redoOn: "v01", answeredBy: "v03", note: "better?", pick: "v03" });
    const done = await g.status({ target: "slot:idle", state: "approved" }); const idle = done.json.slots.find((x: any) => x.id === "idle");
    expect(idle).toMatchObject({ state: "approved", note: "" }); expect(idle.redoOn).toBeUndefined(); expect(idle.answeredBy).toBeUndefined();
  });

  it("an answer can be sent back again; without a version the redo is about the pick, else the newest", async () => {
    let g = studio();
    await g.status({ target: "slot:walk", state: "redo", note: "stiff" }); expect((await g.slot("walk")).redoOn).toBe("v01");
    put("entities/ada/anim/walk/v02/1.png"); g = studio();
    expect((await g.slot("walk")).answeredBy).toBe("v02");
    await g.status({ target: "slot:walk", state: "redo", version: "v02", note: "still stiff" });
    expect(await g.slot("walk")).toMatchObject({ state: "redo", redoOn: "v02", note: "still stiff" }); expect((await g.slot("walk")).answeredBy).toBeUndefined();
    await g.status({ target: "slot:walk", state: "approved", version: "v02" });
    await g.call("POST", "/entities/ada/slots/walk/pick", { version: "v01" }); await g.status({ target: "slot:walk", state: "redo" });
    expect((await g.slot("walk")).redoOn).toBe("v01");
  });

  it("a studio edit answers too", async () => {
    const g = studio(); await g.status({ target: "slot:walk", state: "redo", version: "v02", note: "crop it" });
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    expect((await g.call("POST", "/entities/ada/edits", { target: "slot:walk", png })).status).toBe(200);
    expect(await g.slot("walk")).toMatchObject({ state: "pending", answeredBy: "e01" });
  });

  it("concept: about an option, answered by a new round; picking the answer keeps the request", async () => {
    let g = studio();
    expect((await g.status({ target: "concept", state: "redo", version: "r9" })).status).toBe(400);
    await g.status({ target: "concept", state: "redo", version: "r1/B", note: "bigger hat" });
    expect((await g.get("/entities/ada")).concept).toMatchObject({ state: "redo", redoOn: "r1/B" });
    expect(g.s.redo()).toContainEqual(expect.objectContaining({ type: "concept", version: "r1/B", path: "asset-studio/entities/ada/concept/r1/B.png" }));
    put("entities/ada/concept/r2/A.png"); g = studio();
    expect((await g.get("/entities"))[0].stages.concept).toBe("pending");
    await g.call("POST", "/entities/ada/concept/pick", { roundId: "r2", key: "A" });
    expect((await g.get("/entities/ada")).concept).toMatchObject({ state: "pending", redoOn: "r1/B", answeredBy: "r2", note: "bigger hat" });
    expect((await g.status({ target: "concept", state: "approved" })).json.concept.redoOn).toBeUndefined();
  });

  it("audio: about a take, answered by a new version folder", async () => {
    let g = studio(); const status = (b: object) => g.call("POST", "/audio/hit/status", b);
    expect((await status({ state: "redo", version: "v01:Z" })).status).toBe(400);
    expect((await status({ state: "redo", version: "v01:A", note: "too thin" })).json).toMatchObject({ state: "redo", redoOn: "v01:A" });
    expect(g.s.redo()).toContainEqual({ type: "audio", id: "hit", kind: "sound", version: "v01:A", note: "too thin", path: "asset-studio/audio/sound/hit/v01/A.ogg" });
    put("audio/sound/hit/v02/A.ogg"); g = studio();
    expect(await g.audio()).toMatchObject({ state: "pending", redoOn: "v01:A", answeredBy: "v02", note: "too thin" });
    expect(g.s.redo(true)).toContainEqual(expect.objectContaining({ type: "audio", version: "v01:A", answeredBy: "v02", path: "asset-studio/audio/sound/hit/v02" }));
    expect((await status({ state: "approved", pick: "v02:A" })).json.answeredBy).toBeUndefined();
  });

  it("UI item: a new candidate answers, also when the item had no candidates before", async () => {
    let g = studio(); const status = (b: object) => g.call("POST", "/ui/icon%2Fgem/status", b);
    expect((await status({ state: "redo", note: "reads as an egg" })).json.state).toBe("redo");
    put("ui/icon/gem/facets/normal.png"); g = studio();
    expect(await g.gem()).toMatchObject({ state: "pending", answeredBy: "facets", note: "reads as an egg" });
    expect((await status({ state: "redo", version: "facets", note: "too blue" })).json).toMatchObject({ state: "redo", redoOn: "facets" });
    expect(g.s.redo()).toContainEqual(expect.objectContaining({ type: "ui", id: "icon/gem", version: "facets", path: "asset-studio/ui/icon/gem/facets/normal.png" }));
    expect((await status({ state: "redo", version: "nope" })).status).toBe(400);
    // no pick, no version: the newest candidate by the time of its files, not by name
    put("ui/icon/gem/angle/normal.png"); const soon = new Date(Date.now() + 60_000); fs.utimesSync(path.join(root, "asset-studio/ui/icon/gem/angle/normal.png"), soon, soon); g = studio();
    await status({ state: "pending" }); // the answer keeps its request
    expect(await g.gem()).toMatchObject({ redoOn: "facets", answeredBy: "angle" });
    expect((await status({ state: "redo" })).json.redoOn).toBe("angle");
  });

  it("an overlay from before redoOn stays redo and names the pick, as it did", () => {
    const g = studio(); g.s.overlay.ent("ada").slots!.idle = { state: "redo", pick: "v02", note: "old" };
    expect(g.s.redo()).toContainEqual(expect.objectContaining({ slot: "idle", version: "v02", note: "old" }));
  });
});

describe("only what the person approved ships", () => {
  it("picking another version of an approved slot sets it to pending; the same version does not", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved" }); // picked v03 above
    const pick = async (version: string) => (await g.call("POST", "/entities/ada/slots/idle/pick", { version })).json.slots.find((x: any) => x.id === "idle").state;
    expect(await pick("v03")).toBe("approved"); expect(await pick("v01")).toBe("pending");
    expect((await g.get("/approved")).items.some((x: any) => x.slot === "idle")).toBe(false);
  });
  it("a version written after the approval does not replace the approved one", async () => {
    put("entities/ada/anim/jump/v01/1.png"); let g = studio(); await g.status({ target: "slot:jump", state: "approved", version: "v01" });
    put("entities/ada/anim/jump/v02/1.png"); g = studio();
    expect((await g.get("/approved")).items.find((x: any) => x.slot === "jump").pick).toBe("v01");
  });
  it("an approved pick whose files are gone is listed under missing, for every type", async () => {
    let g = studio();
    await g.call("POST", "/org/apply", { ops: [{ op: "pick", id: "icon/gem", candidate: "facets" }] });
    expect((await g.call("POST", "/ui/icon%2Fgem/status", { state: "approved", files: ["asset-studio/ui/icon/gem/facets/normal.png"] })).status).toBe(200);
    remove("entities/ada/anim/jump/v01"); remove("entities/ada/concept/r2"); remove("audio/sound/hit/v02"); remove("ui/icon/gem/facets"); g = studio();
    const items = (await g.get("/approved")).items; const at = (type: string, slot?: string) => items.find((x: any) => x.type === type && x.slot === slot);
    const want = { files: [], missing: [expect.any(String)] };
    expect(at("anim", "jump")).toMatchObject({ ...want, pick: "v01", missing: ["asset-studio/entities/ada/anim/jump/v01"] });
    expect(at("concept")).toMatchObject({ ...want, pick: "r2/A", missing: ["asset-studio/entities/ada/concept/r2/A"] });
    expect(at("audio")).toMatchObject({ ...want, pick: "v02:A", missing: ["asset-studio/audio/sound/hit/v02/A"] });
    expect(at("ui")).toMatchObject({ ...want, pick: "facets", missing: ["asset-studio/ui/icon/gem/facets"] }); // and not the unapproved original
  });

  it("bulk approve refuses an answered item: its pick is the version that was sent back", async () => {
    put("audio/sound/bell/v01/A.ogg"); let g = studio();
    await g.call("POST", "/audio/bell/status", { state: "redo", pick: "v01:A", note: "too long" });
    put("audio/sound/bell/v02/A.ogg"); g = studio();
    const r = await g.call("POST", "/org/apply", { ops: [{ op: "status", domain: "audio", ids: ["bell"], state: "approved" }] });
    expect(JSON.stringify(r.json)).toContain("made for your note");
    expect((await g.get("/audio")).find((a: any) => a.id === "bell")).toMatchObject({ state: "pending", answeredBy: expect.stringContaining("v02") });
  });
});
