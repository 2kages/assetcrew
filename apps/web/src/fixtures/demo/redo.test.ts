import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { uiOnScreen } from "../../../../../packages/schema/src/redo";
import { onScreen } from "../../components/Review";
import { shownPick } from "../../pages/Audio";
import { Demo, type Snapshot } from "./handler";

/** The redo loop and what an approval covers, in the online demo and on the real server: same answers, same history. */
let build: any; let server: { url: string; tmp: string; stop(): Promise<void> }; let snap: Snapshot;
beforeAll(async () => {
  build = await import(/* @vite-ignore */ pathToFileURL(join(__dirname, "../../../../../scripts/build-demo.mjs")).href);
  server = await build.startServer(); snap = await build.takeSnapshot(server);
}, 90_000);
afterAll(() => server?.stop());

const P = "/api/p/lanternwood", e = `${P}/entities`;
const both = async (demo: Demo, method: string, path: string, body?: unknown) => {
  const r = await fetch(server.url + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  let mine: any; try { mine = JSON.parse(JSON.stringify(demo.handle(method, path, body))); } catch { mine = undefined; }
  expect(mine !== undefined, `${method} ${path} ${JSON.stringify(body)}`).toBe(r.ok);
  if (r.ok) expect(mine, `${path} ${JSON.stringify(body)}`).toEqual(build.scrub(await r.json(), server.tmp));
  return mine;
};

it("sends back a named version, keeps an answered request until it is approved, and logs what approval closed", async () => {
  const demo = new Demo(snap); const slot = (d: any, id: string) => d.slots.find((s: any) => s.id === id);
  const status = (id: string, b: object) => both(demo, "POST", `${e}/${id}/status`, b); const walk = { target: "slot:walk" };
  expect(slot(await both(demo, "GET", `${e}/thornhound`), "walk")).toMatchObject({ state: "pending", redoOn: "v01", answeredBy: "v02" });
  expect(slot(await status("thornhound", { ...walk, state: "pending", note: "paws?" }), "walk")).toMatchObject({ redoOn: "v01", answeredBy: "v02", note: "paws?" });
  expect(await status("thornhound", { ...walk, state: "approved" })).toBeUndefined(); // the pick is the version that was sent back: refused by both
  const again = slot(await status("thornhound", { ...walk, state: "redo", version: "v02", note: "still sliding" }), "walk");
  expect(again).toMatchObject({ state: "redo", redoOn: "v02" }); expect(again.answeredBy).toBeUndefined();
  expect(slot(await status("thornhound", { ...walk, state: "redo", note: "worse" }), "walk").redoOn).toBe("v02"); // a saved note is not a new request
  await status("thornhound", { ...walk, state: "redo", version: "v09" }); // refused by both
  expect(slot(await status("thornhound", { ...walk, state: "approved", version: "v01", ...onScreen(snap.projects[0].details.thornhound.slots.find((s) => s.id === "walk")!.versions[0]) }), "walk").redoOn).toBeUndefined();
  expect(slot(await both(demo, "POST", `${e}/thornhound/slots/walk/pick`, { version: "v02" }), "walk").state).toBe("pending"); // v01 was approved

  expect((await status("wren", { target: "concept", state: "redo", version: "r1A", note: "bigger hat" })).concept.redoOn).toBe("r1/A");
  await both(demo, "POST", `${e}/wren/concept/pick`, { round: 1, roundId: "r1", key: "A" });
  await status("bramble", { target: "concept", state: "redo" });
  await both(demo, "POST", `${e}/bramble/concept/pick`, { clear: true });
  await status("bramble", { target: "slot:idle", state: "redo" }); // no version: the pick

  // a request for another version than the approved one leaves that approval alone, until it is sent back itself or another is chosen
  const one = snap.projects[0].details.fennick.concept.rounds.at(-1)!; const [x, y] = one.options; const ref = (o: { key: string }) => `${one.id}/${o.key}`;
  await status("fennick", { target: "concept", state: "approved", version: ref(x), ...onScreen(x) });
  expect((await status("fennick", { target: "concept", state: "redo", version: ref(y), note: "hood" })).concept).toMatchObject({ state: "redo", stillApproved: ref(x) });
  expect((await status("fennick", { target: "concept", state: "redo", version: one.id })).concept.stillApproved).toBeUndefined();
  await status("bramble", { target: "slot:attack", state: "approved", version: "v02", ...onScreen(snap.projects[0].details.bramble.slots.find((s) => s.id === "attack")!.versions[1]) });
  expect(slot(await status("bramble", { target: "slot:attack", state: "redo", version: "v01" }), "attack").stillApproved).toBe("v02");
  await both(demo, "POST", `${e}/bramble/slots/attack/pick`, { version: "v01" });

  const audio = (id: string, b: object) => both(demo, "POST", `${P}/audio/${id}/status`, b);
  expect((await audio("arrow-shot", { state: "redo", version: "v01:A" })).redoOn).toBe("v01:A");
  await audio("arrow-shot", { state: "redo", version: "v77" });
  const shot = snap.projects[0].audio.find((a) => a.id === "arrow-shot")!; const take = (i: number) => ({ version: `v01:${shot.takes[i].id}`, files: [shot.takes[i].path], rev: shot.takes[i].rev });
  await audio("arrow-shot", { state: "approved", ...take(0) }); expect((await audio("arrow-shot", { state: "redo", version: take(1).version })).stillApproved).toBe(take(0).version);
  expect((await audio("arrow-shot", { state: "redo", pick: take(1).version })).stillApproved).toBeUndefined();
  // a whole round, a whole sound version: what the page sends when no option is chosen, no take heard
  expect((await status("wren", { target: "concept", state: "redo", version: "r1" })).concept.redoOn).toBe("r1");
  expect((await audio("arrow-shot", { state: "redo", version: "v01" })).redoOn).toBe("v01");
  await audio("gloam-battle", { state: "redo", note: "no pick: the newest" });
  const gem = `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`;
  await both(demo, "POST", gem, { state: "redo", version: "teal", note: "too teal" }); await both(demo, "POST", gem, { state: "redo", version: "nope" });
  await both(demo, "POST", `${P}/design/layout/status`, { state: "redo", note: "wider" });

  // bulk approval: the notes it closes stay in the history
  await both(demo, "POST", `${P}/org/apply`, { ops: [{ op: "status", domain: "audio", ids: ["arrow-shot", "ui-click"], state: "redo", note: "louder" }] });
  await both(demo, "POST", `${P}/org/apply`, { ops: [{ op: "status", domain: "audio", ids: ["arrow-shot"], state: "approved", on: { "arrow-shot": shownPick(snap.projects[0].audio.find((a) => a.id === "arrow-shot")!) } }, { op: "status", domain: "ui", ids: ["button/primary"], state: "approved", on: { "button/primary": uiOnScreen(snap.projects[0].ui.components.find((c) => c.id === "button/primary")!) } }] });
  const last = (demo.handle("GET", `${P}/history`) as any[])[0];
  expect(last.detail.closedNotes).toEqual([{ domain: "audio", id: "arrow-shot", note: "louder" }, { domain: "ui", id: "button/primary", note: expect.any(String) }]);

  for (const p of ["entities", "audio", "ui", "design", "overview", "entities/thornhound", "entities/wren", "entities/bramble"]) await both(demo, "GET", `${P}/${p}`);
  const h = async (list: any[]) => list.map((x) => [x.action, x.entity, x.detail]);
  expect(await h(demo.handle("GET", `${P}/history`) as any[])).toEqual(await h(await (await fetch(`${server.url}${P}/history`)).json()));
}, 60_000);

it("adds a check to the note that is there, also one typed after the answer; mentions carry the same review note", async () => {
  const demo = new Demo(await build.takeSnapshot(server)); const note = (d: any, id: string) => d.slots.find((s: any) => s.id === id).note;
  const post = (id: string, b: object) => both(demo, "POST", `${e}/${id}/status`, b); const idle = { target: "slot:idle" };
  await post("fennick", { ...idle, state: "redo", version: "v01", note: "" });
  await post("fennick", { ...idle, note: "left ear" }); // the note box saves, and at once the button beside a check
  expect(note(await post("fennick", { ...idle, state: "redo", version: "v01", addNote: "right edge" }), "idle")).toBe("left ear\nright edge");
  const snd = (b: object) => both(demo, "POST", `${P}/audio/stag-stomp/status`, b);
  await snd({ state: "redo", note: "thin" }); expect((await snd({ state: "redo", addNote: "peak" })).note).toBe("thin\npeak");
  await both(demo, "POST", `${P}/ui/${encodeURIComponent("icon/moonstone")}/status`, { state: "redo", addNote: "egg" });
  const lines = (x: string) => x.split("\n").filter((l) => l.startsWith("review note"));
  for (const m of [{ type: "entity", id: "hollow-stag" }, { type: "entity", id: "wren" }, { type: "slot", id: "fennick", slot: "idle", version: "v01" }, { type: "audio", id: "stag-stomp" }]) {
    const body = { mentions: [{ project: "lanternwood", label: "x", ...m }] };
    const r = await fetch(`${server.url}/api/chat/mentions/resolve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(lines((demo.handle("POST", "/api/chat/mentions/resolve", body) as any).text), JSON.stringify(m)).toEqual(lines((await r.json()).text));
  }
});

it("a version the page did not list when it approved another one waits beside the approval, with the same ways out as on the server", async () => {
  const demo = new Demo(await build.takeSnapshot(server)); const now: Snapshot = await build.takeSnapshot(server); const g = now.projects[0];
  const status = (id: string, b: object) => both(demo, "POST", `${e}/${id}/status`, b); const slot = (d: any) => d.slots.find((s: any) => s.id === "attack");
  const vs = g.details.bramble.slots.find((s) => s.id === "attack")!.versions; const v = (i: number, seen?: string[]) => ({ target: "slot:attack", state: "approved", version: vs[i].id, ...onScreen(vs[i]), ...(seen ? { seen } : {}) });
  const isNew = { state: "pending", newer: "v02", stillApproved: "v01" };
  await status("bramble", { target: "slot:attack", state: "redo", version: "v01" }); await status("bramble", v(0)); await status("bramble", { target: "slot:attack", note: "good hands" });
  expect(slot(await status("bramble", v(0, ["v01"])))).toMatchObject({ ...isNew, note: "good hands" });
  await both(demo, "GET", `${P}/entities`); await both(demo, "GET", `${P}/overview`);
  expect(await status("bramble", { target: "slot:attack", state: "approved" })).toBeUndefined(); // names nothing: refused by both
  expect(await status("bramble", v(0, "v01" as never))).toBeUndefined();
  await both(demo, "POST", `${e}/bramble/slots/attack/pick`, { version: "v01" });
  expect(slot(await status("bramble", v(0)))).toMatchObject({ state: "approved", note: "good hands" });
  await status("bramble", v(0, ["v01"])); expect(slot(await status("bramble", { target: "slot:attack", state: "redo", note: "hm" }))).toMatchObject({ state: "redo", redoOn: "v02", stillApproved: "v01" });
  await status("bramble", v(0, ["v01"])); expect(slot(await both(demo, "POST", `${e}/bramble/slots/attack/pick`, { version: "v02" })).newer).toBeUndefined();
  await status("bramble", v(0, ["v01"])); expect(slot(await status("bramble", { target: "slot:attack", state: "pending" })).stillApproved).toBeUndefined();

  const old1 = v(0, ["v01"]); const note = (n: string) => status("bramble", { target: "slot:attack", note: n }); const back = (b: object) => status("bramble", { target: "slot:attack", state: "redo", version: "v02", ...b });
  await status("bramble", v(0)); await note("love it"); await status("bramble", old1); expect(slot(await back({}))).toMatchObject({ note: "", approvedNote: "love it" }); await back({ note: "blur" }); expect(slot(await status("bramble", v(0))).note).toBe("love it");
  await status("bramble", old1); expect(slot(await note("v02 arm"))).toMatchObject({ noteFor: "v02", approvedNote: "love it" });
  expect(slot(await back({ addNote: "cut" }))).toMatchObject({ note: "v02 arm\ncut" }); await status("bramble", old1); await note("v02 leg"); expect(slot(await status("bramble", v(0))).note).toBe("love it");
  await status("bramble", old1); await note("v02 leg"); expect(slot(await status("bramble", v(1))).note).toBe("v02 leg"); await status("bramble", old1); await note("x"); await both(demo, "POST", `${e}/bramble/slots/attack/pick`, { version: "v02" }); await status("bramble", { target: "slot:attack", state: "pending", note: "" });

  const [r1] = g.details.wren.concept.rounds; const first = { target: "concept", state: "approved", version: `${r1.id}/${r1.options[0].key}`, ...onScreen(r1.options[0]), seen: [r1.id] };
  expect((await status("wren", first)).concept).toMatchObject({ state: "pending", newer: "r2" }); await status("wren", { target: "concept", state: "redo" });
  await status("wren", first); await both(demo, "POST", `${e}/wren/concept/pick`, { round: 2, roundId: "r2", key: "A" }); await status("wren", first); await both(demo, "POST", `${e}/wren/concept/pick`, { clear: true });

  const shot = g.audio.find((a) => a.id === "arrow-shot")!; const old = { version: `v01:${shot.takes[0].id}`, files: [shot.takes[0].path], rev: shot.takes[0].rev, seen: ["v01"] };
  const audio = (b: object) => both(demo, "POST", `${P}/audio/arrow-shot/status`, b); const bulk = (op: object) => both(demo, "POST", `${P}/org/apply`, { ops: [{ op: "status", ...op }] });
  expect(await audio({ state: "approved", ...old })).toMatchObject({ state: "pending", newer: "v02", stillApproved: old.version });
  expect((await bulk({ domain: "audio", ids: ["arrow-shot"], state: "approved", on: { "arrow-shot": {} } })).failed).toBe(1);
  await bulk({ domain: "audio", ids: ["arrow-shot"], state: "redo", note: "louder" }); await both(demo, "GET", `${P}/audio`); await audio({ state: "approved", ...old }); await audio({ state: "pending", pick: "v02:A" });

  const gem = g.ui.components.find((c) => c.id === "icon/moonstone")!; const [a, b, c] = gem.candidates!.map((k) => k.id); const on = { version: a, ...uiOnScreen(gem, a), seen: [a, b] };
  await bulk({ domain: "ui", ids: ["icon/moonstone"], state: "approved", on: { "icon/moonstone": on } });
  expect((await both(demo, "GET", `${P}/ui`)).components.find((x: any) => x.id === "icon/moonstone")).toMatchObject({ state: "pending", newer: c, stillApproved: a });
  await both(demo, "POST", `${P}/org/apply`, { ops: [{ op: "pick", id: "icon/moonstone", candidate: c }] }); await both(demo, "GET", `${P}/ui`);
}, 60_000);
