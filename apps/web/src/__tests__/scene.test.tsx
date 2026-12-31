import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canStand, footOf, grabbed, keepSize, sceneFrame, sceneMaps, ScenePreview, sizeOf, standIn } from "../components/ScenePreview";
import { PAUSE } from "../components/player";
import { useStudio } from "../store";
import type { EntityDetail, MapItem, VersionInfo } from "../types";

useStudio.setState({ lang: "en" });
const version = (id: string, media: Partial<VersionInfo["media"]> = {}): VersionInfo => ({ id, path: id, media: { type: "frames", urls: [`/${id}/1.png`, `/${id}/2.png`], ...media } });
const map = (id: string, x: Partial<MapItem> = {}) => ({ id, names: { en: id }, state: "approved", path: id, ...x }) as MapItem;
afterEach(() => vi.unstubAllGlobals());

describe("an asset on a map", () => {
  it("needs a map with a picture, and frames or a still image", () => {
    expect(sceneMaps(undefined)).toEqual([]);
    const tiles = [{ url: "/t.png", x: 0, y: 0, w: 1, h: 1 }];
    expect(sceneMaps([map("none"), map("image", { image: "/m.png" }), map("tiles", { tiles, size: [2, 1] }), map("no-size", { tiles })]).map((m) => m.id)).toEqual(["image", "tiles"]);
    expect([version("a"), version("b", { type: "image" })].every(canStand)).toBe(true);
    const rig = { anim: "", mesh: "", body: "", parts: "", clip: "" };
    expect([undefined, version("c", { type: "video" }), version("d", { type: "glb" }), version("e", { urls: [] }), version("f", { type: "image", rig })].some(canStand)).toBe(false);
  });
  it("plays a loop on, and a one-shot again after a pause on its last frame", () => {
    expect([0, 0.5, 1, 1.5].map((t) => sceneFrame(t, 2, 2, true))).toEqual([0, 1, 0, 1]);
    expect([0, 0.5, 1, 1 + PAUSE - 0.01, 1 + PAUSE + 0.01].map((t) => sceneFrame(t, 2, 2, false))).toEqual([0, 1, 1, 1, 0]);
  });
  it("stands on the anchor, else on the bottom centre of the subject", () => {
    const box = { x: 0.25, y: 0.125, w: 0.25, h: 0.75 };
    expect(footOf([0.4, 0.98], box)).toEqual([0.4, 0.98]);
    expect(footOf(undefined, box)).toEqual([0.375, 0.875]);
    expect(footOf([128, 250], box)).toEqual([0.375, 0.875]); // pixels are not fractions
  });
  it("a press takes the figure under it, else the chosen one", () => {
    const s = { y: 0.8, size: 20, mirror: false }, two = [{ ...s, x: 0.3 }, { ...s, x: 0.6 }];
    expect(grabbed(two, { x: 0.6, y: 0.7 }, 2, 0)).toBe(1);
    expect(grabbed(two, { x: 0.31, y: 0.75 }, 2, 1)).toBe(0);
    expect(grabbed(two, { x: 0.9, y: 0.1 }, 2, 1)).toBe(1);
  });
  it("remembers the size per project and entity, and lives without storage", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    keepSize("g", "wren", 35);
    expect([sizeOf("g", "wren"), sizeOf("g", "stag"), sizeOf("other", "wren")]).toEqual([35, 20, 20]);
    vi.stubGlobal("localStorage", { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
    keepSize("g", "wren", 50); expect(sizeOf("g", "wren")).toBe(20);
  });
  it("a companion is shown by its approved animation first, then any, then its concept", () => {
    const slot = (id: string, state: string, v: VersionInfo[], pick?: string) => ({ id, names: { en: id }, state, versions: v, pick, loop: true });
    const rounds = [{ id: "r1", round: 1, path: "r1", options: [{ key: "A", url: "/a.png", path: "a" }, { key: "B", url: "/b.png", path: "b" }] }];
    const d = (slots: unknown[], pick?: unknown) => ({ id: "x", slots, concept: { state: "pending", rounds, pick } }) as unknown as EntityDetail;
    const walk = slot("walk", "pending", [version("w1")]), idle = slot("idle", "approved", [version("i1"), version("i2")], "i1");
    expect(standIn(d([walk, idle]))).toMatchObject({ version: { id: "i1" }, state: "approved", loop: true });
    expect(standIn(d([walk]))?.version.id).toBe("w1");
    expect(standIn(d([slot("walk", "pending", [version("v", { type: "video" })])], { round: 1, roundId: "r1", key: "B" }))?.version.media.urls).toEqual(["/b.png"]);
    expect(standIn({ ...d([]), concept: { state: "missing", rounds: [] } })).toBeUndefined();
  });
  it("the companion's badge is about the version shown, not about a newer one beside it", () => {
    const versions = [version("v01"), version("v02")];
    const slot = (id: string, x: object) => ({ id, names: { en: id }, versions, pick: "v01", ...x });
    const rounds = ["r1", "r2"].map((id, i) => ({ id, round: i + 1, path: id, options: [{ key: "A", url: `/${id}.png`, path: id }] }));
    const d = (slots: unknown[], concept: object = {}) => ({ id: "x", slots, concept: { state: "missing", rounds: [], ...concept } }) as unknown as EntityDetail;
    const state = (x: object) => standIn(d([slot("idle", x)]))?.state;
    expect(standIn(d([slot("walk", { state: "pending" }), slot("idle", { state: "pending", newer: "v02", stillApproved: "v01" })]))).toMatchObject({ version: { id: "v01" }, state: "approved" });
    expect([state({ state: "redo", redoOn: "v02", stillApproved: "v01" }), state({ state: "redo", redoOn: "v02" }), state({ state: "redo", redoOn: "v01" }), state({ state: "redo" })]).toEqual(["approved", "pending", "redo", "redo"]);
    expect(state({ state: "approved", pick: "gone" })).toBe("pending"); // the newest stands in for it
    expect(standIn(d([], { state: "pending", rounds, pick: { round: 1, roundId: "r1", key: "A" }, newer: "r2", stillApproved: "r1/A" }))).toMatchObject({ version: { media: { urls: ["/r1.png"] } }, state: "approved" });
    expect(standIn(d([], { state: "redo", rounds, redoOn: "r2" }))?.state).toBe("redo");
  });
  it("opens on the first map with a size, a flip and a list of maps", () => {
    const h = renderToStaticMarkup(<ScenePreview pid="g" id="wren" name="Wren" version={version("v01")} maps={[map("Marsh", { image: "/marsh.png" }), map("Hollow", { image: "/hollow.png" })]} title="Wren" onClose={() => {}} />);
    for (const x of ['src="/marsh.png"', "Hollow</option>", "Size of Wren", "Mirror Wren", 'tabindex="0"']) expect(h).toContain(x);
    expect(h).not.toContain("/hollow.png");
  });
});
