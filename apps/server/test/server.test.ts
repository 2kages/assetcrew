import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EXAMPLES_DIR } from "../src/util.ts";
import { slashes, testApp, testAppOn } from "./helpers.ts";

const t = testApp();
afterAll(() => t.cleanup());
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// The bundled demo (adapter native): ships with the repo, so these run on every clone.
const DEMO = "lanternwood";
const DEMO_ROOT = path.join(EXAMPLES_DIR, DEMO);
const api = (u: string) => `/api/p/${DEMO}${u}`;
/** path → mtime of every file under the demo folder (assets, project.yaml, overlay.seed.json). */
const demoFiles = () => Object.fromEntries((fs.readdirSync(DEMO_ROOT, { recursive: true }) as string[]).sort()
  .map((f) => [f, fs.statSync(path.join(DEMO_ROOT, f)).mtimeMs]));

describe("files", () => {
  it("blocks path traversal", async () => {
    // "../" and "%2e%2e/" are normalised away by the URL parser before routing; only encoded slashes reach the handler.
    expect((await t.call("GET", `/files/${DEMO}/../../etc/passwd`)).text).not.toContain("root:");
    for (const p of [`/files/${DEMO}/..%2f..%2fetc/passwd`, `/files/${DEMO}/~overlay%2f..%2f..%2f..%2fetc%2fpasswd`]) {
      const r = await t.call("GET", p);
      expect([400, 403, 404]).toContain(r.status);
      expect(r.text).not.toContain("root:");
    }
    expect((await t.call("GET", `/files/${DEMO}/%2e%2e%2f%2e%2e%2fetc%2fpasswd`)).status).toBe(403);
  });
  it("serves a file and a resized thumbnail", async () => {
    const d = (await t.call("GET", api("/entities/bramble"))).json;
    const u = d.thumb as string;
    expect((await t.call("GET", u)).status).toBe(200);
    const small = await t.call("GET", `${u}?w=64`); expect(small.status).toBe(200);
    expect(small.res.headers.get("content-type")).toBe("image/webp");
  });
});

describe("overlay", () => {
  it("writes then reads back (pick, status, slot, entity, audio), never touching the repo", async () => {
    const before = demoFiles();
    expect(Object.keys(before)).toContain("overlay.seed.json");
    const d = (await t.call("GET", api("/entities/wren"))).json;
    const other = d.concept.rounds.find((r: any) => r.round !== d.concept.pick.round);
    const p = await t.call("POST", api("/entities/wren/concept/pick"), { round: other.round, key: other.options[0].key });
    expect(p.json.concept.pick).toMatchObject({ round: other.round, key: other.options[0].key });
    expect((await t.call("GET", api("/entities/wren"))).json.concept.pick.round).toBe(other.round);
    const s = await t.call("POST", api("/entities/wren/status"), { target: "slot:attack", state: "redo", note: "x" });
    expect(s.json.slots.find((x: any) => x.id === "attack")).toMatchObject({ state: "redo", note: "x" });
    expect((await t.call("GET", api("/entities?kind=hero"))).json.find((e: any) => e.id === "wren").stages.animation).toBe("redo");
    const slot = await t.call("POST", api("/entities/wren/slots"), { id: "dance", names: { en: "Dance" } });
    expect(slot.json.slots.find((x: any) => x.id === "dance")).toMatchObject({ custom: true, state: "missing" });
    const rm = await t.call("DELETE", api("/entities/wren/slots/dance")); expect(rm.json.slots.some((x: any) => x.id === "dance")).toBe(false);
    expect((await t.call("POST", api("/entities"), { id: "hero_test", kind: "hero", names: { en: "Test" } })).status).toBe(201);
    const heroKind = (await t.call("GET", "/api/projects")).json.find((x: any) => x.id === DEMO).kinds.find((k: any) => k.id === "hero");
    expect((await t.call("GET", api("/entities/hero_test"))).json.slots.map((x: any) => x.id)).toEqual(heroKind.animSlots.map((x: any) => x.id));
    await t.call("DELETE", api("/entities/hero_test"));
    expect((await t.call("GET", api("/entities"))).json.some((e: any) => e.id === "hero_test")).toBe(false);
    expect((await t.call("GET", api("/entities?archived=true"))).json.some((e: any) => e.id === "hero_test")).toBe(true);
    await t.call("POST", api("/entities/hero_test/restore"));
    expect((await t.call("GET", api("/entities"))).json.some((e: any) => e.id === "hero_test")).toBe(true);
    expect((await t.call("POST", api("/audio"), { id: "snd_test", kind: "sound", names: { en: "T" } })).status).toBe(201);
    expect((await t.call("POST", api("/audio/snd_test/status"), { state: "approved" })).status).toBe(409); // no take yet: nothing to approve
    expect((await t.call("POST", api("/audio/snd_test/status"), { state: "pending" })).json.state).toBe("pending");
    expect((await t.call("GET", api("/history?entity=wren"))).json[0].action).toBe("slot.remove");
    expect(fs.existsSync(path.join(t.tmp, DEMO, "overlay.json"))).toBe(true); // the writes went to the studio data dir
    expect(demoFiles()).toEqual(before);
  });
  it("rejects bad input", async () => {
    expect((await t.call("POST", api("/entities"), { id: "../x", kind: "hero" })).status).toBe(400);
    expect((await t.call("POST", api("/entities"), { id: "ok1", kind: "nope" })).status).toBe(400);
    expect((await t.call("POST", api("/entities/bramble/status"), { target: "concept", state: "bogus" })).status).toBe(400);
    expect((await t.call("GET", api("/entities/zzz"))).status).toBe(404);
  });
  it("saves an edit as a new version without touching the base", async () => {
    const before = demoFiles();
    const base = (await t.call("GET", api("/entities/bramble"))).json.slots.find((s: any) => s.id === "idle").versions.map((v: any) => v.id);
    const r = await t.call("POST", api("/entities/bramble/edits"), { target: "slot:idle", base: base[0], png: PNG, note: "erase" });
    const versions = r.json.slots.find((s: any) => s.id === "idle").versions;
    expect(versions.map((v: any) => v.id).slice(0, base.length)).toEqual(base);
    const v = versions.at(-1);
    expect(v.model).toBe("edit"); expect(v.id).not.toBe(base.at(-1));
    expect(v.media.urls[0]).toContain("/~overlay/");
    expect((await t.call("GET", v.media.urls[0])).status).toBe(200);
    expect(demoFiles()).toEqual(before);
  });
});

describe("auth", () => {
  it("rejects foreign Host without key and foreign Origin locally", async () => {
    expect((await t.call("GET", "/api/projects", undefined, { host: "evil.example.com" })).status).toBeGreaterThanOrEqual(401);
    expect((await t.call("GET", "/api/projects", undefined, { origin: "http://evil.example.com" })).status).toBe(403);
    expect((await t.call("GET", "/api/projects", undefined, { origin: "http://localhost:5320" })).status).toBe(403); // another port is another site
    expect((await t.call("GET", "/api/projects", undefined, { origin: "http://localhost:8790" })).status).toBe(200);
    // a local Host header does not make a proxied request local
    expect((await t.call("GET", "/api/projects", undefined, { "x-forwarded-for": "203.0.113.9" })).status).toBeGreaterThanOrEqual(401);
  });

  it("remote: ?key= redirects with the cookie, and the cookie then opens the API", async () => {
    const kf = path.join(t.tmp, "key"); fs.writeFileSync(kf, "s3cret-key\n");
    const prev = process.env.ASSETCREW_KEY_FILE; process.env.ASSETCREW_KEY_FILE = kf;
    try {
      const remote = { host: "studio.example.com", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" };
      expect((await t.app.request("/api/projects", { headers: remote })).status).toBe(401);
      expect((await t.app.request("/?key=wrong", { headers: remote })).status).toBe(401);
      const r = await t.app.request("/entities?x=1&key=s3cret-key", { headers: remote });
      expect(r.status).toBe(302);
      expect(r.headers.get("location")).toBe("/entities?x=1");
      const cookie = r.headers.get("set-cookie") ?? "";
      expect(cookie).toMatch(/assetcrew_key=s3cret-key/); expect(cookie).toMatch(/HttpOnly/i); expect(cookie).toMatch(/Secure/i);
      const ok = await t.app.request("/api/projects", { headers: { ...remote, cookie: "assetcrew_key=s3cret-key" } });
      expect(ok.status).toBe(200);
    } finally { if (prev === undefined) delete process.env.ASSETCREW_KEY_FILE; else process.env.ASSETCREW_KEY_FILE = prev; }
  });
});

describe("S1: thumbnail follows the merged concept pick", () => {
  it("list, detail and @mention use the picked image", async () => {
    const d = (await t.call("GET", api("/entities/bramble"))).json;
    const other = d.concept.rounds.find((r: any) => r.round !== d.concept.pick.round);
    const picked = other.options[0];
    await t.call("POST", api("/entities/bramble/concept/pick"), { round: other.round, key: picked.key });
    const detail = (await t.call("GET", api("/entities/bramble"))).json;
    const row = (await t.call("GET", api("/entities?kind=hero"))).json.find((e: any) => e.id === "bramble");
    expect(detail.thumb).toBe(picked.url); expect(row.thumb).toBe(picked.url);
    expect(d.thumb).not.toBe(picked.url);
    const m = await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: DEMO, type: "entity", id: "bramble", label: "Bramble" }] });
    expect(slashes(m.json.text)).toContain(picked.path);
    await t.call("POST", api("/entities/bramble/concept/pick"), { round: d.concept.pick.round, key: d.concept.pick.key });
    expect((await t.call("GET", api("/entities/bramble"))).json.thumb).toBe(d.thumb);
  });
  it("an edit option picked as concept becomes the thumbnail", async () => {
    const r = await t.call("POST", api("/entities/fennick/edits"), { target: "concept", base: "x", png: PNG });
    const round = r.json.concept.rounds.at(-1);
    await t.call("POST", api("/entities/fennick/concept/pick"), { round: round.round, key: round.options[0].key });
    expect((await t.call("GET", api("/entities/fennick"))).json.thumb).toBe(round.options[0].url);
  });
});

describe("S2: audio pick validation, clear and persistence", () => {
  const url = api("/audio/arrow-shot/status");
  const get = async (tt = t) => (await tt.call("GET", api("/audio"))).json.find((a: any) => a.id === "arrow-shot");
  it("rejects a pick whose version or take does not exist", async () => {
    const a = await get(); const base = a.pick as string; expect(base).toMatch(/^v\d+:/);
    for (const bad of ["v999:A", "v01:Z", "A", "build:A"]) expect((await t.call("POST", url, { state: "approved", pick: bad })).status).toBe(400);
    expect((await get()).pick).toBe(base);
  });
  it("accepts the real take, keeps the pick when pick is absent, clears it with null, and survives a restart", async () => {
    const base = (await get()).pick as string;
    expect((await t.call("POST", url, { state: "redo" })).json.pick).toBe(base); // absent = unchanged
    const cleared = await t.call("POST", url, { state: "redo", pick: null });
    expect(cleared.status).toBe(200); expect(cleared.json.pick).toBeUndefined();
    const t2 = testAppOn(t);
    expect((await get(t2)).pick).toBeUndefined();
    expect((await t2.call("POST", url, { state: "approved", pick: base })).json.pick).toBe(base);
    expect((await get(testAppOn(t))).pick).toBe(base);
  });
});

describe("S4: family merges base members with overlay entities", () => {
  it("every member sees the same ordered list, including a new overlay member", async () => {
    const before = (await t.call("GET", api("/entities/wren"))).json.family.map((f: any) => f.id);
    const add = await t.call("POST", api("/entities"), { id: "review_branch_a", kind: "hero", names: { en: "Branch" }, group: "Wardens", level: 2 });
    expect(add.status).toBe(201);
    const ids = async (id: string) => (await t.call("GET", api(`/entities/${id}`))).json.family.map((f: any) => f.id);
    const want = await ids("review_branch_a");
    expect(want).toEqual(expect.arrayContaining([...before, "review_branch_a"])); expect(want).toHaveLength(before.length + 1);
    for (const id of before) expect(await ids(id)).toEqual(want);
  });
});

describe("S5: kind.page drives overview and counts; every counted kind has a KindDef", () => {
  for (const pid of [DEMO]) it(`${pid}: counts and overview rows only use declared kinds, maps/ui follow page`, async () => {
    const info = (await t.call("GET", "/api/projects")).json.find((p: any) => p.id === pid);
    const kinds = new Map<string, any>(info.kinds.map((k: any) => [k.id, k]));
    for (const k of Object.keys(info.counts)) expect(kinds.has(k), `counts.${k} has no KindDef`).toBe(true);
    const mk = info.kinds.find((k: any) => k.page === "maps")?.id, uk = info.kinds.find((k: any) => k.page === "ui")?.id;
    expect(mk).toBeTruthy(); expect(uk).toBeTruthy();
    expect(info.counts[mk]).toBe((await t.call("GET", `/api/p/${pid}/maps`)).json.length);
    expect(info.counts[uk]).toBe((await t.call("GET", `/api/p/${pid}/ui`)).json.components.length);
    const ov = (await t.call("GET", `/api/p/${pid}/overview`)).json;
    for (const r of ov.rows) expect(kinds.has(r.kind)).toBe(true);
    const entities = (await t.call("GET", `/api/p/${pid}/entities`)).json;
    expect(entities.every((e: any) => (kinds.get(e.kind)?.page ?? "entities") === "entities")).toBe(true);
  });
  it("studio code has no hard-coded page kinds", () => {
    expect(fs.readFileSync(path.join(import.meta.dirname, "../src/studio.ts"), "utf8")).not.toMatch(/counts\.(map|ui)|rows\.get\("(map|ui)"\)|bump\("(map|ui)"/);
  });
});


describe("web #2: ui status", () => {
  it("POST /ui/:id/status sets the state of a component whose id contains a slash", async () => {
    const c = (await t.call("GET", api("/ui"))).json.components[0];
    expect(c.id).toContain("/");
    const r = await t.call("POST", api(`/ui/${c.id}/status`), { state: "approved", files: c.variants.map((v: any) => v.path), note: "ok" });
    expect(r.status).toBe(200); expect(r.json).toMatchObject({ id: c.id, state: "approved", note: "ok" });
    expect((await t.call("GET", api("/ui"))).json.components.find((x: any) => x.id === c.id).state).toBe("approved");
    expect((await t.call("POST", api(`/ui/${encodeURIComponent(c.id)}/status`), { state: "redo" })).json.state).toBe("redo");
    expect((await t.call("POST", api(`/ui/${c.id}/status`), { state: "nope" })).status).toBe(400);
    expect((await t.call("POST", api("/ui/zz/none/status"), { state: "redo" })).status).toBe(404);
  });
});

describe("web #3: ConceptOption.model", () => {
  it("editor options carry model:'edit', base options do not", async () => {
    const r = await t.call("POST", api("/entities/wren/edits"), { target: "concept", base: "x", png: PNG });
    const rounds = r.json.concept.rounds;
    expect(rounds.at(-1).options[0]).toMatchObject({ model: "edit" });
    expect(rounds[0].options[0].model).toBeUndefined();
  });
});

describe("web #4: unique round id; #5: pick ≠ approve", () => {
  for (const pid of [DEMO])
    it(`ConceptRound.id is unique per entity: ${pid}`, async () => {
      const list = (await t.call("GET", `/api/p/${pid}/entities`)).json;
      expect(list.length).toBeGreaterThan(0);
      for (const e of list) {
        const d = (await t.call("GET", `/api/p/${pid}/entities/${e.id}`)).json;
        const ids = d.concept.rounds.map((r: any) => r.id), nums = d.concept.rounds.map((r: any) => r.round);
        expect(new Set(ids).size, `${pid}/${e.id} ids`).toBe(ids.length);
        expect(new Set(nums).size, `${pid}/${e.id} round numbers`).toBe(nums.length);
      }
    });
  it("round is still accepted when unambiguous", async () => {
    const d = (await t.call("GET", api("/entities/hollow-stag"))).json;
    const r = d.concept.rounds.find((x: any) => x.round !== d.concept.pick.round);
    expect((await t.call("POST", api("/entities/hollow-stag/status"), { target: "concept", state: "approved" })).json.concept.state).toBe("approved");
    const p = await t.call("POST", api("/entities/hollow-stag/concept/pick"), { round: r.round, key: r.options[0].key });
    expect(p.status).toBe(200); expect(p.json.concept.pick).toMatchObject({ round: r.round, roundId: r.id, key: r.options[0].key });
    expect(p.json.concept.state).toBe("pending"); // picking another option does not keep the approval
  });
});
