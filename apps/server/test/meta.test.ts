import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { projectFromYaml } from "../src/config.ts";
import { checkMeta } from "../src/meta.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-meta-"));
const put = (rel: string, data: unknown) => { const f = path.join(tmp, "game/asset-studio", rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === "string" ? data : JSON.stringify(data)); };
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const good = { fps: 12, anchor: [0.5, 1.04], loop: true, clip: "idle", model: "m", prompt: "p", note: "n", time: "2026-12-20", cost: 0, seconds: 1.5 };
const fields = Object.keys(good);

describe("metadata warnings of assetcrew lint", () => {
  it("a good file, absent and null fields: nothing to say", () => {
    for (const m of [good, {}, { cost: null, fps: null }, { ...good, own: { extra: 1 } }]) expect(checkMeta(m, fields)).toEqual([]);
  });

  it.each([
    ["anchor", "[128, 240]", "looks like pixels"], ["anchor", "[0.5, 240]", "looks like pixels"], ["anchor", "[0.5]", "not two numbers"], ["anchor", '{"x":0.5,"y":1}', "not two numbers"],
    ["fps", "0", "not a number above 0"], ["fps", "-8", "not a number above 0"], ["fps", "1e999", "not a number above 0"], ["fps", '"12"', "not a number above 0"],
    ["cost", "-0.1", "US dollars"], ["cost", '"$0.10"', "US dollars"], ["seconds", '"2s"', "not a number"],
    ["loop", '"yes"', "true or false"], ["model", "7", "not a text"], ["prompt", "[]", "not a text"], ["note", "{}", "not a text"], ["time", "1766000000", "not a text"], ["clip", "1", "not a text"],
  ])("%s = %s", (field, raw, problem) => {
    expect(checkMeta({ ...good, [field]: JSON.parse(raw) }, fields)).toEqual([{ field, problem: expect.stringContaining(problem) }]);
  });

  it("names the file for every asset type, and leaves the values and `ok` alone", async () => {
    put("entities/wolf/entity.json", { kind: "enemy", feature: "forest" });
    put("entities/wolf/concept/r1/A.png", "x"); put("entities/wolf/concept/r1/round.json", { cost: -1 });
    put("entities/wolf/anim/idle/v01/0001.png", "x"); put("entities/wolf/anim/idle/v01/meta.json", { fps: 0, anchor: [128, 240] });
    put("entities/wolf/anim/idle/v02/0001.png", "x"); put("entities/wolf/anim/idle/v02/meta.json", "{ not json");
    put("audio/sound/howl/v01/A.ogg", "x"); put("audio/sound/howl/v01/meta.json", { model: 1, takes: { A: { seconds: "2" } } });
    put("audio/sound/howl/meta.json", { feature: "forest", description: "A wolf far away." });
    put("maps/marsh.png", "x"); put("maps/marsh.meta.json", { cost: "free" });
    put("ui/icon/coin/normal.png", "x"); put("ui/icon/coin.meta.json", { category: "icon", feature: "shop", note: 3 });
    const cfg = projectFromYaml({ id: "game", names: { en: "game" }, adapter: "native", root: "./game", kinds: [] }, path.join(tmp, "game.yaml"), path.join(tmp, "data"))!;
    const { app } = createApp(new Map([["game", cfg]]));
    const get = async (url: string) => (await app.request(`http://localhost:8790/api/p/game${url}`, { headers: { host: "localhost:8790" } })).json() as any;
    const lint = await get("/org/lint");
    expect(lint.ok).toBe(true);
    expect(lint.metadata.map((w: any) => [w.domain, w.path.replace("asset-studio/", ""), w.field]).sort()).toEqual([
      ["audio", "audio/sound/howl/v01/meta.json", "model"], ["audio", "audio/sound/howl/v01/meta.json", "takes.A.seconds"],
      ["entity", "entities/wolf/anim/idle/v01/meta.json", "anchor"], ["entity", "entities/wolf/anim/idle/v01/meta.json", "fps"],
      ["entity", "entities/wolf/anim/idle/v02/meta.json", ""], ["entity", "entities/wolf/concept/r1/round.json", "cost"],
      ["ui", "ui/icon/coin.meta.json", "note"], [undefined, "maps/marsh.meta.json", "cost"],
    ].sort());
    expect((await get("/entities/wolf")).slots[0].versions[0].media).toMatchObject({ fps: 0, anchor: [128, 240] });
  });
});
