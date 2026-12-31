import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadProjects, type ProjectConfig } from "../src/config.ts";
import { uiOnScreen } from "../../../packages/schema/src/redo.ts";
import { asPage } from "./helpers.ts";

// "Only what a person approved ships": what an approval names, what it covers, and what takes it back (docs/contract.md "What an approval covers").
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-approval-")); let n = 0; let root = ""; let dataDir = "";
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const abs = (rel: string) => path.join(root, "asset-studio", rel);
const put = (rel: string, text = rel) => { fs.mkdirSync(path.dirname(abs(rel)), { recursive: true }); fs.writeFileSync(abs(rel), text); };
const remove = (rel: string) => fs.rmSync(abs(rel), { recursive: true });
/** Every file gets another mtime and keeps its content, as after a git clone. */
const touchAll = (dir = root) => { for (const f of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (f.isFile()) fs.utimesSync(path.join(f.parentPath, f.name), new Date(1e12), new Date(1e12)); };

/** A server over the files as they are now (the scan of a running one is cached for some seconds). */
function studio(base?: string) {
  const demo = loadProjects(path.join(tmp, "none")).get("lanternwood")!;
  const layout = { ...(base ? { base } : {}), ui: ["ui/{group}/{name}.{img}", "ui/{group}/{name}/{candidate}/{state}.{img}", "ui/{group}/{name}/{state}.{img}"] };
  const { app, ctx } = createApp(new Map([["g", { ...demo, id: "g", root, dataDir, file: undefined, adapterConfig: { layout }, kinds: [] } as ProjectConfig]]));
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await app.request(`http://localhost/api/p/g${url}`, { method, headers: { host: "localhost", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() as any };
  };
  const get = async (url: string) => (await call("GET", url)).json; const raw = (url: string, body: unknown) => call("POST", url, body);
  const post = async (url: string, body: unknown) => raw(url, await asPage(get, url, body)); // as the page sends it: with the files and the revision on screen
  return {
    s: ctx.studios.get("g")!, get, post, raw,
    slot: async (id = "idle") => (await get("/entities/ada")).slots.find((x: any) => x.id === id), status: (b: object) => post("/entities/ada/status", b),
    ui: async (id: string) => (await get("/ui")).components.find((c: any) => c.id === id), uiStatus: (id: string, b: object) => post(`/ui/${encodeURIComponent(id)}/status`, b),
    approveUi: (id: string, version?: string) => post(`/ui/${encodeURIComponent(id)}/status`, { state: "approved", version }),
    audio: async () => (await get("/audio"))[0], org: async (...ops: object[]) => (await post("/org/apply", { ops })).json,
    /** "<type> <id>[/<slot>] <pick>" of everything that ships */
    ships: async () => (await get("/approved")).items.map((x: any) => `${x.type} ${x.slot ? `${x.id}/${x.slot}` : x.id} ${x.pick}`),
  };
}
type G = ReturnType<typeof studio>;
/** The item waits for review in the lists, the overview and the manifest, with the reason. */
async function waits(g: G, type: "anim" | "concept" | "audio" | "ui", id: string, why: string) {
  const m = await g.get("/approved");
  expect(m.items.some((x: any) => x.type === type && x.id === id), "ships").toBe(false);
  expect(m.changed).toContainEqual(expect.objectContaining({ type, id, why }));
  const stage = { anim: "animation", concept: "concept", audio: "audio", ui: "concept" }[type];
  const rows = (await g.get("/overview")).rows.filter((r: any) => (type === "ui" ? r.kind === "ui" : type === "audio" ? r.kind === "sound" : r.kind !== "ui") && r.byStage[stage]);
  expect(rows.reduce((k: number, r: any) => k + r.byStage[stage].approved, 0), "overview").toBe(0);
  if (type === "anim" || type === "concept") {
    const [e] = await g.get("/entities"); expect(e.stages[stage]).toBe("pending");
    expect((await g.get("/entities?state=pending"))[0].matches).toContainEqual(expect.objectContaining({ target: type === "anim" ? "slot:idle" : "concept", stale: expect.objectContaining({ why }) }));
  }
}

beforeEach(() => {
  root = path.join(tmp, `game${n}`); dataDir = path.join(tmp, `data${n++}`, "g");
  for (const f of ["entities/ada/concept/r1/A.png", "entities/ada/concept/r1/B.png", "entities/ada/anim/idle/v01/1.png", "entities/ada/anim/idle/v02/1.png", "entities/ada/anim/idle/v02/2.png",
    "audio/sound/hit/v01/A.ogg", "audio/sound/hit/v01/B.ogg", "ui/icon/gem.png"]) put(f);
});

describe("a request for a newer version leaves the approved one alone", () => {
  it("slot: the approved version ships until another is approved, chosen, or it is sent back itself", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v01" });
    expect((await g.status({ target: "slot:idle", state: "redo", version: "v02", note: "too fast" })).json.slots[0]).toMatchObject({ state: "redo", redoOn: "v02", pick: "v01", stillApproved: "v01" });
    expect(await g.ships()).toEqual(["anim ada/idle v01"]);
    await g.status({ target: "slot:idle", note: "much too fast" }); await g.status({ target: "slot:idle", state: "redo", note: "far too fast" }); expect(await g.ships()).toEqual(["anim ada/idle v01"]);
    put("entities/ada/anim/idle/v03/1.png"); g = studio(); // answered, after a restart
    expect(await g.slot()).toMatchObject({ state: "pending", answeredBy: "v03", stillApproved: "v01" }); expect(await g.ships()).toEqual(["anim ada/idle v01"]);
    await g.status({ target: "slot:idle", state: "redo", version: "v03", note: "still" }); expect(await g.ships()).toEqual(["anim ada/idle v01"]);
    await g.status({ target: "slot:idle", state: "approved", version: "v03" }); expect((await g.slot()).stillApproved).toBeUndefined(); expect(await g.ships()).toEqual(["anim ada/idle v03"]);
    await g.status({ target: "slot:idle", state: "redo", version: "v02" }); await g.status({ target: "slot:idle", state: "redo", version: "v03" }); expect(await g.ships()).toEqual([]);
    await g.status({ target: "slot:idle", state: "redo", version: "v02" }); expect(await g.ships()).toEqual([]); // it does not come back
    await g.status({ target: "slot:idle", state: "approved", version: "v01" }); await g.status({ target: "slot:idle", state: "redo", version: "v02" });
    await g.post("/entities/ada/slots/idle/pick", { version: "v03" }); await g.post("/entities/ada/slots/idle/pick", { version: "v01" }); expect(await g.ships()).toEqual([]);
  });
  it("slot: not when its files were changed, and not when nothing was approved", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "redo", version: "v01" }); expect((await g.slot()).stillApproved).toBeUndefined(); expect(await g.ships()).toEqual([]);
    await g.status({ target: "slot:idle", state: "approved", version: "v01" }); await g.status({ target: "slot:idle", state: "redo", version: "v02" });
    put("entities/ada/anim/idle/v01/1.png", "painted over"); g = studio(); expect(await g.slot()).toMatchObject({ state: "redo", redoOn: "v02", stale: { why: "content" } }); expect((await g.slot()).stillApproved).toBeUndefined();
    let m = await g.get("/approved"); expect(m.items).toEqual([]); expect(m.changed).toMatchObject([{ type: "anim", id: "ada", slot: "idle", why: "content" }]);
    remove("entities/ada/anim/idle/v01"); g = studio(); m = await g.get("/approved"); // gone: reported, not dropped
    expect(m.items).toMatchObject([{ type: "anim", pick: "v01", files: [], missing: [expect.stringContaining("idle/v01")] }]);
  });
  it("the note about the newer version is not on the approved one, and sending an answer back is about the answer", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v01" }); await g.status({ target: "slot:idle", state: "redo", version: "v02", note: "too fast" });
    expect((await g.get("/approved")).items[0].note).toBeUndefined();
    await g.post("/audio/hit/status", { state: "approved", version: "v01:A" }); await g.post("/audio/hit/status", { state: "redo", version: "v01:B" });
    put("audio/sound/hit/v02/A.ogg"); put("entities/ada/anim/idle/v03/1.png"); g = studio();
    await g.org({ op: "status", domain: "audio", ids: ["hit"], state: "redo", note: "still thin" }); await g.status({ target: "slot:idle", state: "redo" });
    expect(await g.audio()).toMatchObject({ redoOn: "v02", stillApproved: "v01:A" }); expect(await g.slot()).toMatchObject({ redoOn: "v03", stillApproved: "v01" });
  });
  it("UI item: the approval stays when the rejected candidate is deleted, and does not come back after a merge that was sent back", async () => {
    put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); put("ui/icon/zed.png"); let g = studio();
    await g.approveUi("icon/orb", "one"); await g.uiStatus("icon/orb", { state: "redo", version: "two" });
    remove("ui/icon/orb/two"); g = studio(); expect((await g.get("/approved")).items).toMatchObject([{ type: "ui", id: "icon/orb", files: [expect.stringMatching(/one[\\/]normal\.png$/)] }]);
    put("ui/icon/orb/two/normal.png"); g = studio(); expect(await g.ships()).toEqual(["ui icon/orb one"]);
    await g.org({ op: "merge", ids: ["icon/orb"], into: "icon/zed" }); const z = await g.ui("icon/zed"); await g.uiStatus("icon/zed", { state: "redo", version: z.candidates.find((c: any) => c.id.includes("one"))?.id ?? z.candidates[0].id });
    await g.org({ op: "unmerge", ids: ["icon/orb"] }); expect(await g.ships()).toEqual([]);
  });
  it("UI item: a file added to the approved candidate ends the approval, also when it is the only candidate left", async () => {
    put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); let g = studio();
    await g.approveUi("icon/orb", "one"); await g.uiStatus("icon/orb", { state: "redo", version: "two" });
    remove("ui/icon/orb/two"); put("ui/icon/orb/one/hover.png"); g = studio(); const m = await g.get("/approved");
    expect(m.items).toEqual([]); expect(m.changed).toMatchObject([{ type: "ui", id: "icon/orb", why: "files", files: [expect.stringContaining("one/hover.png")] }]);
  });
  it("sounds that share an id: only the one that was approved keeps its approval", async () => {
    let g = studio(); await g.post("/audio/hit/status", { state: "approved", version: "v01:A" }); await g.post("/audio/hit/status", { state: "redo", version: "v01:B" });
    put("audio/music/hit/v01/A.ogg", "audio/sound/hit/v01/A.ogg"); g = studio(); expect(await g.ships()).toEqual(["audio sound/hit v01:A"]);
  });
  it("concept, sound and UI item with candidates do the same", async () => {
    put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); let g = studio();
    await g.status({ target: "concept", state: "approved", version: "r1/A" }); await g.status({ target: "concept", state: "redo", version: "r1/B" });
    await g.post("/audio/hit/status", { state: "approved", version: "v01:A" }); await g.post("/audio/hit/status", { state: "redo", version: "v01:B" });
    await g.approveUi("icon/orb", "one"); await g.uiStatus("icon/orb", { state: "redo", version: "two" });
    g = studio(); const all = ["concept ada r1/A", "audio hit v01:A", "ui icon/orb one"]; expect(await g.ships()).toEqual(all);
    expect((await g.get("/entities/ada")).concept.stillApproved).toBe("r1/A"); expect((await g.audio()).stillApproved).toBe("v01:A"); expect((await g.ui("icon/orb")).stillApproved).toBe("one");
    await g.status({ target: "concept", state: "redo", version: "r1" }); await g.post("/audio/hit/status", { state: "redo", version: "v01" }); // a whole round, a whole version: the approved one is in it
    await g.org({ op: "pick", id: "icon/orb", candidate: "two" }); expect(await g.ships()).toEqual([]);
  });
});

describe("a newer version beside an approved one waits for the person", () => {
  const approveAll = async (g: G) => {
    await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.status({ target: "concept", state: "approved", version: "r1/A" });
    await g.post("/audio/hit/status", { state: "approved", version: "v01:A" }); await g.approveUi("icon/orb", "one");
  };
  const more = () => { for (const f of ["entities/ada/anim/idle/v03/1.png", "entities/ada/concept/r2/A.png", "audio/sound/hit/v02/A.ogg", "ui/icon/orb/three/normal.png"]) put(f); };
  const less = () => { for (const f of ["entities/ada/anim/idle/v03", "entities/ada/concept/r2", "audio/sound/hit/v02", "ui/icon/orb/three"]) remove(f); };
  const items = async (g: G) => { const c = (await g.get("/entities/ada")).concept; return [await g.slot(), c, await g.audio(), await g.ui("icon/orb")]; };
  beforeEach(() => { put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); });
  const waitsFor = [["v03", "v02"], ["r2", "r1/A"], ["v02", "v01:A"], ["three", "one"]].map(([newer, stillApproved]) => ({ state: "pending", newer, stillApproved }));

  it("every type reads pending in all lists, ships the same pick and rev, and is nobody's request", async () => {
    let g = studio(); await approveAll(g); await g.status({ target: "slot:idle", note: "good hands" }); const was = (await g.get("/approved")).items;
    for (const x of await items(g)) { expect(x.state).toBe("approved"); expect(x.newer).toBeUndefined(); } // v01 of the slot was there: looked at
    more(); g = studio(); expect(await items(g)).toMatchObject(waitsFor);
    expect((await g.get("/approved")).items).toEqual(was); expect(was.find((x: any) => x.slot === "idle").note).toBe("good hands");
    const [e] = await g.get("/entities?state=pending"); expect(e.stages).toMatchObject({ concept: "pending", animation: "pending" });
    expect(e.newer).toEqual(["concept", "slot:idle"]); // the Inbox of the list
    expect(e.matches).toMatchObject([{ target: "concept", version: "r2", newer: "r2", stillApproved: "r1/A" }, { target: "slot:idle", version: "v03", path: expect.stringContaining("idle/v03"), newer: "v03", stillApproved: "v02" }]);
    expect((await g.get("/overview")).rows.filter((r: any) => r.byStage.audio).map((r: any) => r.byStage.audio.pending)).toEqual([1]);
    expect(g.s.redo()).toEqual([]); expect(g.s.redo(true)).toEqual([]);
    less(); g = studio(); for (const x of await items(g)) { expect(x.state).toBe("approved"); expect(x.newer).toBeUndefined(); }
  });
  it("ways out: approve the newer one, keep the old one (its note stays), send the newer one back", async () => {
    let g = studio(); await approveAll(g); await g.status({ target: "slot:idle", note: "good hands" }); more(); g = studio();
    await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.status({ target: "concept", state: "approved", version: "r2/A" });
    await g.post("/audio/hit/status", { state: "approved", pick: "v01:A" }); await g.uiStatus("icon/orb", { state: "redo", note: "too dark" }); // no version: the new one, not the pick
    const [slot, concept, sound, orb] = await items(g);
    expect(slot).toMatchObject({ state: "approved", pick: "v02", note: "good hands" }); expect(concept).toMatchObject({ state: "approved", pick: { roundId: "r2" } }); expect(sound).toMatchObject({ state: "approved", pick: "v01:A" });
    expect(orb).toMatchObject({ state: "redo", redoOn: "three", stillApproved: "one" }); for (const x of [slot, concept, sound, orb]) expect(x.newer).toBeUndefined();
    const all = ["anim ada/idle v02", "audio hit v01:A", "concept ada r2/A", "ui icon/orb one"]; expect((await g.ships()).sort()).toEqual(all);
    g = studio(); expect((await g.ships()).sort()).toEqual(all); expect((await g.slot()).state).toBe("approved"); expect(g.s.redo().map((x) => [x.id, x.version])).toEqual([["icon/orb", "three"]]);
    put("entities/ada/anim/idle/v04/1.png"); g = studio(); expect(await g.slot()).toMatchObject({ newer: "v04", stillApproved: "v02" });
    await g.status({ target: "slot:idle", state: "redo", note: "no" }); expect(await g.slot()).toMatchObject({ state: "redo", redoOn: "v04", stillApproved: "v02" });
  });
  it("an approval that names no version is refused, also in bulk; bulk approve takes the version the card showed, bulk redo the newer one", async () => {
    let g = studio(); await approveAll(g); more(); g = studio();
    for (const r of [await g.raw("/entities/ada/status", { target: "slot:idle", state: "approved" }), await g.raw("/audio/hit/status", { state: "approved" })]) expect([r.status, r.json.error]).toEqual([409, expect.stringContaining("which is new")]);
    const bulk = async (state: string, domain: string, id: string, on?: object) => (await g.raw("/org/apply", { ops: [{ op: "status", domain, ids: [id], state, ...(on ? { on: { [id]: on } } : {}) }] })).json.results[0];
    expect(await bulk("approved", "audio", "hit", {})).toMatchObject({ ok: false, error: expect.stringContaining("which is new") }); expect((await g.audio()).stillApproved).toBe("v01:A");
    const orb = await g.ui("icon/orb"); expect(await bulk("approved", "ui", "icon/orb", { version: "three", ...uiOnScreen(orb, "three") })).toMatchObject({ ok: true });
    await bulk("redo", "audio", "hit"); expect(await g.audio()).toMatchObject({ state: "redo", redoOn: "v02", stillApproved: "v01:A" }); expect(await g.ships()).toContain("ui icon/orb three");
  });
  it("a page loaded before the newer version came does not hide it when it approves the old one", async () => {
    let g = studio(); await approveAll(g); more(); g = studio();
    await g.status({ target: "slot:idle", state: "approved", version: "v02", seen: ["v01", "v02"] }); await g.status({ target: "concept", state: "approved", version: "r1/A", seen: ["r1"] });
    await g.post("/audio/hit/status", { state: "approved", version: "v01:A", seen: ["v01"] }); const orb = await g.ui("icon/orb");
    await g.org({ op: "status", domain: "ui", ids: ["icon/orb"], state: "approved", on: { "icon/orb": { version: "one", ...uiOnScreen(orb, "one"), seen: ["one", "two"] } } });
    expect(await items(g)).toMatchObject(waitsFor); expect((await g.status({ target: "slot:idle", state: "approved", version: "v02", seen: "v02" })).status).toBe(400);
  });
  it("Unapprove, another choice, a merge and an archive end or hide it as for any approval", async () => {
    let g = studio(); await approveAll(g); more(); g = studio(); const waiting = async () => (await g.get("/entities?state=pending")).map((x: any) => x.newer);
    await g.org({ op: "archive", domain: "entity", ids: ["ada"] }); expect(await waiting()).toEqual([]); await g.org({ op: "restore", domain: "entity", ids: ["ada"] }); expect(await waiting()).toEqual([["concept", "slot:idle"]]);
    const plain = (x: any) => { expect(x.state).toBe("pending"); expect(x.newer ?? x.stillApproved).toBeUndefined(); };
    await g.post("/entities/ada/slots/idle/pick", { version: "v02" }); expect(await g.slot()).toMatchObject(waitsFor[0]); // the same one again: nothing changes
    await g.status({ target: "slot:idle", state: "pending" }); plain(await g.slot());
    await g.post("/entities/ada/concept/pick", { round: 2, roundId: "r2", key: "A" }); plain((await g.get("/entities/ada")).concept);
    await g.post("/audio/hit/status", { state: "pending", pick: "v02:A" }); plain(await g.audio());
    await g.org({ op: "merge", ids: ["icon/gem"], into: "icon/orb" }); expect((await g.ui("icon/orb")).newer).toBeUndefined(); expect(await g.ships()).toEqual([]);
    await g.org({ op: "unmerge", ids: ["icon/gem"] }); await g.approveUi("icon/orb", "one"); put("ui/icon/orb/four/normal.png"); g = studio(); expect(await g.ui("icon/orb")).toMatchObject({ newer: "four" });
    await g.org({ op: "pick", id: "icon/orb", candidate: "four" }); plain(await g.ui("icon/orb")); expect(await g.ships()).toEqual([]);
  });
  it("approved files that were overwritten do not ship, and the newer version is still named; a version that is gone is missing, not new when it is back", async () => {
    let g = studio(); await approveAll(g); more(); put("entities/ada/anim/idle/v02/1.png", "painted over"); remove("audio/sound/hit/v01"); g = studio();
    expect(await g.slot()).toMatchObject({ state: "pending", newer: "v03", stale: { why: "content" } }); expect((await g.slot()).stillApproved).toBeUndefined();
    const m = await g.get("/approved"); expect(m.items.some((x: any) => x.type === "anim")).toBe(false); expect(m.items.find((x: any) => x.id === "hit")).toMatchObject({ pick: "v01:A", files: [], missing: [expect.any(String)] });
  });
  it("sending the new version back asks for nothing that was said about the approved one, whose remark comes back with it", async () => {
    let g = studio(); await approveAll(g); const all = async (b: object) => [await g.status({ target: "slot:idle", ...b }), await g.status({ target: "concept", ...b }), await g.post("/audio/hit/status", b), await g.uiStatus("icon/orb", b)];
    await all({ note: "love it" }); more(); g = studio(); const notes = async () => (await g.get("/approved")).items.map((x: any) => x.note);
    await g.status({ target: "slot:idle", state: "redo", version: "v03" }); await g.status({ target: "concept", state: "redo", version: "r2/A", addNote: "hands" }); await g.uiStatus("icon/orb", { state: "redo", version: "three", note: "dark" });
    await g.org({ op: "status", domain: "audio", ids: ["hit"], state: "redo" }); expect(g.s.redo().map((x) => [x.version, x.note]).sort()).toEqual([["r2/A", "hands"], ["three", "dark"], ["v02", undefined], ["v03", undefined]]);
    expect(await notes()).toEqual(Array(4).fill("love it")); await g.status({ target: "slot:idle", note: "left arm" }); await g.status({ target: "slot:idle", state: "redo", addNote: "blur" }); g = studio(); expect(await notes()).toEqual(Array(4).fill("love it"));
    expect((await g.slot()).note).toBe("left arm\nblur");
    await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.status({ target: "concept", state: "approved", version: "r1/A" }); await g.post("/audio/hit/status", { state: "approved", version: "v01:A" }); await g.approveUi("icon/orb", "one");
    for (const x of await items(g)) expect(x).toMatchObject({ state: "approved", note: "love it" }); expect(await notes()).toEqual(Array(4).fill("love it"));
  });
  it("a note written about the new version is not the approved one's: not exported, gone when that one is kept, the request when the new one is sent back", async () => {
    let g = studio(); await approveAll(g); await g.status({ target: "slot:idle", note: "good hands" }); more(); g = studio(); const notes = async () => (await g.get("/approved")).items.map((x: any) => x.note).filter(Boolean);
    await g.status({ target: "slot:idle", note: "v03 arm" }); await g.post("/audio/hit/status", { note: "thin" }); await g.uiStatus("icon/orb", { note: "dark" }); await g.status({ target: "concept", note: "hood" });
    expect(await g.slot()).toMatchObject({ ...waitsFor[0], note: "v03 arm", noteFor: "v03", approvedNote: "good hands" }); expect(await notes()).toEqual(["good hands"]);
    remove("entities/ada/anim/idle/v03"); g = studio(); expect(await g.slot()).toMatchObject({ state: "approved", note: "good hands" }); expect(await notes()).toEqual(["good hands"]);
    put("entities/ada/anim/idle/v03/1.png"); g = studio(); const kept = await g.status({ target: "slot:idle", state: "approved", version: "v02" }); expect(kept.json.slots[0]).toMatchObject({ state: "approved", note: "good hands" });
    expect((await g.get("/history?entity=ada"))[0].detail).toMatchObject({ closedNote: "v03 arm" });
    await g.status({ target: "concept", state: "redo", version: "r2/A", addNote: "cape" }); expect((await g.get("/entities/ada")).concept.note).toBe("hood\ncape");
    await g.post("/audio/hit/status", { state: "redo", version: "v02:A" }); expect((await g.audio()).note).toBe("thin"); expect(await notes()).toEqual(["good hands"]);
    expect((await g.approveUi("icon/orb", "three")).json.note).toBe("dark"); expect(await notes()).toEqual(["good hands", "dark"]); // about the one that ships now
    put("entities/ada/anim/idle/v04/1.png"); g = studio(); expect((await g.status({ target: "slot:idle", state: "approved", version: "v04" })).json.slots[0].note).toBe(""); // said about v02
  });
  it("another version under the id of a deleted one was not looked at; the same files coming back were", async () => {
    let g = studio(); await approveAll(g); more(); g = studio(); await approveAll(g); less(); g = studio(); for (const x of await items(g)) expect(x.state).toBe("approved");
    more(); g = studio(); for (const x of await items(g)) expect([x.state, x.newer]).toEqual(["approved", undefined]); touchAll(); g = studio(); for (const x of await items(g)) expect(x.newer).toBeUndefined();
    less(); g = studio(); await items(g); for (const f of ["entities/ada/anim/idle/v03/1.png", "entities/ada/concept/r2/A.png", "audio/sound/hit/v02/A.ogg", "ui/icon/orb/three/normal.png"]) put(f, [...f].reverse().join("")); // the same size
    g = studio(); expect(await items(g)).toMatchObject(waitsFor); await approveAll(g); for (const x of await items(g)) expect(x.newer).toBeUndefined();
    put("entities/ada/concept/r2/0.png"); put("ui/icon/orb/three/a.png"); g = studio(); for (const x of await items(g)) expect(x.newer).toBeUndefined(); // a file more is no new version
    const file = path.join(dataDir, "overlay.json"); const old = JSON.parse(fs.readFileSync(file, "utf8")); delete old.entities.ada.slots.idle.ok.seenAs; fs.writeFileSync(file, JSON.stringify(old)); // from before the content was recorded
    g = studio(); expect((await g.slot()).state).toBe("approved"); await Promise.resolve(); expect(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).entities.ada.slots.idle.ok.seenAs)).toEqual(["v01", "v02", "v03"]);
    put("entities/ada/anim/idle/v03/1.png", "third"); g = studio(); expect(await g.slot()).toMatchObject({ newer: "v03", stillApproved: "v02" });
  });
  it("overlays from before this was recorded: what is there at the first start was looked at, what comes later is new", async () => {
    let g = studio(); await approveAll(g); const file = path.join(dataDir, "overlay.json"); const old = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const o of [old.entities.ada.slots.idle, old.entities.ada.concept, old.audio.items.hit, old.ui["icon/orb"]]) { expect(o.ok.seen.length).toBeGreaterThan(0); delete o.ok.seen; }
    fs.writeFileSync(file, JSON.stringify(old)); more(); remove("entities/ada/anim/idle/v02"); g = studio(); // the approved folder is away: another branch
    const saved = JSON.parse(fs.readFileSync(file, "utf8")); expect(saved.entities.ada.slots.idle.ok.seen).toBeUndefined(); expect(saved.audio.items.hit.ok.seen).toEqual(["v01", "v02"]);
    put("entities/ada/anim/idle/v02/1.png"); put("entities/ada/anim/idle/v02/2.png"); g = studio(); for (const x of await items(g)) expect([x.state, x.newer]).toEqual(["approved", undefined]);
    put("entities/ada/anim/idle/v04/1.png"); put("audio/sound/hit/v03/A.ogg"); g = studio(); expect(await g.slot()).toMatchObject({ newer: "v04", stillApproved: "v02" }); expect(await g.audio()).toMatchObject({ newer: "v03" });
  });
  it("a version saved in the studio counts too", async () => {
    const g = studio(); await approveAll(g); const png = "data:image/png;base64,iVBORw0KGgo=";
    expect((await g.post("/entities/ada/edits", { target: "slot:idle", base: "x", png })).json.slots[0]).toMatchObject({ state: "pending", newer: "e01", stillApproved: "v02" });
  });
});

describe("an approval names what was on screen", () => {
  it("slot: the named version is approved and stored as the pick, also when a newer one was written meanwhile", async () => {
    put("entities/ada/anim/idle/v03/1.png"); const g = studio(); // the page showed v02
    expect((await g.status({ target: "slot:idle", state: "approved", version: "v02" })).json.slots[0]).toMatchObject({ state: "approved", pick: "v02" });
    expect(await g.ships()).toEqual(["anim ada/idle v02"]);
    expect((await g.get("/history"))[0].detail).toEqual({ target: "slot:idle", state: "approved", version: "v02" });
    await g.status({ target: "slot:idle", state: "approved", version: "v01" }); expect(await g.ships()).toEqual(["anim ada/idle v01"]);
    expect((await g.status({ target: "slot:idle", state: "approved", version: "v09" })).status).toBe(400);
  });
  it("slot: without a version it stands for the pick made in the studio, never for the newest", async () => {
    const g = studio(); expect(await g.slot()).toMatchObject({ pick: "v02", defaultPick: true });
    const no = await g.status({ target: "slot:idle", state: "approved" }); expect([no.status, no.json.error]).toEqual([409, expect.stringContaining("say which version of ada/idle")]);
    expect((await g.slot()).state).toBe("pending");
    await g.post("/entities/ada/slots/idle/pick", { version: "v01" }); expect((await g.slot()).defaultPick).toBeUndefined();
    expect((await g.status({ target: "slot:idle", state: "approved" })).status).toBe(200); expect(await g.ships()).toEqual(["anim ada/idle v01"]);
  });
  it("concept: an option, not a whole round, and never a guess", async () => {
    const g = studio();
    expect((await g.status({ target: "concept", state: "approved" })).status).toBe(409);
    for (const version of ["r1", "r9/A"]) expect((await g.status({ target: "concept", state: "approved", version })).status, version).toBe(400);
    expect((await g.status({ target: "concept", state: "approved", version: "r1/B" })).json.concept).toMatchObject({ state: "approved", pick: { roundId: "r1", key: "B" } });
    expect(await g.ships()).toEqual(["concept ada r1/B"]);
  });
  it("audio: a take, as pick or version", async () => {
    const g = studio(); const status = (b: object) => g.post("/audio/hit/status", b);
    expect((await status({ state: "approved" })).status).toBe(409); expect((await status({ state: "approved", pick: null })).status).toBe(409); expect((await status({ state: "approved", version: "v01" })).status).toBe(400);
    await status({ state: "approved", version: "v01:B" }); expect(await g.ships()).toEqual(["audio hit v01:B"]);
  });
  it("UI item: the candidate and the exact files; other files than on screen are refused", async () => {
    put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); const g = studio();
    const { path: gem, rev } = (await g.ui("icon/gem")).variants[0]; const on = [gem]; const gemUrl = "/ui/icon%2Fgem/status";
    const bare = await g.raw(gemUrl, { state: "approved" }); expect([bare.status, bare.json.error]).toEqual([409, expect.stringContaining('send "files"')]);
    expect((await g.raw("/org/apply", { ops: [{ op: "status", domain: "ui", ids: ["icon/gem"], state: "approved" }] })).json.failed).toBe(1);
    const no = await g.uiStatus("icon/gem", { state: "approved", files: [...on, "asset-studio/ui/icon/other.png"], rev }); expect([no.status, no.json.error]).toEqual([409, expect.stringContaining("not the ones you were looking at")]);
    expect((await g.uiStatus("icon/gem", { state: "approved", files: on, rev })).json.state).toBe("approved");
    expect((await g.uiStatus("icon/orb", { state: "approved" })).status).toBe(400); // two candidates, none picked
    expect((await g.uiStatus("icon/orb", { state: "approved", version: "two" })).json).toMatchObject({ state: "approved", pick: "two" });
    expect((await g.ships()).sort()).toEqual(["ui icon/gem all variants", "ui icon/orb two"]);
  });
  it("bulk: the page says what each card showed", async () => {
    put("ui/icon/gem/pressed.png"); const g = studio();
    const r = await g.org({ op: "status", domain: "ui", ids: ["icon/gem"], state: "approved", on: { "icon/gem": { files: ["asset-studio/ui/icon/gem.png"], rev: "" } } }, { op: "status", domain: "audio", ids: ["hit"], state: "approved", on: { hit: { version: "v01:A" } } });
    expect(r).toMatchObject({ done: 1, failed: 1, results: [{ ok: false, error: expect.stringContaining("not the ones") }, { ok: true }] });
    expect(await g.ships()).toEqual(["audio hit v01:A"]);
  });
  /** What the page holds of each type, and the approval it sends: read once, before the files change. */
  async function page(g: G) {
    const d = await g.get("/entities/ada"); const v = d.slots[0].versions[0], o = d.concept.rounds[0].options[0], t = (await g.audio()).takes[0], u = await g.ui("icon/gem");
    return { slot: ["/entities/ada/status", { target: "slot:idle", state: "approved", version: "v01", files: v.files, rev: v.rev }], concept: ["/entities/ada/status", { target: "concept", state: "approved", version: "r1/A", files: [o.path], rev: o.rev }],
      audio: ["/audio/hit/status", { state: "approved", pick: "v01:A", files: [t.path], rev: t.rev }], ui: ["/ui/icon%2Fgem/status", { state: "approved", ...uiOnScreen(u) }] } as Record<string, [string, any]>;
  }
  const bulk = (p: Record<string, [string, any]>) => ({ ops: [{ op: "status", domain: "audio", ids: ["hit"], state: "approved", on: { hit: { version: "v01:A", ...pickShown(p.audio[1]) } } }, { op: "status", domain: "ui", ids: ["icon/gem"], state: "approved", on: { "icon/gem": pickShown(p.ui[1]) } }] });
  const pickShown = ({ files, rev }: any) => ({ files, rev });
  it("every type: files added after the page was loaded are refused, on a server that has just scanned", async () => {
    const g = studio(); const p = await page(g);
    for (const f of ["entities/ada/anim/idle/v01/2.png", "entities/ada/concept/r1/A.jpg", "audio/sound/hit/v01/A.mp3", "ui/icon/gem/hover.png"]) put(f);
    for (const [url, b] of Object.values(p)) { const r = await g.raw(url, b); expect([r.status, r.json.error], url).toEqual([409, expect.stringContaining("not the ones you were looking at")]); }
    expect((await g.raw("/org/apply", bulk(p))).json).toMatchObject({ done: 0, failed: 2 }); expect(await g.ships()).toEqual([]);
    for (const [url, b] of Object.values(await page(g))) expect((await g.raw(url, b)).status, url).toBe(200); // looked at again
  });
  it("every type: a file overwritten after the page was loaded is refused, also with its size and time kept; its URL is another one", async () => {
    const g = studio(); const p = await page(g); const urls = async () => { const d = await g.get("/entities/ada"); return [d.slots[0].versions[0].media.urls[0], d.concept.rounds[0].options[0].url, (await g.audio()).takes[0].url, (await g.ui("icon/gem")).variants[0].url]; }; const before = await urls();
    for (const f of ["entities/ada/anim/idle/v01/1.png", "entities/ada/concept/r1/A.png", "audio/sound/hit/v01/A.ogg", "ui/icon/gem.png"]) { const { atime, mtime, size } = fs.statSync(abs(f)); put(f, "#".repeat(size)); fs.utimesSync(abs(f), atime, mtime); }
    for (const [url, b] of Object.values(p)) { const r = await g.raw(url, b); expect([r.status, r.json.error], url).toEqual([409, expect.stringContaining("were overwritten")]); }
    expect((await g.raw("/org/apply", bulk(p))).json).toMatchObject({ done: 0, failed: 2 }); expect(await g.ships()).toEqual([]);
    const after = await urls(); after.forEach((u, i) => expect(u).not.toBe(before[i])); expect((await g.raw("/org/apply", bulk(await page(g)))).json).toMatchObject({ done: 2 });
  });
  it("every type: an approval that does not say what was on screen is refused; playback settings count too", async () => {
    const g = studio(); const p = await page(g);
    for (const [url, { files, rev, ...b }] of Object.values(p)) for (const x of [b, { ...b, files }, { ...b, rev }]) { const r = await g.raw(url, x); expect([r.status, r.json.error], url).toEqual([409, expect.stringContaining('send "files"')]); }
    put("entities/ada/anim/idle/v01/meta.json", JSON.stringify({ fps: 30 })); expect((await g.raw(...p.slot)).status).toBe(409);
    expect(g.s.overlay.data.entities.ada?.slots?.idle).toBeUndefined(); expect(g.s.overlay.data.ui?.["icon/gem"]).toBeUndefined(); // a refused call leaves nothing behind
  });
  it("two files that share a key: only the one that would ship can be approved", async () => {
    put("entities/ada/concept/r1/A.webp"); const g = studio(); const [a, b] = (await g.get("/entities/ada")).concept.rounds[0].options; expect([a.key, b.key]).toEqual(["A", "A"]);
    const send = (o: any) => g.raw("/entities/ada/status", { target: "concept", state: "approved", version: "r1/A", files: [o.path], rev: o.rev });
    expect((await send(b)).status).toBe(409); expect((await send(a)).status).toBe(200); expect((await g.get("/approved")).items[0].paths).toEqual([a.path]);
    put("audio/sound/hit/v01/A.wav"); const h = studio(); const [x, y] = (await h.audio()).takes.filter((t: any) => t.id === "A"); const hear = (t: any) => h.raw("/audio/hit/status", { state: "approved", pick: "v01:A", files: [t.path], rev: t.rev });
    expect((await hear(y)).status).toBe(409); expect((await hear(x)).status).toBe(200); expect((await h.get("/approved")).items.find((i: any) => i.type === "audio").paths).toEqual([x.path]);
  });
  it("a sent-back version is approved only by name once a newer one answers", async () => {
    let g = studio();
    await g.status({ target: "slot:idle", state: "redo", version: "v02", note: "bad" }); await g.post("/entities/ada/slots/idle/pick", { version: "v02" });
    await g.status({ target: "concept", state: "approved", version: "r1/A" }); await g.status({ target: "concept", state: "redo", note: "bad" });
    await g.post("/audio/hit/status", { state: "redo", pick: "v01:A", note: "bad" });
    put("ui/icon/orb/one/normal.png"); put("ui/icon/orb/two/normal.png"); g = studio();
    await g.org({ op: "pick", id: "icon/orb", candidate: "one" }); await g.uiStatus("icon/orb", { state: "redo", note: "bad" });
    put("entities/ada/anim/idle/v03/1.png"); put("entities/ada/concept/r2/A.png"); put("audio/sound/hit/v02/A.ogg"); put("ui/icon/orb/three/normal.png"); g = studio();
    for (const r of [await g.status({ target: "slot:idle", state: "approved" }), await g.status({ target: "concept", state: "approved" }), await g.post("/audio/hit/status", { state: "approved" }), await g.uiStatus("icon/orb", { state: "approved" })])
      expect([r.status, r.json.error]).toEqual([409, expect.stringContaining("made for your note")]);
    expect(await g.ships()).toEqual([]);
    expect((await g.status({ target: "slot:idle", state: "approved", version: "v02" })).json.slots[0]).toMatchObject({ state: "approved", pick: "v02", note: "" }); // the person may still prefer it
    await g.post("/audio/hit/status", { state: "pending", pick: "v02:A" }); expect((await g.post("/audio/hit/status", { state: "approved" })).status).toBe(200); // the answer was picked
  });
});

describe("a note alone changes no state", () => {
  it("on every type; a page loaded before the pick changed cannot approve by saving its note", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" });
    expect((await g.status({ target: "slot:idle", note: "nice" })).json.slots[0]).toMatchObject({ state: "approved", note: "nice" });
    await g.post("/entities/ada/slots/idle/pick", { version: "v01" });
    expect((await g.status({ target: "slot:idle", note: "late note" })).json.slots[0]).toMatchObject({ state: "pending", pick: "v01", note: "late note" });
    expect((await g.get("/history"))[0]).toMatchObject({ action: "slot.status", detail: { target: "slot:idle", note: "late note" } });
    expect((await g.status({ target: "slot:idle", state: "approved", note: "from an older page" })).status).toBe(409); expect(await g.ships()).toEqual([]);
    for (const [url, b] of [["/entities/ada/status", { target: "concept" }], ["/audio/hit/status", {}], ["/ui/icon%2Fgem/status", {}], ["/design/style/status", {}]] as const) {
      expect((await g.post(url, { ...b, note: "x" })).status, url).toBe(200); expect((await g.post(url, b)).status, url).toBe(400);
    }
    expect((await g.get("/entities/ada")).concept).toMatchObject({ state: "pending", note: "x" }); expect(await g.audio()).toMatchObject({ state: "pending", note: "x" }); expect(await g.ui("icon/gem")).toMatchObject({ state: "pending", note: "x" });
    expect((await g.post("/audio/hit/status", { note: "x", pick: "v01:A" })).status).toBe(400); // a pick is a decision
  });
  it("on an open request it stays the same request", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "redo", version: "v02", note: "slow" }); await g.status({ target: "slot:idle", note: "slower" });
    expect(await g.slot()).toMatchObject({ state: "redo", redoOn: "v02", note: "slower" });
    put("entities/ada/anim/idle/v03/1.png"); g = studio(); await g.status({ target: "slot:idle", note: "slowest" });
    expect(await g.slot()).toMatchObject({ state: "pending", answeredBy: "v03", note: "slowest" });
  });
});

describe("files that join or replace those of an approved UI item send it back to review", () => {
  const catalog = (text: string) => put("catalog.yaml", text);
  it("a new state image", async () => {
    put("ui/button/primary/normal.png"); let g = studio(); await g.approveUi("button/primary"); expect(await g.ships()).toEqual(["ui button/primary all variants"]);
    put("ui/button/primary/pressed.png"); g = studio();
    expect(await g.ui("button/primary")).toMatchObject({ state: "pending", stale: { why: "files", files: ["asset-studio/ui/button/primary/pressed.png"] } });
    await waits(g, "ui", "button/primary", "files");
    expect((await g.approveUi("button/primary")).json.stale).toBeUndefined(); expect(await g.ships()).toEqual(["ui button/primary all variants"]);
  });
  it("a component merged in by the game's catalog", async () => {
    put("ui/kit/ghost.png"); let g = studio(); await g.approveUi("icon/gem");
    catalog("ui:\n  kit/ghost: { item: icon/gem, state: pressed }\n"); g = studio(); await waits(g, "ui", "icon/gem", "files");
  });
  it("another folder in place of the only candidate, or next to it", async () => {
    put("ui/icon/orb/one/normal.png"); let g = studio(); await g.approveUi("icon/orb");
    put("ui/icon/orb/two/normal.png"); g = studio(); await waits(g, "ui", "icon/orb", "files"); // two candidates and no pick
    remove("ui/icon/orb/one"); g = studio(); await waits(g, "ui", "icon/orb", "files");
  });
  it("a picked candidate keeps its approval when another joins; when its own files go, what is left does not take its place", async () => {
    for (const c of ["one", "two"]) put(`ui/icon/orb/${c}/normal.png`); let g = studio(); await g.approveUi("icon/orb", "one");
    put("ui/icon/orb/three/normal.png"); g = studio(); expect(await g.ships()).toEqual(["ui icon/orb one"]);
    remove("ui/icon/orb/three"); remove("ui/icon/orb/two"); g = studio(); expect(await g.ships()).toEqual(["ui icon/orb all variants"]); // the approved files are the only ones left
    put("ui/icon/orb/two/normal.png"); remove("ui/icon/orb/one"); g = studio();
    expect(await g.ui("icon/orb")).toMatchObject({ state: "pending", stale: { why: "gone" } });
    expect((await g.get("/approved")).items).toEqual([expect.objectContaining({ id: "icon/orb", pick: "one", files: [], missing: ["asset-studio/ui/icon/orb/one"] })]);
  });
  it("members approved one by one: an item the catalog makes of them is approved only while each still is", async () => {
    put("ui/kit/a.png"); put("ui/kit/b.png"); let g = studio(); await g.approveUi("kit/a"); await g.approveUi("kit/b");
    catalog("ui:\n  kit/a: { item: kit/set, state: normal }\n  kit/b: { item: kit/set, state: pressed }\n"); g = studio(); expect(await g.ships()).toEqual(["ui kit/set all variants"]);
    put("ui/kit/b.png", "painted over"); g = studio(); expect(await g.ships()).toEqual([]); expect((await g.ui("kit/set")).state).toBe("pending");
  });
});

describe("an approval does not survive the item it was given for", () => {
  it("unmerge, then another merge under the same id", async () => {
    for (const x of ["a", "b", "c", "d"]) put(`ui/kit/${x}.png`); const g = studio();
    const merge = (as: string, ...ids: string[]) => g.org({ op: "merge", ids, into: "kit/set", as });
    await merge("state", "kit/a", "kit/b"); await g.approveUi("kit/set"); expect(await g.ships()).toEqual(["ui kit/set all variants"]);
    await g.org({ op: "unmerge", ids: ["kit/set"] }); expect(g.s.overlay.data.ui?.["kit/set"]).toBeUndefined();
    await merge("state", "kit/c", "kit/d"); expect((await g.ui("kit/set")).state).toBe("pending"); expect(await g.ships()).toEqual([]);
    // the pick goes too
    await g.org({ op: "unmerge", ids: ["kit/set"] }); await merge("candidate", "kit/a", "kit/b"); await g.approveUi("kit/set", "a");
    await g.org({ op: "unmerge", ids: ["kit/set"] }); await merge("candidate", "kit/a", "kit/c"); expect((await g.ui("kit/set")).pick).toBeUndefined();
    // an entry left by an older studio is not taken over either
    await g.org({ op: "unmerge", ids: ["kit/set"] }); (g.s.overlay.data.ui ??= {})["kit/set"] = { state: "approved" };
    await merge("state", "kit/c", "kit/d"); expect(await g.ships()).toEqual([]);
  });
  it("one member taken out of an approved item: the rest is reviewed again", async () => {
    for (const x of ["a", "b"]) put(`ui/kit/${x}.png`); const g = studio();
    await g.org({ op: "merge", ids: ["kit/a", "kit/b"], into: "icon/gem", as: "state" }); await g.approveUi("icon/gem");
    await g.org({ op: "unmerge", ids: ["kit/b"] }); expect((await g.ui("icon/gem")).state).toBe("pending"); expect(await g.ships()).toEqual([]);
  });
  it("unmerging an item that was sent back: the member it was about stays sent back, no member goes back to an older approval", async () => {
    for (const as of ["candidate", "state"]) {
      for (const x of ["a", "b", "c"]) put(`ui/${as}/${x}.png`); const g = studio(); const id = (x: string) => `${as}/${x}`;
      await g.approveUi(id("b")); await g.approveUi(id("c")); await g.org({ op: "merge", ids: [id("b"), id("c")], into: id("set"), as });
      await g.post(`/ui/${as}%2Fset/status`, { state: "redo", ...(as === "candidate" ? { version: "b" } : {}), note: "b is wrong" }); expect(await g.ships()).toEqual([]);
      await g.org({ op: "unmerge", ids: [id("set")] }); expect(await g.ships()).toEqual([]); expect(g.s.overlay.data.ui?.[id("set")]).toBeUndefined();
      expect(await g.ui(id("b"))).toMatchObject({ state: "redo", note: "b is wrong" }); expect((await g.ui(id("c"))).state).toBe(as === "candidate" ? "pending" : "redo");
      expect(g.s.redo().map((x) => x.id)).toContain(id("b"));
    }
  });
  it("the same for one member taken out of an existing item, for an item set to pending, and when the catalog takes the member out", async () => {
    for (const x of ["a", "b", "c", "d"]) put(`ui/kit/${x}.png`); let g = studio(); for (const x of ["a", "b", "c", "d"]) await g.approveUi(`kit/${x}`);
    await g.org({ op: "merge", ids: ["kit/b"], into: "kit/a" }); await g.uiStatus("kit/a", { state: "redo", version: "b", note: "no" }); await g.org({ op: "unmerge", ids: ["kit/b"] });
    expect(await g.ui("kit/b")).toMatchObject({ state: "redo", note: "no" }); const a = await g.ui("kit/a"); expect(a.state).toBe("pending"); expect(a.note ?? "").toBe("");
    await g.org({ op: "merge", ids: ["kit/c", "kit/d"], into: "kit/set", as: "state" }); await g.uiStatus("kit/set", { state: "pending" }); await g.org({ op: "unmerge", ids: ["kit/set"] }); expect(await g.ships()).toEqual([]);
    for (const x of ["e", "f"]) { put(`ui/kit/${x}.png`); g = studio(); await g.approveUi(`kit/${x}`); } expect(await g.ships()).toHaveLength(2);
    put("catalog.yaml", "ui:\n  kit/e: { item: kit/two, state: normal }\n  kit/f: { item: kit/two, state: pressed }\n"); g = studio(); expect(await g.ships()).toEqual(["ui kit/two all variants"]);
    await g.uiStatus("kit/two", { state: "redo", note: "no" }); remove("catalog.yaml"); g = studio(); expect(await g.ships()).toEqual([]);
  });
  it("a merge undone before anyone decided keeps the members' approvals; one that is refused changes nothing", async () => {
    for (const x of ["a", "b", "p", "q"]) put(`ui/kit/${x}.png`); const g = studio(); for (const x of ["a", "b", "p"]) await g.approveUi(`kit/${x}`);
    await g.org({ op: "merge", ids: ["kit/a", "kit/b"], into: "kit/set" }); await g.org({ op: "unmerge", ids: ["kit/set"] }); expect((await g.ships()).length).toBe(3);
    const was = structuredClone(g.s.overlay.data); const r = await g.org({ op: "merge", ids: ["kit/q"], into: "kit/p", labels: { "kit/q": "bad/label" } });
    expect(r).toMatchObject({ done: 0, failed: 1, results: [{ error: expect.stringContaining("invalid label") }] });
    expect({ ui: g.s.overlay.data.ui, org: g.s.overlay.data.org?.ui }).toEqual({ ui: was.ui, org: was.org?.ui }); expect((await g.ui("kit/p")).state).toBe("approved"); expect(await g.ui("kit/q")).toBeDefined();
  });
  it("two sounds of different kinds with one id: each has its own review, and a decision from before goes with the file it was about", async () => {
    let g = studio(); const at = async (id: string) => (await g.get("/audio")).find((a: any) => a.id === id);
    put("audio/sound/boss/v01/A.wav", "roar"); g = studio(); await g.post("/audio/boss/status", { state: "approved", pick: "v01:A" }); await g.org({ op: "classify", domain: "audio", ids: ["boss"], feature: "arena" });
    put("audio/music/boss/v01/A.wav", "drums"); g = studio(); expect(await at("boss")).toBeUndefined();
    expect(await g.ships()).toEqual(["audio sound/boss v01:A"]); expect((await at("music/boss")).state).toBe("pending"); expect((await at("sound/boss")).feature).toBe("arena");
    expect((await g.raw("/audio/boss/status", { state: "approved", pick: "v01:A" })).status).toBe(404); expect((await g.post("/audio", { id: "boss", kind: "voice" })).status).toBe(409);
    expect((await g.post("/audio/music%2Fboss/status", { state: "approved", pick: "v01:A" })).json).toMatchObject({ id: "music/boss", kind: "music", state: "approved" });
    expect((await g.ships()).sort()).toEqual(["audio music/boss v01:A", "audio sound/boss v01:A"]);
    await g.post("/audio/sound%2Fboss/status", { state: "redo", note: "louder" }); expect(await g.ships()).toEqual(["audio music/boss v01:A"]);
    await g.org({ op: "archive", domain: "audio", ids: ["music/boss"] }); expect([(await at("music/boss")).archived, (await at("sound/boss")).archived]).toEqual([true, undefined]);
    remove("audio/music"); g = studio(); expect(await at("boss")).toMatchObject({ kind: "sound", state: "redo", note: "louder" }); // the id is its own again
  });
  it("a request on a sound stays on both when its id becomes shared, until each is decided", async () => {
    let g = studio(); await g.post("/audio/hit/status", { state: "redo", note: "too thin" }); put("audio/voice/hit/v01/A.ogg", "ha"); g = studio();
    expect(g.s.redo().map((x) => [x.id, x.note])).toEqual([["sound/hit", "too thin"], ["voice/hit", "too thin"]]);
    await g.post("/audio/sound%2Fhit/status", { state: "approved", pick: "v01:A" }); expect(await g.ships()).toEqual(["audio sound/hit v01:A"]); expect(g.s.redo().map((x) => x.id)).toEqual(["voice/hit"]);
    remove("audio/voice"); g = studio(); expect(await g.ships()).toEqual(["audio hit v01:A"]);
  });
  it("a slot, an entity or a sound added again under an old id", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v01" });
    await fetchDelete(g, "/entities/ada/slots/idle"); await g.post("/entities/ada/slots", { id: "idle", names: { en: "Idle" } });
    expect((await g.slot()).state).toBe("pending"); expect(await g.ships()).toEqual([]);
    g.s.overlay.ent("bo").concept = { state: "approved" }; g.s.overlay.data.audio.items.ping = { state: "approved", pick: "v01:A" };
    await g.post("/entities", { id: "bo", kind: "asset" }); await g.post("/audio", { id: "ping", kind: "sound" });
    expect(g.s.overlay.data.entities.bo.concept).toBeUndefined(); expect(g.s.overlay.data.audio.items.ping).toBeUndefined();
  });
  const fetchDelete = async (g: G, url: string) => { const [, , id, , sid] = url.split("/"); g.s.removeSlot(id, sid); };
});

describe("files changed inside an approved version", () => {
  it("overwritten in place, also with the same size: pending with a reason, for every type", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.status({ target: "concept", state: "approved", version: "r1/A" });
    await g.post("/audio/hit/status", { state: "approved", pick: "v01:A" }); await g.approveUi("icon/gem"); expect(await g.ships()).toHaveLength(4);
    for (const f of ["entities/ada/anim/idle/v02/2.png", "entities/ada/concept/r1/A.png", "audio/sound/hit/v01/A.ogg", "ui/icon/gem.png"]) { const was = fs.readFileSync(abs(f), "utf8"); put(f, "#".repeat(was.length)); fs.utimesSync(abs(f), new Date(1.1e12), new Date(1.1e12)); }
    expect(await g.ships()).toEqual([]); // the manifest looks at the disk on every call
    g = studio(); for (const [type, id] of [["anim", "ada"], ["concept", "ada"], ["audio", "hit"], ["ui", "icon/gem"]] as const) await waits(g, type, id, "content");
    expect(await g.slot()).toMatchObject({ pick: "v02", stale: { why: "content", files: ["asset-studio/entities/ada/anim/idle/v02/2.png"] } });
    // approved again: another revision under the same pick, so an importer takes the new files
    const before = (await g.get("/approved")).items; expect(before).toEqual([]);
    await g.status({ target: "slot:idle", state: "approved", version: "v02" }); expect(await g.ships()).toEqual(["anim ada/idle v02"]);
  });
  it("the CLI says the same as the server, and why", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.approveUi("icon/gem");
    const data = path.dirname(dataDir); fs.mkdirSync(path.join(data, "projects/g"), { recursive: true });
    fs.writeFileSync(path.join(data, "projects/g/project.yaml"), `id: g\nnames: { en: G }\nadapter: native\nroot: ${JSON.stringify(root)}\nkinds: []\n`);
    const cli = (...args: string[]) => execFileSync(process.execPath, [path.join(import.meta.dirname, "../../../packages/cli/bin/assetcrew"), ...args, "--project", "g"], { env: { ...process.env, ASSETCREW_DATA: data, ASSETCREW_REGISTRY: "", ASSETCREW_PLUGIN_DIRS: "", PORT: "1" }, encoding: "utf8" });
    expect(cli("approved")).toMatch(/^anim +ada\/idle +v02/m);
    put("entities/ada/anim/idle/v03/1.png"); studio(); expect(cli("approved")).toMatch(/^anim +ada\/idle +v02/m); expect(cli("entity", "ls", "--state", "pending")).toMatch(/pending {2}slot idle v03 is new, v02 stays approved$/m); remove("entities/ada/anim/idle/v03");
    put("entities/ada/anim/idle/v02/1.png", "painted over");
    const out = cli("approved"); expect(out).toContain("waiting for review again: anim ada/idle v02: files were overwritten: asset-studio/entities/ada/anim/idle/v02/1.png"); expect(out).toMatch(/^1 approved in/m);
    expect(JSON.parse(cli("approved", "--json", "--type", "anim"))).toMatchObject({ items: [], changed: [{ type: "anim", id: "ada", slot: "idle", why: "content" }] });
    expect(cli("entity", "ls", "--state", "pending")).toMatch(/pending {2}slot idle v02 \(approved before: files were overwritten/);
  }, 60_000);
  it("the revision follows the content, not the version name or the file times", async () => {
    const rev = async (g: G) => (await g.get("/approved")).items[0].rev; const g = studio(); const ok = () => g.status({ target: "slot:idle", state: "approved", version: "v02" });
    await ok(); const a = await rev(g); expect(a).toMatch(/^[0-9a-f]{12}$/); touchAll(); await ok(); expect(await rev(g)).toBe(a);
    put("entities/ada/anim/idle/v02/1.png", "new"); await ok(); expect(await rev(g)).not.toBe(a);
  });
  it("frames added or removed, or another speed", async () => {
    const approve = async () => { const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); expect(await g.ships()).toHaveLength(1); };
    await approve(); put("entities/ada/anim/idle/v02/3.png"); await waits(studio(), "anim", "ada", "files");
    await approve(); remove("entities/ada/anim/idle/v02/3.png"); await waits(studio(), "anim", "ada", "files");
    await approve(); put("entities/ada/anim/idle/v02/meta.json", JSON.stringify({ fps: 30 })); await waits(studio(), "anim", "ada", "playback");
    await approve(); put("entities/ada/anim/idle/v02/meta.json", JSON.stringify({ fps: 30, cost: 0.1, note: "how it was made" })); expect(await studio().ships()).toHaveLength(1);
  });
  it("new file times alone (a git clone, a copied data folder) change nothing, and the files coming back restores the approval", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.approveUi("icon/gem");
    touchAll(); g = studio(); expect(await g.ships()).toHaveLength(2); expect((await g.get("/approved")).changed).toBeUndefined();
    const was = fs.readFileSync(abs("ui/icon/gem.png"), "utf8"); put("ui/icon/gem.png", "x"); expect(await studio().ships()).toHaveLength(1);
    put("ui/icon/gem.png", was); expect(await studio().ships()).toHaveLength(2); // a branch switched back
  });
  it("picking after the files changed does not bring the old approval to another version", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); put("entities/ada/anim/idle/v02/1.png", "x"); expect(await g.ships()).toEqual([]);
    await g.post("/entities/ada/slots/idle/pick", { version: "v01" }); expect(await g.slot()).toMatchObject({ state: "pending" }); expect((await g.slot()).stale).toBeUndefined();
  });
  it("approvals from before files were recorded: what is there at the first start is recorded, with the pick, and later changes are noticed", async () => {
    put("ui/kit/a.png"); put("ui/kit/b.png"); put("catalog.yaml", "ui:\n  kit/a: { item: kit/set, state: normal }\n  kit/b: { item: kit/set, state: pressed }\n");
    fs.mkdirSync(dataDir, { recursive: true });
    const ok = { state: "approved" }; fs.writeFileSync(path.join(dataDir, "overlay.json"), JSON.stringify({ v: 1, entities: { ada: { concept: { pick: { round: 1, key: "A", roundId: "r1" } }, slots: { idle: ok } } },
      ui: { "icon/gem": ok, "kit/a": ok, "kit/b": ok }, audio: { added: {}, archived: [], items: { hit: { ...ok, pick: "v01:A" } } } }));
    const all = ["anim ada/idle v02", "audio hit v01:A", "concept ada r1/A", "ui icon/gem all variants", "ui kit/set all variants"];
    let g = studio(); const saved = JSON.parse(fs.readFileSync(path.join(dataDir, "overlay.json"), "utf8")); // before anything is read or written
    expect(saved.entities.ada.slots.idle).toMatchObject({ pick: "v02", ok: { files: { "asset-studio/entities/ada/anim/idle/v02/1.png": expect.any(String) } } });
    expect((await g.ships()).sort()).toEqual(all); expect((await g.get("/approved")).items.filter((x: any) => !x.rev).map((x: any) => x.id)).toEqual(["kit/set"]); // decided on its members
    put("entities/ada/anim/idle/v03/1.png"); g = studio(); expect((await g.ships()).sort()).toEqual(all); // a newer version does not take the place of the one that shipped
    put("entities/ada/anim/idle/v02/3.png"); put("entities/ada/concept/r1/A.png", "x"); put("audio/sound/hit/v01/A.ogg", "x"); put("ui/icon/gem/hover.png"); put("ui/kit/b.png", "x");
    g = studio(); expect(await g.ships()).toEqual([]); expect((await g.get("/approved")).changed.map((x: any) => `${x.id} ${x.why}`).sort()).toEqual(["ada content", "ada files", "hit content", "icon/gem files"]);
  });
  it("an old approval without files at the first start: listed as missing, and what is written there later is not approved", async () => {
    const ok = { state: "approved" }; fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "overlay.json"), JSON.stringify({ v: 1, entities: { ada: { slots: { idle: { ...ok, pick: "v05" }, jump: ok } } }, ui: { "icon/new": ok }, audio: { added: {}, archived: [], items: { hit: { ...ok, pick: "v07:A" }, step: ok } } }));
    let g = studio(); expect((await g.get("/approved")).items.map((x: any) => [x.id, x.pick, x.files])).toEqual([["ada", "v05", []], ["hit", "v07:A", []]]);
    for (const f of ["entities/ada/anim/idle/v05/1.png", "entities/ada/anim/jump/v01/1.png", "ui/icon/new.png", "audio/sound/hit/v07/A.ogg", "audio/sound/step/v01/A.ogg"]) put(f);
    g = studio(); expect(await g.ships()).toEqual([]);
  });
  it("a game folder that is not there at the first start: its approvals are recorded once it is", async () => {
    fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(path.join(dataDir, "overlay.json"), JSON.stringify({ v: 1, entities: { ada: { slots: { idle: { state: "approved", pick: "v02" } } } } }));
    fs.renameSync(root, `${root}-away`); studio(); fs.renameSync(`${root}-away`, root);
    let g = studio(); expect(await g.ships()).toEqual(["anim ada/idle v02"]); put("entities/ada/anim/idle/v02/1.png", "x"); g = studio(); expect(await g.ships()).toEqual([]);
  });
  it("the asset folder moves: the same files in the same order stay approved, under their new paths and with the same revision", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); await g.status({ target: "concept", state: "approved", version: "r1/A" }); await g.post("/audio/hit/status", { state: "approved", pick: "v01:A" }); await g.approveUi("icon/gem");
    const was = await g.get("/approved"); fs.mkdirSync(path.join(root, "assets")); fs.renameSync(path.join(root, "asset-studio"), path.join(root, "assets/studio"));
    g = studio("assets/studio"); const now = await g.get("/approved");
    expect(now.changed).toBeUndefined(); expect(now.items.map((x: any) => [x.id, x.pick, x.rev])).toEqual(was.items.map((x: any) => [x.id, x.pick, x.rev]));
    expect(now.items[0].paths[0]).toMatch(/^assets\/studio\//); expect(Object.keys(g.s.overlay.data.ui!["icon/gem"].ok!.files)).toEqual(["assets/studio/ui/icon/gem.png"]);
    fs.writeFileSync(path.join(root, "assets/studio/ui/icon/gem.png"), "x"); g = studio("assets/studio"); expect((await g.ships()).length).toBe(3); // still compared
  });
  it("another name or other content is not a move", async () => {
    let g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v02" }); put("ui/kit/ok/normal.png", "same"); g = studio(); await g.approveUi("kit/ok");
    fs.renameSync(abs("ui/kit/ok/normal.png"), abs("ui/kit/ok/pressed.png")); fs.renameSync(abs("entities/ada/anim/idle/v02/2.png"), abs("entities/ada/anim/idle/v02/3.png"));
    g = studio(); expect(await g.ships()).toEqual([]); await waits(g, "anim", "ada", "files");
  });
  it("an overwrite is noticed anywhere in a large file, and when the old file time is put back", async () => {
    const big = Buffer.alloc(9 << 20, 1); fs.writeFileSync(abs("audio/sound/hit/v01/A.ogg"), big); let g = studio();
    await g.post("/audio/hit/status", { state: "approved", pick: "v01:A" }); await g.approveUi("icon/gem"); expect(await g.ships()).toHaveLength(2);
    big.fill(2, 3 << 20, (3 << 20) + 10); fs.writeFileSync(abs("audio/sound/hit/v01/A.ogg"), big); expect(await g.ships()).toEqual(["ui icon/gem all variants"]);
    const gem = abs("ui/icon/gem.png"); const { atime, mtime, size } = fs.statSync(gem); fs.writeFileSync(gem, "#".repeat(size)); fs.utimesSync(gem, atime, mtime);
    expect(await g.ships()).toEqual([]); g = studio(); expect(await g.ships()).toEqual([]);
  });
  it("the overlay holds repo paths, not paths of this machine", async () => {
    const g = studio(); await g.status({ target: "slot:idle", state: "approved", version: "v01" });
    expect(Object.keys(g.s.overlay.data.entities.ada.slots!.idle.ok!.files)).toEqual(["asset-studio/entities/ada/anim/idle/v01/1.png"]); expect(JSON.stringify(g.s.overlay.data)).not.toContain(tmp);
  });
});
