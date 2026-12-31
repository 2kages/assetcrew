import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { startWatch } from "../src/watch.ts";

/** Repeat a write until the watcher reports it: under load the OS watcher may start late and miss the first one. Gap > the 300 ms debounce. */
async function writeUntil(write: (n: number) => void, done: () => boolean, ms = 15_000) {
  for (let n = 1, end = Date.now() + ms; !done() && Date.now() < end; n++) {
    write(n);
    for (let i = 0; i < 20 && !done(); i++) await new Promise((r) => setTimeout(r, 100));
  }
}

describe("14: watcher follows the picks.json of the entity that is open", () => {
  it("emits files.changed with the entity id after the entity is opened, not before", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-watch-"));
    const picks = path.join(root, "jobs/e1/picks.json"); fs.mkdirSync(path.dirname(picks), { recursive: true }); fs.writeFileSync(picks, "{}");
    const events: any[] = [];
    const studio: any = { cfg: { root }, adapter: { watchFiles: () => [], entityFiles: (id: string) => [`jobs/${id}/picks.json`] }, emitExternal: (e: any) => events.push(e) };
    const stop = startWatch(studio);
    fs.writeFileSync(picks, '{"a":"v1"}'); await new Promise((r) => setTimeout(r, 600));
    expect(events).toEqual([]); // not open yet: not watched
    studio.onOpen("e1");
    await writeUntil((n) => fs.writeFileSync(picks, `{"a":"v${n + 1}"}`), () => events.length > 0);
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]).toMatchObject({ action: "files.changed", entity: "e1", detail: { path: "jobs/e1/picks.json" } });
    stop(); fs.rmSync(root, { recursive: true, force: true });
  }, 30_000);
});

describe("native: asset folders are watched recursively", () => {
  it("a new animation version written by an agent raises files.changed and shows in the next read", async () => {
    const { nativeAdapter, layoutWatchDirs, normalizeLayout } = await import("../src/adapters/native.ts");
    expect(layoutWatchDirs(normalizeLayout(undefined))).not.toContain("");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-watch-native-"));
    const ent = path.join(root, "asset-studio/entities/rat"); fs.mkdirSync(path.join(ent, "concept/r1"), { recursive: true });
    fs.writeFileSync(path.join(ent, "entity.json"), JSON.stringify({ kind: "enemy", names: { en: "Rat" } }));
    fs.writeFileSync(path.join(ent, "concept/r1/A.png"), "x");
    const cfg: any = { id: "t", names: { en: "T" }, adapter: "native", root, readOnly: true, adapterConfig: {}, dataDir: "",
      kinds: [{ id: "enemy", names: { en: "Enemy" }, representation: "image", stages: ["concept", "animation"], cardFields: [], animSlots: [] }] };
    const adapter = nativeAdapter(cfg);
    expect(adapter.detail("rat")?.slots ?? []).toEqual([]);
    const events: any[] = [];
    const studio: any = { cfg: { root }, adapter, emitExternal: (e: any) => events.push(e) };
    const stop = startWatch(studio);
    const v = path.join(ent, "anim/idle/v01"); fs.mkdirSync(v, { recursive: true });
    await writeUntil((n) => fs.writeFileSync(path.join(v, `${String(n).padStart(4, "0")}.webp`), "x"), () => events.some((e) => e.action === "files.changed"));
    expect(events.some((e) => e.action === "files.changed")).toBe(true);
    expect(adapter.detail("rat")?.slots.map((s: any) => s.id)).toEqual(["idle"]); // cache dropped: no 3 s stale read
    stop(); fs.rmSync(root, { recursive: true, force: true });
  }, 30_000);
});
