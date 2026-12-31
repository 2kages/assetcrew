import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { resolveMentions } from "../src/chat/mentions.ts";
import { loadProjects } from "../src/config.ts";
import { flattenTokens, TEMPLATE } from "../src/design.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-design-"));
const put = (rel: string, data: string | Buffer = PNG) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };

const NESTED = {
  name: "Demo UI", version: "1",
  base: { w: 844, h: 390, note: "iPhone landscape" },
  color: { surface: { panel: { v: "#2b2634", use: "panel body" } }, accent: "#f6c343" },
  font: { family: "Baloo 2", scale: { title: { size: 20, weight: 800, use: "popup title" } } },
  radius: { sm: 6, note: "small corners only" },
  shadow: { glow: { $value: "0 0 14px gold", $description: "selected" } },
};
// a standard-layout game that keeps its own design file + nested tokens
put("game/asset-studio/ui/button/play.png");
put("game/asset-studio/ui/panel/popup.png");
put("game/docs/ds/tokens.json", JSON.stringify(NESTED));
put("game/docs/ds/style.png");
put("game/docs/ds/gallery.html", "<h1>gallery</h1>");
put("game/asset-studio/design/design-system.yaml", [
  "names: { en: Demo UI }",
  "version: '0.3'",
  "tokens: docs/ds/tokens.json",
  "sections:",
  "  - id: style",
  "    summary: Flat panels, bold outline.",
  "    prompt: mobile game UI, flat panels, 3px dark outline",
  "    images: [docs/ds/style.png, docs/ds/nope.png]",
  "    pages: [{ path: docs/ds/gallery.html, title: Gallery }]",
  "  - id: components",
  "    items:",
  "      - { id: button/play, title: Play button, text: main action, states: [normal, pressed] }",
  "      - { id: bar/hp, title: Health bar, states: [ally, enemy] }",
  "  - id: tutorial",
  "    names: { en: Tutorial, vi: Hướng dẫn }",
  "    items: [Teach one thing per step]",
].join("\n"));

const dataRoot = path.join(tmp, "data");
const { app, ctx } = createApp(loadProjects(path.join(tmp, "empty-registry")), undefined, { registryDir: path.join(tmp, "registry"), sandboxDir: path.join(tmp, "sandbox"), dataRoot });
const call = async (method: string, url: string, body?: unknown) => {
  const res = await app.request(`http://localhost:8790${url}`, { method, headers: { host: "localhost:8790", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => undefined) as any };
};
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const studioDir = () => path.join(dataRoot, "sandbox", "demo", "design");

describe("flattenTokens", () => {
  it("reads nested {v,use}, W3C $value, composites, notes and flat lists", () => {
    const t = flattenTokens(NESTED, "x.json");
    const by = Object.fromEntries(t.map((x) => [x.id, x]));
    expect(by["color.surface.panel"]).toMatchObject({ group: "color", value: "#2b2634", use: "panel body", source: "x.json" });
    expect(by["color.accent"].value).toBe("#f6c343");
    expect(by["font.scale.title"]).toMatchObject({ value: "size 20 · weight 800", use: "popup title" });
    expect(by["shadow.glow"]).toMatchObject({ value: "0 0 14px gold", use: "selected" });
    expect(by["radius.sm"].value).toBe("6");
    expect(by["radius.note"].value).toBe("small corners only");
    expect(by["base.w"].value).toBe("844");
    expect(by["base.note"].value).toBe("iPhone landscape");
    expect(t.some((x) => x.id === "name" || x.id === "version")).toBe(false);
    const races = Object.fromEntries(flattenTokens({ races: [{ id: "vong", name: "Bone", main: "#e6e9fa", dark: { main: "#dde3f7" } }, { id: "lam", main: "#4caf50" }] }, "p").map((x) => [x.id, x.value]));
    expect(races).toMatchObject({ "races.vong.main": "#e6e9fa", "races.vong.note": "Bone", "races.vong.dark": "main #dde3f7", "races.lam": "main #4caf50" });
    expect(flattenTokens([{ id: "a", group: "color", value: "#fff" }, { id: "bad" }], "f")).toEqual([{ id: "a", group: "color", value: "#fff", source: "f" }]);
  });
});

describe("design system", () => {
  it("imports the game and merges template + game file", async () => {
    expect((await call("POST", "/api/import", { root: path.join(tmp, "game"), id: "demo", mode: "auto" })).status).toBe(201);
    const r = await call("GET", "/api/p/demo/design");
    expect(r.status).toBe(200);
    const d = r.json;
    expect(d.version).toBe("0.3");
    expect(d.sections.slice(0, TEMPLATE.length).map((s: any) => s.id)).toEqual(TEMPLATE.map((t) => t.id));
    const style = d.sections.find((s: any) => s.id === "style");
    expect(style).toMatchObject({ source: "game", state: "pending", standard: true, prompt: expect.stringContaining("flat panels") });
    expect(style.images[0].url).toBe("/files/demo/docs/ds/style.png");
    expect(style.pages[0]).toMatchObject({ path: "docs/ds/gallery.html", caption: "Gallery" });
    expect(d.problems).toContainEqual(expect.objectContaining({ level: "warn", msg: "file not found: docs/ds/nope.png" }));
    expect(d.sections.find((s: any) => s.id === "layout")).toMatchObject({ state: "missing", source: "template" });
    expect(d.sections.at(-1)).toMatchObject({ id: "tutorial", standard: false, names: { en: "Tutorial", vi: "Hướng dẫn" }, items: [{ id: "1", title: "Teach one thing per step" }] });
    expect(d.tokenFiles).toEqual(["docs/ds/tokens.json"]);
  });

  it("lists tokens, specs as missing components, and studio-made components", async () => {
    put(path.relative(tmp, path.join(studioDir(), "ui/bar/hp/ally.png")));
    put(path.relative(tmp, path.join(studioDir(), "ui/badge/new.png")));
    const k = (await call("GET", "/api/p/demo/ui")).json;
    expect(k.tokens.find((t: any) => t.id === "color.surface.panel")).toMatchObject({ value: "#2b2634" });
    const by = Object.fromEntries(k.components.map((c: any) => [c.id, c]));
    expect(by["button/play"]).toMatchObject({ source: "game", names: { en: "Play button" }, spec: { states: ["normal", "pressed"] } });
    expect(by["bar/hp"]).toMatchObject({ source: "studio", spec: { title: "Health bar" }, variants: [{ id: "ally", path: "~design/ui/bar/hp/ally.png" }] });
    expect(by["badge/new"]).toMatchObject({ source: "studio", variants: [{ id: "default" }] });
    expect((await app.request("http://localhost:8790/files/demo/~design/ui/bar/hp/ally.png", { headers: { host: "localhost:8790" } })).status).toBe(200);
    expect((await app.request("http://localhost:8790/files/demo/~design/..%2F..%2F..%2F..%2Fetc%2Fpasswd", { headers: { host: "localhost:8790" } })).status).toBe(403);
  });

  it("a declared spec with no image is a missing component", async () => {
    fs.rmSync(path.join(studioDir(), "ui/bar"), { recursive: true });
    const k = (await call("GET", "/api/p/demo/ui")).json;
    expect(k.components.find((c: any) => c.id === "bar/hp")).toMatchObject({ source: "spec", state: "missing", variants: [] });
    // template suggestions are never components
    expect(k.components.some((c: any) => c.id === "button/primary")).toBe(false);
  });

  it("the studio file overrides game sections field by field and reports errors", async () => {
    fs.mkdirSync(studioDir(), { recursive: true });
    fs.writeFileSync(path.join(studioDir(), "design-system.yaml"), [
      "sections:",
      "  - id: style",
      "    summary: Rounded and soft.",
      "  - id: layout",
      "    body: Landscape 844×390.",
      "    images: [../../escape.png]",
      "  - { title: no id }",
    ].join("\n"));
    const c = (await call("GET", "/api/p/demo/design/check")).json;
    expect(c.ok).toBe(false);
    expect(c.problems).toContainEqual(expect.objectContaining({ level: "error", where: "studio:sections[2]" }));
    const d = (await call("GET", "/api/p/demo/design")).json;
    const style = d.sections.find((s: any) => s.id === "style");
    expect(style).toMatchObject({ source: "studio", summary: "Rounded and soft.", prompt: expect.stringContaining("flat panels") });
    expect(d.sections.find((s: any) => s.id === "layout")).toMatchObject({ state: "pending", body: "Landscape 844×390." });
    // a broken studio file is an error on the page, not a silent fallback
    fs.writeFileSync(path.join(studioDir(), "design-system.yaml"), "sections: [ {");
    const b = (await call("GET", "/api/p/demo/design")).json;
    expect(b.problems).toContainEqual(expect.objectContaining({ level: "error", where: "studio" }));
    expect(b.sections.find((s: any) => s.id === "style").source).toBe("game");
    fs.rmSync(path.join(studioDir(), "design-system.yaml"));
  });

  it("reviews a section", async () => {
    const r = await call("POST", "/api/p/demo/design/style/status", { state: "approved" });
    expect(r.status).toBe(200);
    expect(r.json.sections.find((s: any) => s.id === "style").state).toBe("approved");
    expect((await call("POST", "/api/p/demo/design/style/status", { state: "nope" })).status).toBe(400);
    expect((await call("POST", "/api/p/demo/design/nope/status", { state: "approved" })).status).toBe(404);
  });

  it("writes briefs with the design pointer and where to save", async () => {
    const all = (await call("POST", "/api/p/demo/design/brief", {})).json.brief as string;
    expect(all).toContain(path.join("docs", "design-system.md"));
    expect(all).toContain(path.join(studioDir(), "design-system.yaml"));
    expect(all).toMatch(/Never write, move or rename anything inside/);
    const sec = (await call("POST", "/api/p/demo/design/brief", { section: "layout" })).json.brief as string;
    expect(sec).toContain("`layout`");
    const comp = (await call("POST", "/api/p/demo/design/brief", { component: { group: "Nút", name: "Đóng lại", text: "close popups" } })).json.brief as string;
    expect(comp).toContain(`${studioDir()}/ui/nut/dong_lai/`);
    expect(comp).toContain("style prompt: mobile game UI");
    expect(comp).toContain("Request: close popups");
    const spec = (await call("POST", "/api/p/demo/design/brief", { component: { id: "bar/hp" } })).json.brief as string;
    expect(spec).toContain("States to draw: ally, enemy");
    expect((await call("POST", "/api/p/demo/design/brief", { component: { group: "x" } })).status).toBe(400);
    expect((await call("POST", "/api/p/demo/design/brief", { section: "nope" })).status).toBe(404);
  });

  it("a ui mention carries the design-system pointer to the agent", async () => {
    const r = await resolveMentions(ctx.studios, "redo this", [{ project: "demo", type: "ui", id: "button/play", label: "Play" }]);
    expect(r.text).toContain("spec: Play button — main action (states: normal, pressed)");
    expect(r.text).toContain("design system: ");
    expect(r.text).toContain("style prompt: mobile game UI");
  });
});
