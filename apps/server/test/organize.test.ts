import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { projectFromYaml } from "../src/config.ts";
import { asPage } from "./helpers.ts";
import { lookAlikes, suggest } from "../src/organize.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-org-"));
const put = (rel: string, data: string | Buffer = PNG) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };

// a small standard-layout game
const G = "game/asset-studio";
put(`${G}/ui/button/primary.png`); put(`${G}/ui/button/primary-pressed.png`); put(`${G}/ui/button/primary-disabled.png`);
put(`${G}/ui/icon/gem_gpt.png`); put(`${G}/ui/icon/gem_nb3.png`); put(`${G}/ui/icon/coin.png`);
put(`${G}/ui/hud/bar/normal.png`); put(`${G}/ui/hud/bar/empty.png`);                 // states in a folder
put(`${G}/ui/shop/banner/r1/normal.png`); put(`${G}/ui/shop/banner/r2/normal.png`);    // candidates in folders
put(`${G}/ui/misc/thing.png`);
put(`${G}/entities/wolf/entity.json`, JSON.stringify({ kind: "enemy", feature: "forest", tags: ["style:painted"] }));
put(`${G}/entities/wolf/concept/r1/A.png`);
put(`${G}/audio/sound/ui-click/v01/a.ogg`, "x"); put(`${G}/audio/sound/ui-close/v01/a.ogg`, "x");
// game layer: catalog index + one sidecar next to a file
put(`${G}/catalog.yaml`, [
  "ui:",
  "  icon/coin: { category: icon, feature: shop, tags: [source:shipped] }",
  "  misc/thing: { category: component, feature: from-catalog }",
  "audio:",
  "  ui-click: { feature: menus }",
].join("\n"));
put(`${G}/ui/misc/thing.meta.json`, JSON.stringify({ feature: "from-sidecar", tags: ["style:flat"] }));

const yaml = {
  id: "orgtest", names: { en: "Org test" }, adapter: "native", root: "./game",
  kinds: [
    { id: "enemy", names: { en: "Enemies" }, representation: "image", stages: ["concept"], cardFields: [], animSlots: [] },
    { id: "ui", names: { en: "UI" }, page: "ui", representation: "image", stages: ["concept"], cardFields: [], animSlots: [] },
  ],
  adapterConfig: {
    organize: {
      rules: [
        { match: "misc/*", category: "icon", feature: "from-rule", tags: ["rule-tag"] },  // the catalog and the sidecar override the fields they set
        { match: "hud/*", category: "component", feature: "hud" },
        { match: "**", path: "**/shop/**", feature: "shop" },
      ],
    },
  },
};
const cfg = projectFromYaml(yaml, path.join(tmp, "project.yaml"), path.join(tmp, "data"))!;
const { app } = createApp(new Map([[cfg.id, cfg]]));
const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: any }> => {
  const [, base, below] = /^(\/api\/p\/[^/]+)(\/.*)$/.exec(url) ?? [];
  if (method === "POST" && below) body = await asPage(async (p) => (await call("GET", base + p)).json, below, body);
  const res = await app.request(`http://localhost:8790${url}`, { method, headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => undefined) as any };
};
const ui = async () => (await call("GET", "/api/p/orgtest/ui")).json.components as any[];
const comp = async (id: string) => (await ui()).find((c) => c.id === id);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("classification layers", () => {
  it("path tokens: a folder of state files is one item with states, a folder of candidates one item with candidates", async () => {
    const bar = await comp("hud/bar");
    expect(bar.variants.map((v: any) => v.state).sort()).toEqual(["empty", "normal"]);
    expect(bar.candidates).toBeUndefined();
    const banner = await comp("shop/banner");
    expect(banner.candidates.map((c: any) => c.id)).toEqual(["r1", "r2"]);
  });

  it("rule < catalog < sidecar < studio overlay, with the origin of each field", async () => {
    let t = await comp("misc/thing");
    expect(t.category).toBe("component"); expect(t.orgFrom.category).toBe("game");     // catalog beats the rule
    expect(t.feature).toBe("from-sidecar"); expect(t.orgFrom.feature).toBe("game");     // sidecar beats the catalog
    expect(t.tags.sort()).toEqual(["rule-tag", "style:flat"]);                           // lower layers' tags add up
    expect((await comp("hud/bar")).orgFrom).toMatchObject({ category: "rule", feature: "rule" });
    expect((await comp("shop/banner")).feature).toBe("shop");                            // rule matched on the path

    const r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "classify", domain: "ui", ids: ["misc/thing"], feature: "Studio Pick", tags: ["keep"] }] });
    expect(r.json).toMatchObject({ done: 1, failed: 0 });
    t = await comp("misc/thing");
    expect(t.feature).toBe("studio-pick"); expect(t.orgFrom.feature).toBe("studio");     // normalised to kebab, studio wins
    expect(t.tags).toEqual(["keep"]); expect(t.category).toBe("component");             // studio tags replace; category untouched

    await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "classify", domain: "ui", ids: ["misc/thing"], feature: null, tags: null }] });
    t = await comp("misc/thing");
    expect(t.feature).toBe("from-sidecar"); expect(t.tags.sort()).toEqual(["rule-tag", "style:flat"]); // null removes the studio override
  });

  it("entity.json and audio catalog entries classify entities and sounds", async () => {
    const wolf = (await call("GET", "/api/p/orgtest/entities")).json.find((e: any) => e.id === "wolf");
    expect(wolf).toMatchObject({ feature: "forest", tags: ["style:painted"], orgFrom: { feature: "game" } });
    const audio = (await call("GET", "/api/p/orgtest/audio")).json;
    expect(audio.find((a: any) => a.id === "ui-click").feature).toBe("menus");
    expect(audio.find((a: any) => a.id === "ui-click").time).toMatch(/^\d{4}-/);
  });

  it("a malformed op rejects the whole call and changes nothing", async () => {
    const before = await comp("icon/coin");
    const r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "classify", domain: "ui", ids: ["icon/coin"], feature: "x" }, { op: "nope" }] });
    expect(r.status).toBe(400);
    expect((await comp("icon/coin")).feature).toBe(before.feature);
  });
});

describe("merge into candidates", () => {
  it("suggests merging model look-alikes and states, never applies them by itself", async () => {
    const s = (await call("GET", "/api/p/orgtest/org/suggest?domain=ui")).json as any[];
    const gem = s.find((x) => x.id === "merge:ui:icon/gem");
    expect(gem).toMatchObject({ type: "merge", as: "candidate", ids: ["icon/gem_gpt", "icon/gem_nb3"], labels: { "icon/gem_gpt": "gpt", "icon/gem_nb3": "nb3" } });
    const btn = s.find((x) => x.id === "merge:ui:button/primary");
    expect(btn).toMatchObject({ as: "state", labels: { "button/primary-pressed": "pressed", "button/primary-disabled": "disabled" } });
    expect(await comp("icon/gem_gpt")).toBeDefined(); // still separate until accepted
  });

  it("merging creates one item with candidates; old ids stay addressable; approval needs a pick; the manifest ships the pick only", async () => {
    let r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "merge", ids: ["icon/gem_gpt", "icon/gem_nb3"], into: "icon/gem", labels: { "icon/gem_gpt": "gpt", "icon/gem_nb3": "nb3" } }] });
    expect(r.json).toMatchObject({ done: 2, failed: 0 });
    const list = await ui();
    expect(list.some((c) => c.id === "icon/gem_gpt")).toBe(false);
    const gem = list.find((c) => c.id === "icon/gem");
    expect(gem.members).toEqual(["icon/gem_gpt", "icon/gem_nb3"]);
    expect(gem.candidates).toEqual([{ id: "gpt", model: "gpt", from: "icon/gem_gpt", time: expect.any(String) }, { id: "nb3", model: "nb3", from: "icon/gem_nb3", time: expect.any(String) }]);

    // approving without a pick is refused, with a reason
    r = await call("POST", `/api/p/orgtest/ui/${encodeURIComponent("icon/gem_gpt")}/status`, { state: "approved" });
    expect(r.status).toBe(400); expect(r.json.error).toMatch(/pick one of the 2 candidates/);
    r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "pick", id: "icon/gem", candidate: "nb3" }, { op: "status", domain: "ui", ids: ["icon/gem_gpt"], state: "approved", on: { "icon/gem_gpt": { files: ["asset-studio/ui/icon/gem_nb3.png"] } } }] });
    expect(r.json).toMatchObject({ done: 2, failed: 0 });
    const m = (await call("GET", "/api/p/orgtest/approved")).json;
    const item = m.items.find((x: any) => x.id === "icon/gem");
    expect(item.pick).toBe("nb3");
    expect(item.paths).toEqual(["asset-studio/ui/icon/gem_nb3.png"]);

    // a new pick on an approved item sends it back to review
    await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "pick", id: "icon/gem", candidate: "gpt" }] });
    expect((await comp("icon/gem")).state).toBe("pending");

    // unmerge brings the two items back
    r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "unmerge", ids: ["icon/gem"] }] });
    expect(r.json.done).toBe(1);
    expect((await ui()).filter((c) => c.id.startsWith("icon/gem")).map((c) => c.id).sort()).toEqual(["icon/gem_gpt", "icon/gem_nb3"]);
  });

  it("merging states keeps the base item and labels each file with its state; an approved item goes back to review", async () => {
    await call("POST", `/api/p/orgtest/ui/${encodeURIComponent("button/primary")}/status`, { state: "approved", files: (await comp("button/primary")).variants.map((v: any) => v.path) });
    await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "merge", as: "state", into: "button/primary", ids: ["button/primary-pressed", "button/primary-disabled"], labels: { "button/primary-pressed": "pressed", "button/primary-disabled": "disabled" } }] });
    const b = await comp("button/primary");
    expect(b.variants.map((v: any) => v.state ?? "normal").sort()).toEqual(["disabled", "normal", "pressed"]);
    expect(b.candidates).toBeUndefined();
    expect(b.state).toBe("pending");                       // the new states were never reviewed
    expect(await comp("button/primary-pressed")).toBeUndefined();
    // a mention of an old id reaches the item
    const r = await call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "orgtest", type: "ui", id: "button/primary-pressed", label: "x" }] });
    expect(r.status).toBe(200); expect(r.json.text).toContain("button/primary");
  });

  it("archive hides an item from the manifest and keeps it restorable", async () => {
    let r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "archive", domain: "ui", ids: ["icon/coin"] }] });
    expect(r.json.done).toBe(1);
    expect((await comp("icon/coin")).archived).toBe(true);
    r = await call("POST", "/api/p/orgtest/org/apply", { ops: [{ op: "restore", domain: "ui", ids: ["icon/coin"] }, { op: "archive", domain: "ui", ids: ["nope/nothing"] }] });
    expect(r.json).toMatchObject({ done: 1, failed: 1 });
    expect(r.json.results[1]).toMatchObject({ ok: false, id: "nope/nothing" });
    expect((await comp("icon/coin")).archived).toBeUndefined();
  });
});

describe("lint", () => {
  it("reports look-alike duplicates, unclassified items and bad ids", async () => {
    const l = (await call("GET", "/api/p/orgtest/org/lint")).json;
    const d = l.domains.ui;
    expect(l.ok).toBe(false);
    expect(d.duplicates).toContainEqual({ key: "icon/gem", ids: ["icon/gem_gpt", "icon/gem_nb3"], reason: "model" });
    expect(d.unclassified).toContain("icon/gem_gpt");
    expect(d.unclassified).not.toContain("icon/coin");
    expect(d.byCategory.icon).toBeGreaterThan(0);
  });

  it("look-alikes: model token anywhere, try suffix, states only next to an existing base", () => {
    const it = (id: string) => ({ id, group: id.split("/")[0], name: id.split("/")[1] });
    const g = lookAlikes([it("dock/wood_gpt_board"), it("dock/wood_nb3_board"), it("x/arrow-down"), it("x/logo-v2"), it("x/logo-v3"), it("b/ok-pressed")], {});
    expect(g.map((x) => [x.into, x.reason])).toEqual([["dock/wood_board", "model"], ["x/logo", "try"]]);
    expect(suggest("ui", [it("icons/sword")], { cfg: {} })[0].set).toEqual({ category: "icon" });
    expect(suggest("ui", [it("mock/shop")], { cfg: { words: { mock: "screen" } } })[0].set).toEqual({ category: "screen", feature: "shop" });
  });
});

describe("import mapping", () => {
  it("carries organize rules next to the layout", async () => {
    const { readMapping } = await import("../src/importer.ts");
    const f = path.join(tmp, "layout.yaml");
    fs.writeFileSync(f, "layout:\n  base: .\n  ui: 'art/{candidate}/{group}_{name}.{img}'\norganize:\n  rules:\n    - { match: 'btn/*', category: component }\n");
    const m = readMapping(f)!;
    expect(m.organize).toEqual({ rules: [{ match: "btn/*", category: "component" }] });
    expect(m.layout.ui).toBe("art/{candidate}/{group}_{name}.{img}");
  });
});
