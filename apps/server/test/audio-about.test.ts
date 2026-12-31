import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { projectFromYaml } from "../src/config.ts";
import { Studio } from "../src/studio.ts";
import { startWatch } from "../src/watch.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-about-"));
const put = (rel: string, data: string) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const open = (id: string, layout?: object) => {
  const cfg = projectFromYaml({ id, names: { en: id }, adapter: "native", root: `./${id}`, kinds: [{ id: "enemy", names: { en: "Enemies" }, representation: "image" }], adapterConfig: layout ? { layout } : {} }, path.join(tmp, `${id}.yaml`), path.join(tmp, "data", id))!;
  const { app } = createApp(new Map([[id, cfg]]));
  return async (method: string, url: string, body?: unknown) => (await app.request(`http://localhost:8790/api/p/${id}${url}`, { method, headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined })).json() as any;
};
const byId = (list: any[], id: string) => list.find((a) => a.id === id);

describe("what a sound is for, in any layout", () => {
  it("one file per sound: read from the catalog; a meta.json in the shared folder describes none of them", async () => {
    put("flat/sfx/sound/hit.ogg", "x"); put("flat/sfx/sound/step.ogg", "x"); put("flat/sfx/sound/bare.ogg", "x"); put("flat/sfx/music/theme.ogg", "x");
    put("flat/sfx/meta.json", JSON.stringify({ description: "every sound at once" }));
    put("flat/art/enemy/wolf/concept_r1_A.png", "x"); put("flat/shots/run.png", "x"); put("secret.png", "x");
    put("flat/catalog.yaml", [
      "audio:",
      "  hit: { feature: combat, names: { en: Arrow hit, vi: Trúng tên }, description: { en: An arrow lands on a wolf. }, entity: wolf }",
      "  step: { description: A paw on dry leaves., image: shots/run.png }",
      "  theme: { description: 7, image: ../secret.png }",
      "  added: { description: Rain on the roof. }",
    ].join("\n"));
    const call = open("flat", { base: ".", entity: "art/{kind}/{id}", concept: "{entity}/concept_{round}_{key}.{img}", audio: "sfx/{kind}/{id}.{audio}" });
    const audio = await call("GET", "/audio"); const wolf = byId(await call("GET", "/entities"), "wolf");
    expect(byId(audio, "hit")).toMatchObject({ names: { en: "Arrow hit", vi: "Trúng tên" }, description: { en: "An arrow lands on a wolf." }, entity: "wolf", feature: "combat" });
    expect(wolf.thumb).toBeTruthy(); expect(byId(audio, "hit").image).toBe(wolf.thumb);
    expect(byId(audio, "step").description).toBe("A paw on dry leaves."); expect(byId(audio, "step").image).toMatch(/shots\/run\.png/);
    // wrong types and pictures outside the project are dropped; nothing written = nothing shown
    for (const id of ["theme", "bare"]) { expect(byId(audio, id).description, id).toBeUndefined(); expect(byId(audio, id).image, id).toBeUndefined(); }
    // a sound added in the studio has no folder at all
    await call("POST", "/audio", { id: "added", kind: "sound", names: { en: "Rain" } }); await call("POST", "/audio", { id: "empty", kind: "sound", names: { en: "Empty" } });
    expect(byId(await call("GET", "/audio"), "added").description).toBe("Rain on the roof.");
    // lint names the ones with something to play and no description, and fails on them alone
    const lint = await call("GET", "/org/lint");
    expect(lint.domains.audio.undescribed.sort()).toEqual(["bare", "theme"]); expect(lint.ok).toBe(false);
    await call("DELETE", "/audio/bare"); expect((await call("GET", "/org/lint")).domains.audio.undescribed).toEqual(["theme"]);
  });

  it("one folder per sound without versions: read from that folder, never from the one above", async () => {
    for (const id of ["hit", "step"]) { put(`tk/sfx/${id}/A.ogg`, "x"); put(`tk/sfx/${id}/meta.json`, JSON.stringify({ description: `${id} text` })); }
    put("tk/sfx/meta.json", JSON.stringify({ description: "all" }));
    expect((await open("tk", { base: ".", audio: "sfx/{id}/{take}.{audio}" })("GET", "/audio")).map((a: any) => a.description).sort()).toEqual(["hit text", "step text"]);
    put("one/sfx/sound/hit.ogg", "x"); put("one/sfx/meta.json", JSON.stringify({ description: "all" })); // a single sound does not own the shared folder either
    expect((await open("one", { base: ".", audio: "sfx/{kind}/{id}.{audio}" })("GET", "/audio"))[0].description).toBeUndefined();
  });

  it("an open page hears that the catalog changed", async () => {
    put("live/asset-studio/audio/sound/hit/v01/A.ogg", "x");
    const cfg = projectFromYaml({ id: "live", names: { en: "live" }, adapter: "native", root: "./live", kinds: [] }, path.join(tmp, "live.yaml"), path.join(tmp, "data", "live"))!;
    const s = new Studio(cfg); const seen: string[] = []; s.emitExternal = (e: any) => { seen.push(e.detail.path); }; const stop = startWatch(s);
    try {
      expect(s.audio()[0].description).toBeUndefined();
      put("live/asset-studio/catalog.yaml", "audio:\n  hit: { description: A thump. }\n"); // did not exist before
      await vi.waitFor(() => expect(seen).toContain("asset-studio/catalog.yaml"), { timeout: 12_000, interval: 50 });
      expect(s.audio()[0].description).toBe("A thump.");
    } finally { stop(); }
  }, 15_000);

  it("one folder per sound: its meta.json wins field by field, the catalog fills the rest", async () => {
    const A = "std/asset-studio/audio";
    put(`${A}/sound/click/v01/A.ogg`, "x"); put(`${A}/sound/click/meta.json`, JSON.stringify({ description: { en: "From the folder." } }));
    put(`${A}/sound/pop/v01/A.ogg`, "x"); put(`${A}/sound/pop/meta.json`, "{ broken");
    // two kinds with one id: the catalog key is <kind>/<id>
    put(`${A}/sound/boss/v01/A.ogg`, "x"); put(`${A}/music/boss/v01/A.ogg`, "x");
    put("std/asset-studio/catalog.yaml", "audio:\n  click: { feature: menus, names: { en: Click }, description: From the catalog. }\n  pop: { feature: menus, description: A bubble. }\n  sound/boss: { feature: boss, description: It roars. }\n  music/boss: { feature: boss, description: Its music. }\n");
    const call = open("std"); const audio = await call("GET", "/audio");
    expect(byId(audio, "click")).toMatchObject({ names: { en: "Click" }, description: { en: "From the folder." } });
    expect(byId(audio, "pop").description).toBe("A bubble.");
    expect([byId(audio, "sound/boss").description, byId(audio, "music/boss").description]).toEqual(["It roars.", "Its music."]);
    expect(await call("GET", "/org/lint")).toMatchObject({ ok: true, domains: { audio: { undescribed: [] } } });
  });
});
