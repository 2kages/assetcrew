import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { testApp } from "./helpers.ts";

// The bundled demo as shipped: a fresh data dir, no writes, so the review state seen here is exactly
// examples/lanternwood/overlay.seed.json. This is the one test that is meant to depend on the seed.
const t = testApp();
afterAll(() => t.cleanup());
const get = async (u: string) => {
  const r = await t.call("GET", u);
  expect(r.status, u).toBe(200);
  return r.json;
};

describe("demo project lanternwood loads as shipped", () => {
  it("is listed with every declared kind populated", async () => {
    const projects = await get("/api/projects");
    expect(projects.map((p: any) => p.id)).toContain("lanternwood");
    const p = projects.find((x: any) => x.id === "lanternwood");
    expect(p.adapter).toBe("native");
    expect(p.kinds.length).toBeGreaterThan(0);
    for (const k of p.kinds) expect(p.counts[k.id], `counts.${k.id}`).toBeGreaterThan(0);
  });

  it("shows the seeded review state", async () => {
    const list = await get("/api/p/lanternwood/entities");
    expect(list.some((e: any) => e.stages.concept === "approved")).toBe(true);
    const redo = list.filter((e: any) => e.stages.animation === "redo");
    expect(redo.length).toBeGreaterThan(0);
    const d = await get(`/api/p/lanternwood/entities/${redo[0].id}`);
    const slot = d.slots.find((s: any) => s.state === "redo");
    expect(slot?.note).toBeTruthy();
    expect((await get("/api/p/lanternwood/audio")).some((a: any) => a.state === "redo" && a.note)).toBe(true);
    // a sent back walk with its answer: v02 waits for review, the note says what it answers
    const hound = await get("/api/p/lanternwood/entities/thornhound");
    expect(hound.slots.find((s: any) => s.id === "walk")).toMatchObject({ state: "pending", redoOn: "v01", answeredBy: "v02", note: expect.stringMatching(/^Feet slide/) });
    // every request in the seed names the version it is about, so a new version answers it (a design section has none)
    const seed = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../../examples/lanternwood/overlay.seed.json"), "utf8"));
    const asked = [...Object.values<any>(seed.entities).flatMap((e) => [e.concept, ...Object.values<any>(e.slots ?? {})]), ...Object.values<any>(seed.audio.items), ...Object.values<any>(seed.ui)].filter((x) => x?.state === "redo");
    expect(asked.length).toBeGreaterThan(3); for (const x of asked) expect(x.redoOn, x.note).toBeTruthy();
    // the seed names no files: what was there at the first start is recorded with its approvals, in the data folder
    const own = JSON.parse(fs.readFileSync(path.join(t.tmp, "lanternwood", "overlay.json"), "utf8"));
    expect(Object.keys(own.entities.bramble.slots.idle.ok.files).length).toBeGreaterThan(1); expect(own.ui["icon/ember"].ok).toBeDefined(); expect(own.audio.items["ui-click"].ok).toBeDefined(); expect(own.maps["mossbridge-hollow"].ok).toBeDefined();
  });

  it("has a non-empty /approved manifest whose files exist", async () => {
    const m = await get("/api/p/lanternwood/approved");
    expect(m.items.length).toBeGreaterThan(0);
    for (const it of m.items) {
      expect(it.files.length, `${it.type} ${it.id}`).toBeGreaterThan(0);
      for (const f of it.files) { expect(path.isAbsolute(f), f).toBe(true); expect(fs.existsSync(f), f).toBe(true); }
    }
    // loop comes from the kind's animSlots when the version's meta.json does not say (project.yaml: hero idle, enemy walk, tower idle);
    // a slot the kind does not define (hollow-stag's idle) has none
    const loops: Record<string, true> = { "hero/idle": true, "enemy/walk": true, "tower/idle": true };
    const anims = m.items.filter((it: any) => it.type === "anim");
    expect(anims.some((it: any) => it.loop)).toBe(true);
    for (const it of anims) expect(it.loop, `${it.id}/${it.slot}`).toBe(loops[`${it.kind}/${it.slot}`]);
  });

  it("has audio, maps, UI and a design system, and serves their files", async () => {
    const audio = await get("/api/p/lanternwood/audio");
    expect(audio.length).toBeGreaterThan(0);
    const maps = await get("/api/p/lanternwood/maps");
    expect(maps.length).toBeGreaterThan(0); expect(new Set(maps.map((m: any) => m.state))).toEqual(new Set(["approved", "pending"]));
    const ui = await get("/api/p/lanternwood/ui");
    expect(ui.components.length).toBeGreaterThan(0);
    const design = await get("/api/p/lanternwood/design");
    expect(design.sections.length).toBeGreaterThan(0);
    for (const u of [audio.find((a: any) => a.takes?.length).takes[0].url, maps[0].image, ui.components[0].variants[0].url]) await get(u);
  });

  it("reads how audio versions and maps were made (version meta.json, map sidecar)", async () => {
    const battle = (await get("/api/p/lanternwood/audio")).find((a: any) => a.id === "gloam-battle");
    // both versions have a meta.json; v01 records only what is known about it (model and note)
    expect(battle.versions.map((v: any) => v.id)).toEqual(["v01", "v02"]);
    expect(battle.versions[0]).toEqual({ id: "v01", model: expect.stringMatching(/General MIDI/), note: expect.any(String) });
    expect(battle.versions[1]).toMatchObject({ model: expect.stringMatching(/ACE-Step/), cost: 0.0111, prompt: expect.any(String), note: expect.any(String), time: expect.any(String) });
    expect(battle.takes.find((x: any) => x.path.includes("/v02/"))).toMatchObject({ seconds: 27.3, cost: 0.0111, model: expect.stringMatching(/ACE-Step/) });
    expect(battle.takes.find((x: any) => x.path.includes("/v01/")).model).toMatch(/General MIDI/);
    const maps = await get("/api/p/lanternwood/maps");
    expect(maps.find((m: any) => m.id === "mossbridge-hollow").made).toMatchObject({ model: expect.stringMatching(/Seedream/), cost: 0.03, prompt: expect.any(String) });
    expect(maps.find((m: any) => m.id === "gloam-marsh").made).toBeUndefined();
  });

  it("reads what an audio item is for (item meta.json: names, description, image, entity)", async () => {
    const audio = await get("/api/p/lanternwood/audio");
    const stomp = audio.find((a: any) => a.id === "stag-stomp");
    expect(stomp).toMatchObject({ names: { en: "Stag stomp", vi: "Hươu dậm chân" }, description: { en: expect.stringMatching(/forehooves/), vi: expect.any(String) }, entity: "hollow-stag" });
    // no image of its own: the picked concept of its entity
    const stag = (await get("/api/p/lanternwood/entities")).find((e: any) => e.id === "hollow-stag");
    expect(stomp.image).toMatch(/^\/files\//); expect(stomp.image).toBe(stag.thumb);
    const click = audio.find((a: any) => a.id === "ui-click");
    expect(click.image).toMatch(/^\/files\/lanternwood\/asset-studio\/ui\/button\/primary\.png$/);
    await get(click.image);
    // the demo shows it on every sound, in both languages, with a picture that loads
    for (const a of audio) { expect(a, a.id).toMatchObject({ names: { en: expect.any(String), vi: expect.any(String) }, description: { en: expect.any(String), vi: expect.any(String) }, image: expect.stringMatching(/^\/files\//) }); await get(a.image); }
    const lint = await get("/api/p/lanternwood/org/lint"); expect(lint.domains.audio.undescribed).toEqual([]); expect(lint.metadata).toBeUndefined();
  });
});
