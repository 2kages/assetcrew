import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { nativeAdapter } from "../src/adapters/native.ts";
import { startWatch } from "../src/watch.ts";
import { slashes, testApp } from "./helpers.ts";

// Send back → fix → approve, on the bundled demo with its own data dir. In the seed, Gloamling's death is redo; Thornhound's
// walk was sent back on v01 and v02 answers it, while its animation stage rolls up to missing.
const t = testApp();
afterAll(() => t.cleanup());
const api = (s: string) => `/api/p/lanternwood${s}`;
const call = async (method: string, url: string, body?: unknown) => { const r = await t.call(method, url, body); expect(r.status, `${method} ${url} ${r.text.slice(0, 200)}`).toBeLessThan(300); return r.json; };

const cli = path.join(import.meta.dirname, "../../../packages/cli/bin/assetcrew");
const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args, "--project", "lanternwood"], { env: { ...process.env, ASSETCREW_DATA: t.tmp, PORT: "1" }, maxBuffer: 32 * 1024 * 1024 }).then((r) => r.stdout);

describe("what was sent back is easy to find", () => {
  const HOUND = { target: "slot:walk", state: "pending", version: "v02", redoOn: "v01", answeredBy: "v02", note: expect.stringMatching(/^Feet slide/), path: "asset-studio/entities/thornhound/anim/walk/v02" };
  it("the state filter finds a single slot, with its version and note; an answered one is pending", async () => {
    const list = await call("GET", api("/entities?state=redo"));
    expect(list.find((e: any) => e.id === "gloamling").matches).toEqual([{ target: "slot:death", state: "redo", version: "v01", redoOn: "v01", note: expect.stringMatching(/^Dissolve/), path: "asset-studio/entities/gloamling/anim/death/v01" }]);
    expect(list.some((e: any) => e.id === "thornhound")).toBe(false);
    for (const e of list) expect(e.matches.length, e.id).toBeGreaterThan(0);
    const hound = (await call("GET", api("/entities?state=pending"))).find((e: any) => e.id === "thornhound");
    expect(hound.stages.animation).toBe("missing"); // the roll-up hides it
    expect(hound.matches).toContainEqual(HOUND);
    expect(hound.matches).toContainEqual(expect.objectContaining({ target: "concept", state: "pending", version: "r1/C" }));
    expect((await call("GET", api("/entities")))[0].matches).toBeUndefined();
  });

  it("assetcrew entity ls --state prints each slot; assetcrew redo lists every type that needs work, --answered the rest too", async () => {
    expect(await run("entity", "ls", "--state", "redo")).toMatch(/^gloamling .*\n {4}redo {2}slot death v01: Dissolve/m);
    expect(await run("entity", "ls", "--state", "pending")).toMatch(/^thornhound (?:.*\n)*? {4}pending {2}slot walk v02 answers v01: Feet slide/m);
    const items = JSON.parse(await run("redo", "--json"));
    for (const x of [{ type: "anim", id: "gloamling", slot: "death", version: "v01" }, { type: "audio", id: "gloam-death" }, { type: "ui", id: "icon/moonstone" }, { type: "design", id: "layout" }])
      expect(items).toContainEqual(expect.objectContaining({ ...x, note: expect.any(String) }));
    expect(items.some((x: any) => x.id === "thornhound" || x.answeredBy)).toBe(false);
    const text = await run("redo");
    expect(text).toMatch(/anim +gloamling\/death v01 .*\n +Dissolve/); expect(text).toMatch(/5 sent back · 1 answered, waiting for review \(--answered\)\n$/);
    const all = JSON.parse(await run("redo", "--answered", "--json"));
    expect(all).toHaveLength(items.length + 1);
    expect(all.at(-1)).toEqual({ type: "anim", id: "thornhound", kind: "enemy", slot: "walk", version: "v01", answeredBy: "v02", note: HOUND.note, path: HOUND.path });
    expect(await run("redo", "--answered")).toMatch(/thornhound\/walk v01 -> v02 .*\n +answered, waits for review: Feet slide/);
  }, 60_000);

  it("assetcrew approved: readable by default, absolute files with --json; no stub commands left", async () => {
    const text = await run("approved", "--type", "anim");
    expect(text).toMatch(/^anim +bramble\/idle +v01 +asset-studio\/entities\/bramble\/anim\/idle\/v01\/ \(\d+ files\)$/m);
    const m = JSON.parse(await run("approved", "--json"));
    expect(m).toEqual({ ...(await call("GET", api("/approved"))), at: m.at });
    await expect(run("status", "set")).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/unknown command/) });
    expect(await run("--help")).not.toMatch(/stub|not implemented/i);
  }, 60_000);
});

describe("the CLI writes to the server like the studio's own page", () => {
  it("tool run sends the server's Origin and a JSON body", async () => {
    let seen: http.IncomingHttpHeaders = {};
    const srv = http.createServer((q, r) => { seen = q.headers; q.resume(); r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ plugin: "a", tool: "b", media: "image", inputs: ["x.png"], outputs: [], ms: 1 })); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const port = String((srv.address() as import("node:net").AddressInfo).port);
    try { await promisify(execFile)(process.execPath, [cli, "tool", "run", "a/b", "--entity", "bramble", "--project", "lanternwood"], { env: { ...process.env, ASSETCREW_DATA: t.tmp, PORT: port } }); }
    finally { srv.close(); }
    expect(seen).toMatchObject({ host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" });
    expect(seen["sec-fetch-site"]).toBeUndefined();
  }, 60_000);
});

describe("approving closes the note", () => {
  const last = async (entity: string) => (await call("GET", api(`/history?entity=${encodeURIComponent(entity)}`)))[0];
  it("slot: the note leaves the item and stays in the history", async () => {
    const d = await call("POST", api("/entities/thornhound/status"), { target: "slot:walk", state: "approved", version: "v02" });
    expect(d.slots.find((s: any) => s.id === "walk")).toMatchObject({ state: "approved", note: "" });
    expect(await last("thornhound")).toMatchObject({ action: "slot.status", detail: { state: "approved", closedNote: expect.stringMatching(/^Feet slide/) } });
    const walk = (await call("GET", api("/entities/thornhound"))).slots.find((s: any) => s.id === "walk");
    expect([walk.redoOn, walk.answeredBy]).toEqual([undefined, undefined]);
  });
  it("concept, audio, UI and design sections the same way; other states keep the note", async () => {
    await call("POST", api("/entities/wren/status"), { target: "concept", state: "redo", note: "eyes too big" });
    expect((await last("wren")).detail).toMatchObject({ state: "redo", note: "eyes too big" });
    expect((await call("POST", api("/entities/wren/status"), { target: "concept", state: "pending" })).concept.note).toBe("eyes too big");
    expect((await call("POST", api("/entities/wren/status"), { target: "concept", state: "approved" })).concept.note).toBe("");
    expect((await last("wren")).detail.closedNote).toBe("eyes too big");

    expect((await call("POST", api("/audio/gloam-death/status"), { state: "approved", pick: "v01:A" })).note).toBe("");
    expect((await last("gloam-death")).detail.closedNote).toMatch(/synthetic/);
    const moon = (await call("GET", api("/ui"))).components.find((c: any) => c.id === "icon/moonstone"); // has candidates: approving needs a pick
    await call("POST", api("/org/apply"), { ops: [{ op: "pick", id: moon.id, candidate: moon.candidates[0].id }] });
    expect((await call("POST", api(`/ui/${encodeURIComponent("icon/moonstone")}/status`), { state: "approved", files: moon.variants.filter((v: any) => v.candidate === moon.candidates[0].id).map((v: any) => v.path) })).note).toBe("");
    expect((await last("icon/moonstone")).detail.closedNote).toMatch(/egg/);
    const ds = await call("POST", api("/design/layout/status"), { state: "approved" });
    expect(ds.sections.find((s: any) => s.id === "layout").note).toBe("");
  });
  it("a note sent with the approval, or added afterwards, is kept", async () => {
    const post = (b: object) => call("POST", api("/entities/wren/status"), { target: "slot:idle", ...b }).then((d) => d.slots.find((s: any) => s.id === "idle").note);
    await post({ state: "redo", note: "slower" });
    expect(await post({ state: "approved", version: "v02", note: "good now" })).toBe("good now");
    expect((await last("wren")).detail).toMatchObject({ note: "good now", closedNote: "slower" });
    expect(await post({ state: "approved" })).toBe("good now");
  });
  it("bulk approval records the closed notes in its one event", async () => {
    await call("POST", api("/org/apply"), { ops: [{ op: "status", domain: "ui", ids: ["icon/ember"], state: "redo", note: "too dark" }] });
    await call("POST", api("/org/apply"), { ops: [{ op: "status", domain: "ui", ids: ["icon/ember"], state: "approved", on: { "icon/ember": { files: ["asset-studio/ui/icon/ember.png"] } } }] });
    expect((await call("GET", api("/ui"))).components.find((c: any) => c.id === "icon/ember").note).toBe("");
    expect((await call("GET", api("/history")))[0]).toMatchObject({ action: "org.apply", detail: { closedNotes: [{ domain: "ui", id: "icon/ember", note: "too dark" }] } });
  });
});

describe("a slot mention honours the version it was given", () => {
  const resolve = (m: object) => t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "slot", id: "thornhound", slot: "walk", label: "x", ...m }] });
  it("given version, else the pick; an unknown one is refused", async () => {
    const v1 = slashes((await resolve({ version: "v01" })).json.text); // v02 was approved above
    expect(v1).toMatch(/version: v01/); expect(v1).toMatch(/pick: v02/); expect(v1).toMatch(/anim\/walk\/v01$/m);
    expect((await resolve({})).json.text).toMatch(/version: v02/);
    expect((await resolve({ version: "v99" })).status).toBe(400);
  });
});

describe("a concept mention honours the version it was given", () => {
  const text = async (version?: string) => { const r = await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "concept", id: "bramble", label: "x", ...(version ? { version } : {}) }] }); return r.status === 200 ? slashes(r.json.text) : r.status; };
  it("an option, in the long form and the form the @ button sends; without one the pick; an unknown one is refused", async () => {
    for (const v of ["r1/B", "r1B"]) { const x = await text(v); expect(x).toMatch(/version: r1\/B/); expect(x).toMatch(/pick: r2\/A/); expect(x).toMatch(/concept\/r1\/B\.\w+$/); }
    expect(await text()).toMatch(/concept\/r2\/A\.\w+$/m);
    expect(await text("r1")).toMatch(/concept\/r1$/);
    expect(await text("r9/A")).toBe(400);
  });
});

describe("a layout folder missing at start", () => {
  it("is watched once it appears, and again after it was removed", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-late-")); fs.mkdirSync(path.join(root, "asset-studio/entities"), { recursive: true });
    const cfg: any = { id: "late", names: { en: "Late" }, adapter: "native", root, readOnly: true, adapterConfig: {}, dataDir: path.join(root, "data"), kinds: [] };
    const adapter = nativeAdapter(cfg); const seen: string[] = [];
    const stop = startWatch({ cfg, adapter, emitExternal: (e: any) => seen.push(e.detail.path) } as any);
    const event = async (what: string) => { for (let i = 0; i < 200 && !seen.some((p) => p.startsWith("asset-studio/maps")); i++) await new Promise((r) => setTimeout(r, 100)); expect(seen.some((p) => p.startsWith("asset-studio/maps")), what).toBe(true); seen.length = 0; };
    const maps = path.join(root, "asset-studio/maps");
    try {
      expect(adapter.maps()).toEqual([]);
      fs.mkdirSync(maps); fs.writeFileSync(path.join(maps, "one.png"), "x");
      await event("folder appeared"); expect(adapter.maps().map((m) => m.id)).toEqual(["one"]);
      await new Promise((r) => setTimeout(r, 1500)); seen.length = 0; // late events of the first write
      fs.writeFileSync(path.join(maps, "two.png"), "x"); await event("new file in it");
      fs.rmSync(maps, { recursive: true }); await event("folder removed");
      await new Promise((r) => setTimeout(r, 1500)); seen.length = 0;
      fs.mkdirSync(maps); fs.writeFileSync(path.join(maps, "three.png"), "x"); await event("folder back");
    } finally { stop(); fs.rmSync(root, { recursive: true, force: true }); }
  }, 90_000);
});
