import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { projectFromYaml } from "../src/config.ts";
import { isoTime, timeFields } from "../src/util.ts";

// Generation times feed "new since last visit" and the date filters (docs/organize.md): a meta / sidecar `time` wins over
// the file's modification time, and every generation of an item is listed in `times`.
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-times-"));
const G = "game/asset-studio";
const put = (rel: string, data: string | Buffer = PNG, mtime?: string) => {
  const f = path.join(tmp, G, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data);
  if (mtime) fs.utimesSync(f, new Date(mtime), new Date(mtime));
};

// UI: one file dated by its mtime only, one by its sidecar (its mtime is "now", as after a copy), one item with candidates made on two days
put("ui/dated/old.png", PNG, "2026-12-01T10:00:00Z");
put("ui/dated/gen.png");
put("ui/dated/gen.meta.json", JSON.stringify({ model: "m", time: "2026-12-18T09:30:12Z" }));
put("ui/shop/banner/r1/normal.png", PNG, "2026-12-10T08:00:00Z");
put("ui/shop/banner/r2/normal.png", PNG, "2026-12-19T23:59:00Z");
// entity: round 1 dated by mtime, round 2 by round.json, an animation version by meta.json
put("entities/fox/entity.json", JSON.stringify({ kind: "enemy" }));
put("entities/fox/concept/r1/A.png", PNG, "2026-12-02T12:00:00Z");
put("entities/fox/concept/r2/A.png");
put("entities/fox/concept/r2/round.json", JSON.stringify({ model: "m", time: "2026-12-15T07:00:00Z" }));
put("entities/fox/anim/idle/v1/0.png"); put("entities/fox/anim/idle/v1/1.png");
put("entities/fox/anim/idle/v1/meta.json", JSON.stringify({ fps: 12, time: "2026-12-16T05:00:00Z" }));
// audio: v01 dated by its meta.json, v02 by mtime
put("audio/sound/click/v01/a.ogg", "x"); put("audio/sound/click/v01/meta.json", JSON.stringify({ time: "2026-12-05T01:00:00Z" }));
put("audio/sound/click/v02/a.ogg", "x", "2026-12-06T02:00:00Z");

const yaml = {
  id: "times", names: { en: "Times" }, adapter: "native", root: "./game",
  kinds: [{ id: "enemy", names: { en: "Enemies" }, representation: "image", stages: ["concept", "animation"], cardFields: [], animSlots: [] }],
};
const cfg = projectFromYaml(yaml, path.join(tmp, "project.yaml"), path.join(tmp, "data"))!;
const { app } = createApp(new Map([[cfg.id, cfg]]));
const get = async (url: string) => (await app.request(`http://localhost:8790${url}`, { headers: { host: "localhost:8790" } })).json() as Promise<any>;
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("generation times", () => {
  it("UI: the sidecar time wins over the mtime; an item lists the time of each candidate", async () => {
    const comps = (await get("/api/p/times/ui")).components as any[];
    const by = (id: string) => comps.find((c) => c.id === id);
    expect(by("dated/old")).toMatchObject({ time: "2026-12-01T10:00:00.000Z", times: ["2026-12-01T10:00:00.000Z"] });
    expect(by("dated/gen")).toMatchObject({ time: "2026-12-18T09:30:12.000Z", times: ["2026-12-18T09:30:00.000Z"] });
    const banner = by("shop/banner");
    expect(banner.time).toBe("2026-12-19T23:59:00.000Z");
    expect(banner.times).toEqual(["2026-12-10T08:00:00.000Z", "2026-12-19T23:59:00.000Z"]);
  });
  it("entities: one time per concept round and animation version (meta time, else newest file)", async () => {
    const fox = (await get("/api/p/times/entities") as any[]).find((e) => e.id === "fox");
    expect(fox.times).toEqual(["2026-12-02T12:00:00.000Z", "2026-12-15T07:00:00.000Z", "2026-12-16T05:00:00.000Z"]);
    expect(fox.time).toBe("2026-12-16T05:00:00.000Z");
  });
  it("audio: each take dated by its version meta.json, else its mtime", async () => {
    const click = ((await get("/api/p/times/audio")) as any[]).find((a) => a.id === "click");
    expect(click.times).toEqual(["2026-12-05T01:00:00.000Z", "2026-12-06T02:00:00.000Z"]);
  });
  it("helpers: bad times are dropped, frames of one minute collapse", () => {
    expect(isoTime("not a date")).toBeUndefined();
    expect(isoTime(42)).toBeUndefined();
    expect(isoTime("2026-12-20")).toBe(new Date(2026, 11, 20).toISOString()); // local midnight
    expect(isoTime(new Date("2026-12-20T05:00:00Z"))).toBe("2026-12-20T05:00:00.000Z");
    expect(timeFields([undefined, "2026-12-01T10:00:05.000Z", "2026-12-01T10:00:40.000Z"])).toEqual({ time: "2026-12-01T10:00:40.000Z", times: ["2026-12-01T10:00:00.000Z"] });
    expect(timeFields([])).toEqual({});
  });
});
