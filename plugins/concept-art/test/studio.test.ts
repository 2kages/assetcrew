import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT } from "../../../apps/server/src/adapters/native.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const COPIES = ["concept-art", "game-audio"].map((p) => path.join(ROOT, "plugins", p, "scripts"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-py-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
// no key and a data folder of its own; nothing listens on port 9, so a studio that runs here is never asked
const env = { ...process.env, ASSETCREW_DATA: path.join(tmp, "data"), ASSETCREW_URL: "http://127.0.0.1:9", RUNWARE_API_KEY: "", PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "cp1252" }; // cp1252: what piped output gets on Windows
const py = (...a: string[]) => spawnSync("python3", a, { encoding: "utf8", env });
const noPython = py("-c", "").status !== 0;

const game = (id: string, files: Record<string, string>) => {
  const root = path.join(tmp, "games", id);
  for (const [f, text] of Object.entries(files)) { const p = path.join(root, "asset-studio", f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
  return root;
};
const register = (id: string, root: string, more: object) => {
  const dir = path.join(tmp, "data/projects", id); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.yaml"), JSON.stringify({ id, root, adapter: "native", ...more }));
};
const entity = (kind: string) => JSON.stringify({ kind });

describe("studio.py, one copy per plugin", () => {
  it("the copies differ only in their docstring and the design-system part", () => {
    const [a, b] = COPIES.map((d) => fs.readFileSync(path.join(d, "studio.py"), "utf8").replace(/^"""[\s\S]*?"""\n/, ""));
    const cut = a.replace(/# -+ design system\n[\s\S]*?(?=# -+ costs\n)/, "");
    expect(cut).not.toBe(a); expect(b).toBe(cut);
  });
  it.skipIf(noPython)("notes a mapped layout only when a standard path is not read", () => {
    const { base: _b, ...std } = DEFAULT_LAYOUT; const root = game("std", { "entities/a/entity.json": entity("npc") });
    const note = (dir: string, layout: object) => {
      register("std", root, { adapterConfig: { layout } });
      const r = py("-c", `import sys; sys.path.insert(0, ${JSON.stringify(dir)}); import studio; p = studio.open_project(${JSON.stringify(root)}, None, None, None); print(p.id)`);
      expect(r.stdout.trim(), r.stderr).toBe("std"); return r.stderr.includes("mapped layout");
    };
    for (const dir of COPIES) {
      const r = py("-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(dir)}); import studio; print(json.dumps(studio.STANDARD_LAYOUT))`);
      expect(JSON.parse(r.stdout)).toEqual(std);
      expect(note(dir, DEFAULT_LAYOUT)).toBe(false); // what an automatic import stores
      expect(note(dir, { ...DEFAULT_LAYOUT, concept: "{entity}/art_{round}_{key}.{img}" })).toBe(true);
    }
    expect(note(COPIES[0], { ...DEFAULT_LAYOUT, ui: "ui/{group}/{name}.{img}", kindMap: { chars: "hero" } })).toBe(false);
    expect(note(COPIES[0], { base: "asset-studio", entity: "art/{kind}/{id}" })).toBe(true);
    // the CLI says the same: `layout: standard`, or the patterns of a mapping
    const which = (layout?: object) => { register("std", root, layout ? { adapterConfig: { layout } } : {}); return /^layout: (.*)$/m.exec(spawnSync(process.execPath, [path.join(ROOT, "packages/cli/bin/assetcrew"), "project", "which", "--project", "std"], { encoding: "utf8", env }).stdout)?.[1]; };
    expect(which()).toBe("standard (asset-studio/…)"); expect(which(DEFAULT_LAYOUT)).toBe("standard (asset-studio/…)"); expect(which({ ...DEFAULT_LAYOUT, map: "levels/{id}.{img}" })).toContain('"map":"levels/{id}.{img}"');
  }, 60_000);
});

describe.skipIf(noPython)("concept_art.py --kind", () => {
  const run = (root: string, id: string, ...a: string[]) => py(path.join(COPIES[0], "concept_art.py"), "concept", id, "--root", root, "--prompt", "a small moss creature", "--n", "1", ...a);
  it("stops on a kind the project does not have, before anything is sent or written", () => {
    const root = game("kinds", { "entities/a/entity.json": entity("npc"), "entities/b/entity.json": entity("hero") });
    register("kinds", root, { kinds: [{ id: "hero" }, { id: "tower" }] });
    const bad = run(root, "new", "--kind", "heroo"); // without --dry-run and without a key: the kind is what stops it
    expect(bad.status).toBe(1); expect(bad.stderr).toMatch(/--kind heroo: .*Its kinds: hero, tower, .*npc/); expect(bad.stderr).not.toContain("RUNWARE");
    expect(run(root, "b", "--kind", "heroo", "--dry-run").status).toBe(1);
    expect(fs.existsSync(path.join(root, "asset-studio/entities/new"))).toBe(false);
    const ok = run(root, "new", "--kind", "tower", "--dry-run"); expect([ok.status, ok.stderr]).toEqual([0, ""]); expect(ok.stdout).toContain("frame: building");
    const old = run(root, "a", "--dry-run"); // stored with a kind that project.yaml does not declare
    expect(old.status).toBe(0); expect(old.stderr).toContain("a has kind npc, which project.yaml does not declare"); expect(old.stdout).toContain("frame: character");
  }, 60_000);
  it("takes a new kind when the project declares none, and says so", () => {
    const root = game("open", { "entities/a/entity.json": entity("npc") }); register("open", root, {});
    const r = run(root, "new", "--kind", "ally", "--dry-run");
    expect(r.status, r.stderr).toBe(0); expect(r.stderr).toContain("ally is a new kind (in use: npc)"); expect(r.stderr).toContain("no framing text goes with kind ally");
    expect(run(root, "new", "--kind", "npc", "--dry-run").stderr).toBe("");
  }, 60_000);
  it("reads the kinds from the game's project.yaml when the studio does not know the game", () => {
    const root = game("alone", { "project.yaml": 'kinds:\n  - id: hero # people\n    animSlots:\n      - { id: idle }\n  - { icon: x, id: "tower" }\nnames: { en: Alone }\n' });
    expect(run(root, "new", "--kind", "idle", "--dry-run").stderr).toMatch(/Its kinds: hero, tower\r?\n/);
    expect(run(root, "new", "--kind", "tower", "--dry-run").status).toBe(0);
  }, 60_000);
  it("does not count map, UI and audio kinds as kinds of an entity", () => {
    const pages = [{ id: "sound", page: "audio" }, { id: "ui", page: "ui" }]; const root = game("pages", { "a.txt": "" }); register("pages", root, { kinds: pages });
    const ok = run(root, "fox", "--kind", "hero", "--dry-run"); expect(ok.status, ok.stderr).toBe(0); expect(ok.stderr).toContain("hero is a new kind");
    const alone = game("pages-alone", { "project.yaml": "kinds:\n  - { id: sound, page: audio }\n  - id: ui\n    page: ui\n" });
    expect(run(alone, "fox", "--kind", "hero", "--dry-run").status).toBe(0);
    for (const r of [root, alone]) { const bad = run(r, "fox", "--kind", "ui", "--dry-run"); expect(bad.status).toBe(1); expect(bad.stderr).toContain("--kind ui: that kind is for maps, UI or audio"); }
  }, 60_000);
  it("reads the usual ways to write kinds in project.yaml, and says None to the others", () => {
    const f = path.join(tmp, "k.yaml");
    const read = (text: string) => { fs.writeFileSync(f, text); const r = py("-c", `import sys, json; from pathlib import Path; sys.path.insert(0, ${JSON.stringify(COPIES[0])}); import concept_art; k = concept_art.yaml_kinds(Path(${JSON.stringify(f)})); print(json.dumps(k and [[x["id"], x.get("page")] for x in k]))`); expect(r.status, r.stderr).toBe(0); return JSON.parse(r.stdout); };
    const both = [["hero", null], ["ui", "ui"]];
    for (const y of [
      "kinds:\n  - { names: { en: Hero }, id: hero }\n  - id: ui\n    page: ui\n",
      "id: x\nkinds: [{ id: hero, animSlots: [{ id: idle }] }, { page: ui, id: ui }] # all\nnames: { en: X }\n",
      "kinds: [\n  { id: hero },\n  { \"id\":\"ui\", 'page': 'ui' },\n]\nid: x\n",
      "kinds:\n- names: { en: \"Hero #1, {a}\" }\n  id: hero\n  animSlots:\n  - id: idle\n-\n  id: \"ui\" # parts\n  page: ui\nid: x\n",
    ]) expect(read(y), y).toEqual(both);
    expect(read("kinds: [hero, tower]\n")).toEqual([["hero", null], ["tower", null]]); expect(read("kinds:\n  - hero\n")).toEqual([["hero", null]]);
    expect(read("id: x\n")).toEqual([]); expect(read("kinds: []\n")).toEqual([]);
    for (const y of ["kinds: *all\n", "kinds:\n  - <<: *base\n", "kinds: [{ id: hero\n", '{"kinds": []}']) expect(read(y), y).toBeNull();
    const r = run(game("odd", { "project.yaml": "kinds: *all\n" }), "fox", "--kind", "hero", "--dry-run"); expect(r.status).toBe(0); expect(r.stderr).toContain("could not read the kinds in");
  }, 60_000);
});
