import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, expect, it } from "vitest";
import { approvedManifest } from "../src/approved.ts";
import { loadProjects, type ProjectConfig } from "../src/config.ts";
import { Studio } from "../src/studio.ts";
import { createApp } from "../src/app.ts";
import type { MapItem } from "../../../packages/schema/src/index.ts";
import { asPage } from "./helpers.ts";

// The review of maps: one set of files per map, no versions (docs/contract.md "What an approval covers", "Notes and redo").
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-maps-")); let n = 0; let root = ""; let dataDir = "";
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const FILE = "asset-studio/maps/marsh.png";
const put = (text: string, rel = FILE) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const overlay = () => JSON.parse(fs.readFileSync(path.join(dataDir, "overlay.json"), "utf8"));
const cfg = (): ProjectConfig => ({ ...loadProjects(path.join(tmp, "none")).get("lanternwood")!, id: "g", root, dataDir, file: undefined, adapterConfig: {} });
/** A server over the files as they are now; `maps`: what a plugin's adapter would list. */
function studio(maps?: MapItem[]) {
  const { app, ctx } = createApp(new Map([["g", cfg()]])); const s = ctx.studios.get("g")!; if (maps) s.adapter = { ...s.adapter, maps: () => maps };
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await app.request(`http://localhost/api/p/g${url}`, { method, headers: { host: "localhost", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() as any };
  };
  const get = async (url: string) => (await call("GET", url)).json; const raw = (b: object, id = "marsh") => call("POST", `/maps/${encodeURIComponent(id)}/status`, b);
  return { s, get, raw, map: async (id = "marsh") => (await get("/maps")).find((m: any) => m.id === id), status: async (b: object, id = "marsh") => raw(await asPage(get, `/maps/${encodeURIComponent(id)}/status`, b), id),
    row: async () => (await get("/overview")).rows.find((r: any) => r.kind === "map").byStage.concept };
}
beforeEach(() => { root = path.join(tmp, `game${n}`); dataDir = path.join(tmp, `data${n++}`); put("one"); put("x", "asset-studio/maps/other.png"); });

it("ships an approved map until its file is replaced; the same file coming back brings the approval back", async () => {
  let g = studio(); expect((await g.get("/approved")).notApproved.map).toBe(2);
  expect((await g.status({ state: "approved" })).json).toMatchObject({ state: "approved", files: [FILE] });
  const item = { type: "map", id: "marsh", kind: "map", pick: "current", paths: [FILE], files: [path.join(root, FILE)], rev: expect.any(String) };
  let m = await g.get("/approved"); expect(m.items).toMatchObject([item]); expect(m.notApproved.map).toBe(1); expect(await g.row()).toMatchObject({ approved: 1, pending: 1 });
  const url = (await g.map()).image; put("two, painted over"); g = studio();
  expect(await g.map()).toMatchObject({ state: "pending", stale: { why: "content", files: [FILE] } }); expect((await g.map()).image).not.toBe(url);
  m = await g.get("/approved"); expect(m.items).toEqual([]); expect(m.changed).toMatchObject([{ type: "map", id: "marsh", why: "content" }]); expect(await g.row()).toMatchObject({ approved: 0, pending: 2 });
  put("one"); g = studio(); expect((await g.map()).state).toBe("approved"); expect((await g.get("/approved")).items).toHaveLength(1);
  expect((await g.status({ state: "pending" })).json.state).toBe("pending"); expect((await g.get("/approved")).items).toEqual([]);
});

it("approves only what was on screen", async () => {
  const g = studio(); const { files, rev } = await g.map();
  expect((await g.raw({ state: "approved" })).status).toBe(409);
  put("two, painted over"); expect((await g.raw({ state: "approved", files, rev })).status).toBe(409); expect((await g.raw({ state: "redo", files, rev })).status).toBe(409);
  expect((await g.raw({ state: "approved", version: "v01" })).status).toBe(400); expect((await g.raw({ state: "great" })).status).toBe(400); expect((await g.raw({ state: "pending" }, "nowhere")).status).toBe(404);
  expect((await g.map()).state).toBe("pending"); expect((await g.get("/history"))).toEqual([]);
});

it("takes an id with a percent sign, as a file name may have", async () => {
  put("x", "asset-studio/maps/snow 50%.png"); put("y", "asset-studio/maps/a%20b.png"); const g = studio();
  for (const id of ["snow 50%", "a%20b"]) expect((await g.status({ state: "approved" }, id)).json).toMatchObject({ id, state: "approved" });
});

it("lists a map that was sent back with its note, until its file is replaced", async () => {
  let g = studio(); await g.status({ state: "approved" }); await g.status({ state: "redo", note: "darker water" }); await g.status({ note: "darker water, please" });
  g = studio(); expect(g.s.redo()).toEqual([{ type: "map", id: "marsh", kind: "map", note: "darker water, please", path: FILE }]); expect(g.s.redo(true)).toEqual([]);
  expect((await g.get("/approved")).items).toEqual([]); expect(await g.row()).toMatchObject({ redo: 1, pending: 1 });
  put("two, darker"); g = studio(); expect(await g.map()).toMatchObject({ state: "pending", note: "darker water, please", answeredBy: expect.stringMatching(/^file-/) });
  expect(g.s.redo()).toEqual([]); expect(g.s.redo(true)).toMatchObject([{ type: "map", id: "marsh", answeredBy: expect.any(String) }]);
  await g.status({ state: "redo", note: "still too bright" }); expect(g.s.redo()).toMatchObject([{ id: "marsh", note: "still too bright" }]);
  put("three"); g = studio(); const done = (await g.status({ state: "approved" })).json; expect(done).toMatchObject({ state: "approved", note: "" }); expect(done.answeredBy).toBeUndefined();
  expect((await g.get("/history"))[0]).toMatchObject({ action: "map.status", entity: "marsh", detail: { state: "approved", closedNote: "still too bright" } });
});

it("records the file of an approval that has none (a seed), and loads an overlay without maps unchanged", async () => {
  const save = (x: object) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(path.join(dataDir, "overlay.json"), JSON.stringify({ v: 1, added: {}, archived: [], entities: {}, audio: { added: {}, archived: [], items: {} }, ...x })); };
  save({}); expect((await studio().map()).state).toBe("pending"); expect(overlay().maps).toBeUndefined();
  save({ maps: { marsh: { state: "approved" } } }); studio(); expect(Object.keys(overlay().maps.marsh.ok.files)).toEqual([FILE]);
  put("two, painted over"); expect((await studio().map()).state).toBe("pending");
});

it("keeps the state an adapter gives until the person decides, and covers its layers", async () => {
  put("tree", "art/tree.png"); put("ground", "art/ground.png");
  const own: MapItem[] = [{ id: "world/1", names: { en: "One" }, state: "approved", note: "from the game", path: "levels", image: "/files/g/art/ground.png", layers: [{ id: "tree", url: "/files/g/art/tree.png", x: 0, y: 0, w: 1, h: 1 }] },
    { id: "bare", names: { en: "Bare" }, state: "redo", path: "levels" },
    { id: "data", names: { en: "Data" }, state: "approved", path: "levels" }]; // approved by the game, no picture: nothing to import
  const g = studio(own); const id = "world/1"; const files = ["art/ground.png", "art/tree.png"];
  expect(await g.map(id)).toMatchObject({ state: "approved", note: "from the game", files }); expect((await g.get("/approved")).items).toMatchObject([{ type: "map", id, paths: files }]);
  expect(g.s.redo()).toMatchObject([{ type: "map", id: "bare" }]); expect((await g.map("bare")).files).toEqual([]); expect((await g.status({ state: "approved" }, "bare")).status).toBe(400);
  await g.status({ state: "redo", note: "no tree" }, id); expect(await g.map(id)).toMatchObject({ state: "redo", note: "no tree" });
  await g.status({ state: "approved" }, id); put("oak tree", "art/tree.png"); g.s.recheck();
  expect(await g.map(id)).toMatchObject({ state: "pending", stale: { why: "content", files: ["art/tree.png"] } });
  expect(own[0].state).toBe("approved"); expect(approvedManifest(new Studio(cfg())).items).toEqual([]);
});

it("takes ids that are names of object members, and never ships a file that is not the map's any more", async () => {
  put("x", "asset-studio/maps/constructor.png"); let g = studio(); expect((await g.status({ state: "approved" }, "constructor")).json.state).toBe("approved");
  expect((Object as any).state).toBeUndefined(); expect(Object.hasOwn(overlay().maps, "constructor")).toBe(true);
  const url = `/files/g/${FILE}`; const map = (image?: string): MapItem => ({ id: "plug", names: { en: "Plug" }, path: image ? FILE : "gone.png", state: "pending", ...(image ? { image } : {}) } as MapItem);
  g = studio([map(url)]); expect((await g.status({ state: "approved" }, "plug")).json.state).toBe("approved");
  put("painted over"); g = studio([map()]); // the adapter names no picture now, and the old file has other content
  for (const i of (await g.get("/approved")).items.filter((i: any) => i.id === "plug")) expect(i).toMatchObject({ files: [], missing: [FILE] });
});
