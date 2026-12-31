import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import en from "../i18n/en.json";
import vi from "../i18n/vi.json";
import type { EntitySummary, ProjectInfo } from "../types";

const SRC = join(__dirname, "..");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p.replaceAll("\\", "/")];
  });
}
const code = walk(SRC).filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes("__tests__") && !f.includes("/fixtures/"));

describe("i18n", () => {
  it("en and vi have the same keys", () => {
    expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
  });
  it("no empty strings", () => {
    for (const d of [en, vi]) for (const [k, v] of Object.entries(d)) expect(v, k).not.toBe("");
  });
  it("every key used in code exists", () => {
    const re = /"((?:app|nav|state|stage|action|entity|concept|anim|viewer|overview|ui|maps|audio|agent|tools|settings|chat|quick|plugin|plugins|project|ie|ms|history|org)\.[A-Za-z.]*[A-Za-z])"/g;
    const missing: string[] = [];
    for (const f of code.filter((x) => x.endsWith(".ts") || x.endsWith(".tsx"))) {
      for (const m of readFileSync(f, "utf8").matchAll(re)) if (!(m[1] in en)) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
  it("dynamic key families are complete", () => {
    for (const s of ["missing", "pending", "approved", "redo"]) expect(en).toHaveProperty("state." + s);
    for (const s of ["sound", "music", "voice"]) expect(en).toHaveProperty("audio." + s);
    for (const s of ["color", "font", "spacing", "frame", "radius"]) expect(en).toHaveProperty("ui." + s);
    for (const s of ["running", "idle", "error", "permission"]) expect(en).toHaveProperty("chat.status." + s);
    for (const s of ["image", "frames", "video", "audio", "glb"]) expect(en).toHaveProperty("tools.media." + s);
    for (const s of ["running", "disabled", "error"]) expect(en).toHaveProperty("plugins.status." + s);
    for (const s of ["bundled", "external"]) expect(en).toHaveProperty("plugins.source." + s);
    for (const s of ["errNumber", "errMin", "errMax", "errOption", "savedConcept", "savedSlot", "savedSlotFrames", "saveAsFrames", "saveAsFramesHint"]) expect(en).toHaveProperty("tools." + s);
    for (const s of ["nowOn", "nowOff"]) expect(en).toHaveProperty("plugins." + s);
    for (const s of ["word", "spec", "group", "screen-name", "path-source", "model", "try", "state"]) expect(en).toHaveProperty("org.why." + s);
    for (const s of ["studio", "game", "rule", "path"]) expect(en).toHaveProperty("org.from." + s);
    for (const s of ["category", "feature", "tags", "item"]) expect(en).toHaveProperty("org.field." + s);
  });
});

describe("no game or kind names in logic", () => {
  it("src outside fixtures never names a game or a kind", () => {
    const re = /lanternwood|\bhero(es)?\b|\bsoldier\b|\benemy\b|\bboss(es)?\b|\btower\b|\bbuilding\b|\bmonster\b|\bweapon\b/i;
    const hits: string[] = [];
    for (const f of code) readFileSync(f, "utf8").split("\n").forEach((l, i) => re.test(l) && hits.push(`${f}:${i + 1}: ${l.trim()}`));
    expect(hits).toEqual([]);
  });
});

import { kindRoute, stageIsAudio } from "../layout/project";
import { optLabel, translate } from "../i18n";

describe("round 2 routing + labels", () => {
  const kinds = [
    { id: "hero", names: { en: "Hero" }, representation: "frames", stages: ["concept", "animation"] },
    { id: "map", names: { en: "Map" }, representation: "image", stages: ["concept"], page: "maps" },
    { id: "ui", names: { en: "UI" }, representation: "image", stages: ["concept"], page: "ui" },
    { id: "sound", names: { en: "Sound" }, representation: "audio", stages: ["audio"], page: "audio" },
    { id: "voice", names: { en: "Voice" }, representation: "audio", stages: ["audio"], page: "audio" },
  ];
  const p = { id: "g", kinds } as unknown as ProjectInfo;
  it("overview rows and cells go to the page of the kind (KindDef.page), filters in the query", () => {
    expect(kindRoute(p, "hero")).toBe("/p/g/k/hero");
    expect(kindRoute(p, "hero", { stage: "animation", state: "pending" })).toBe("/p/g/k/hero?stage=animation&state=pending");
    expect(kindRoute(p, "map")).toBe("/p/g/maps");
    expect(kindRoute(p, "ui", { state: "pending" })).toBe("/p/g/ui?tab=components&state=pending");
    expect(kindRoute(p, "voice", { state: "missing" })).toBe("/p/g/audio?kind=voice&state=missing");
  });
  it("a missing item of an audio-only stage is an audio item", () => {
    expect(stageIsAudio(p, "audio")).toBe(true);
    expect(stageIsAudio(p, "animation")).toBe(false);
    expect(stageIsAudio(p, "concept")).toBe(false);
  });
  it("provider modes are translated when known, else keep the backend label", () => {
    const t = (k: string) => translate("vi", k);
    expect(optLabel(t, "mode", { id: "default", label: "Always Ask" })).toBe("Luôn hỏi");
    expect(optLabel(t, "mode", { id: "weird-new-mode", label: "Weird" })).toBe("Weird");
    expect(optLabel(t, "mode", { id: "auto", label: "Default Permissions" }, "codex")).toBe("Quyền mặc định");
    expect(optLabel(t, "mode", { id: "auto", label: "Auto mode" }, "claude")).toBe("Chế độ tự động");
  });
});

import { resolvePick } from "../chat/agentPick";
describe("agent pick for a new chat", () => {
  const th = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
  const P = (id: string, agent: "claude" | "codex" | "antigravity", models: string[], modes: string[], defaults: { model: string; thinking: string; mode: string }) =>
    ({ id, label: id, agent, available: true, modes: th(...modes), models: models.map((m) => ({ id: m, label: m, thinking: th("xhigh", "low", "medium", "high") })), defaults });
  const ps = [
    P("codex", "codex", ["gpt-6.1-sol"], ["auto", "auto-review"], { model: "gpt-6.1-sol", thinking: "medium", mode: "auto-review" }),
    P("claude", "claude", ["claude-haiku-5-5", "claude-opus-5-5"], ["plan", "default", "acceptEdits", "auto"], { model: "claude-opus-5-5", thinking: "medium", mode: "auto" }),
    P("claude-work", "claude", ["claude-haiku-5-5", "claude-opus-5-5"], ["plan", "default", "acceptEdits", "auto"], { model: "claude-opus-5-5", thinking: "medium", mode: "auto" }),
    P("antigravity-cli", "antigravity", ["gemini-4-neon", "claude-opus-5-5"], ["default", "auto"], { model: "gemini-4-neon", thinking: "medium", mode: "auto" }),
  ];
  const ids = (r: ReturnType<typeof resolvePick>) => [r.provider?.id, r.model?.id, r.thinking, r.mode];
  it("defaults to Claude Opus 5.5 · medium · auto", () => expect(ids(resolvePick(ps, {}, []))).toEqual(["claude", "claude-opus-5-5", "medium", "auto"]));
  it("settings win over the project, per account", () =>
    expect(ids(resolvePick(ps, {}, [{ provider: "claude-work", mode: "plan" }, { provider: "claude", model: "claude-haiku-5-5" }]))).toEqual(["claude-work", "claude-haiku-5-5", "medium", "plan"]));
  it("another agent ignores the Claude layers and uses its own defaults", () => {
    expect(ids(resolvePick(ps, { provider: "codex" }, [{ provider: "claude", model: "claude-opus-5-5", thinking: "low", mode: "default" }]))).toEqual(["codex", "gpt-6.1-sol", "medium", "auto-review"]);
    expect(ids(resolvePick(ps, { provider: "antigravity-cli" }, [{ provider: "claude", model: "claude-opus-5-5" }]))).toEqual(["antigravity-cli", "gemini-4-neon", "medium", "auto"]);
  });
});

import { nextPendingEntity } from "../pages/EntityDetail";
describe("next item to review", () => {
  const E = (id: string, st: string) => ({ id, stages: { animation: st } }) as unknown as EntitySummary;
  it("scans forward, then other kinds, then wraps to the entities before the current one", () => {
    const own = [E("a", "pending"), E("b", "approved"), E("c", "approved")];
    expect(nextPendingEntity(own, [[E("x", "pending")]], "b")?.id).toBe("x");
    expect(nextPendingEntity(own, [[E("x", "approved")]], "c")?.id).toBe("a");
    expect(nextPendingEntity(own, [], "a")).toBeUndefined();
    expect(nextPendingEntity([E("a", "pending"), E("b", "pending")], [], "a")?.id).toBe("b");
  });
});

import { canSaveTo, defaultValues, groupByPlugin, mediaOfPath, paramProblem, paramsBody, takePick, toolTarget, toolsFor, versionMedia } from "../tools/helpers";
import type { ToolInfo, ToolParam } from "../types";
describe("tool runner helpers", () => {
  const ps: ToolParam[] = [
    { id: "quality", label: { en: "Q" }, type: "number", default: 82, min: 1, max: 100, step: 1 },
    { id: "lossless", label: { en: "L" }, type: "boolean", default: false },
    { id: "kernel", label: { en: "K" }, type: "select", options: [{ value: "lanczos3", label: "Smooth" }, { value: "nearest", label: "Pixel" }] },
    { id: "suffix", label: { en: "S" }, type: "string" },
  ];
  it("form starts from the defaults; numbers stay text while typed", () => {
    expect(defaultValues(ps)).toEqual({ quality: "82", lossless: false, kernel: "lanczos3", suffix: "" });
  });
  it("values are coerced for the request; a bad number falls back to the default", () => {
    expect(paramsBody(ps, { quality: " 40 ", lossless: true, kernel: "nearest", suffix: "x" })).toEqual({ quality: 40, lossless: true, kernel: "nearest", suffix: "x" });
    expect(paramsBody(ps, { quality: "abc" })).toEqual({ quality: 82, lossless: false, kernel: "lanczos3", suffix: "" });
  });
  it("problems block the run with a reason", () => {
    expect(paramProblem(ps[0], "")?.key).toBe("tools.errNumber");
    expect(paramProblem(ps[0], "0")).toEqual({ key: "tools.errMin", params: { n: 1 } });
    expect(paramProblem(ps[0], "101")?.key).toBe("tools.errMax");
    expect(paramProblem(ps[0], "100")).toBeUndefined();
    expect(paramProblem(ps[2], "bicubic")?.key).toBe("tools.errOption");
  });
  it("targets follow the contract (round id when known, take pick ids with their version)", () => {
    expect(toolTarget({ kind: "concept", entity: "e", round: 3, roundId: "r3", key: "B" })).toEqual({ entity: "e", roundId: "r3", key: "B" });
    expect(toolTarget({ kind: "concept", entity: "e", round: 3, key: "B" })).toEqual({ entity: "e", round: 3, key: "B" });
    expect(toolTarget({ kind: "version", entity: "e", slot: "walk", version: "v02" })).toEqual({ entity: "e", slot: "walk", version: "v02" });
    expect(toolTarget({ kind: "take", audio: "a", take: takePick({ id: "B", path: "audio/a/v02/B.ogg" }).pid })).toEqual({ audio: "a", take: "v02:B" });
    expect(takePick({ id: "A", path: "audio/a/A.ogg" }).pid).toBe("A");
    expect(toolTarget({ kind: "file", path: "~overlay/x.png" })).toEqual({ path: "~overlay/x.png" });
    expect(canSaveTo({ kind: "version", entity: "e", slot: "s", version: "v1" })).toBe(true);
    expect(canSaveTo({ kind: "take", audio: "a", take: "A" })).toBe(false);
  });
  it("media mirrors the server: several frames, one frame = image, rigs have no file", () => {
    expect(versionMedia({ type: "frames", urls: ["/a.png", "/b.png"] })).toBe("frames");
    expect(versionMedia({ type: "frames", urls: ["/a.png"] })).toBe("image");
    expect(versionMedia({ type: "video", urls: ["/a.mp4"] })).toBe("video");
    expect(versionMedia({ type: "image", urls: [], rig: { anim: "", mesh: "", body: "", parts: "", clip: "" } })).toBeUndefined();
    expect(mediaOfPath("x/y.OGG?w=3")).toBe("audio");
    const tool = (plugin: string, id: string, accepts: ToolInfo["accepts"]) => ({ plugin, id, accepts, pluginName: { en: plugin }, names: { en: id }, params: [], available: true, canSave: false }) as ToolInfo;
    const list = [tool("a", "webp", ["image", "frames"]), tool("b", "norm", ["audio"]), tool("a", "trim", ["image"])];
    expect(toolsFor(list, "frames").map((x) => x.id)).toEqual(["webp"]);
    expect(groupByPlugin(list).map((g) => [g.plugin, g.tools.map((x) => x.id)])).toEqual([["a", ["webp", "trim"]], ["b", ["norm"]]]);
  });
});

import { bundledWebIds, contribute, editorsFor, pagesOf, usePluginHost } from "../plugins";
import { homeProject } from "../layout/Shell";
describe("web plugin host", () => {
  it("compiles in every plugins/<id>/index.web.tsx of the repo", () => {
    const root = join(SRC, "../../../plugins");
    const want = readdirSync(root).filter((d) => { try { return statSync(join(root, d, "index.web.tsx")).isFile(); } catch { return false; } });
    expect([...bundledWebIds].sort()).toEqual(want.sort());
  });
  it("built-in editors are always on; contribute() collects pages, editors and strings", () => {
    const active = usePluginHost.getState().active;
    expect(editorsFor(active, "image").map((e) => e.manifest.id)).toContain("image-edit");
    expect(editorsFor(active, "map").map((e) => e.manifest.id)).toEqual(["map-spots"]);
    const c = contribute("demo-x", (ctx) => {
      ctx.addPage({ id: "board", names: { en: "Board" }, Component: () => null });
      ctx.addPage({ id: "Bad Id", names: { en: "Bad" }, Component: () => null });
      ctx.addStrings("en", { "demo-x.hello": "Hello" });
    });
    expect(pagesOf({ "demo-x": c }).map((p) => `${p.plugin}/${p.page.id}`)).toEqual(["demo-x/board"]);
    expect(translate("vi", "demo-x.hello")).toBe("Hello");
  });
  it("home opens an available project first", () => {
    const P = (id: string, unavailable?: string) => ({ id, unavailable }) as ProjectInfo;
    expect(homeProject([P("a", "plugin x is disabled"), P("b")], "a")?.id).toBe("b");
    expect(homeProject([P("a"), P("b")], "b")?.id).toBe("b");
    expect(homeProject([P("a", "gone")], null)?.id).toBe("a");
  });
});
