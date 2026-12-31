import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { readWeekBudget } from "../../../apps/server/src/budget.ts";
// @ts-expect-error plain .mjs without types
import { costLogPath, logCost } from "../scripts/cost-log.mjs";

// The three generator plugins log paid calls where the studio's weekly spend reads them, with no setting.
const PLUGINS = path.resolve(import.meta.dirname, "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-costs-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
let game = "", n = 0;
beforeEach(() => { game = path.join(tmp, `game${n++}`); fs.mkdirSync(path.join(game, "asset-studio/entities/hero"), { recursive: true }); });
const spent = async () => (await readWeekBudget(game, new Date(Date.now() + 1000))).weekSpent;

describe("sprite-animation cost log", () => {
  it("defaults to the game's asset folder: from the entity, the work folder or the current folder", async () => {
    const def = path.join(game, "asset-studio/costs.jsonl");
    expect(costLogPath({ entityDir: path.join(game, "asset-studio/entities/hero"), out: tmp, cwd: tmp })).toBe(def);
    expect(costLogPath({ out: path.join(game, "work/hero"), cwd: tmp })).toBe(def);
    expect(costLogPath({ out: path.join(tmp, "elsewhere"), cwd: game })).toBe(def);
    logCost(def, { at: new Date().toISOString(), model: "m", out: path.join(tmp, "elsewhere/clip.mp4"), cost: 0.25 });
    expect(await spent()).toBe(0.25);
    expect(JSON.parse(fs.readFileSync(def, "utf8")).out).toBe("elsewhere/clip.mp4"); // never an absolute path
  });
  it("an explicit file wins; no game around falls back to the work folder; a folder that only shares the name is no game", () => {
    expect(costLogPath({ file: "x.jsonl", entityDir: path.join(game, "asset-studio/entities/hero"), out: tmp })).toBe("x.jsonl");
    const lone = path.join(tmp, "lone"); fs.mkdirSync(path.join(lone, "asset-studio/src"), { recursive: true });
    expect(costLogPath({ out: path.join(lone, "work"), cwd: lone })).toBe(path.join(lone, "work/costs.jsonl"));
  });
});

const noPython = spawnSync("python3", ["--version"]).status !== 0;
describe.skipIf(noPython).each(["concept-art", "game-audio"])("%s cost log", (plugin) => {
  const py = (env: Record<string, string>) => {
    const code = `import sys; sys.path.insert(0, sys.argv[1]); sys.dont_write_bytecode = True
import studio; from pathlib import Path
p = studio.cost_log_path(None, studio.Project(Path(sys.argv[2]), "asset-studio", None, None))
studio.log_cost(p, "m", 0.5, "a.webp"); print(p)`;
    const { ASSETCREW_COST_LOG: _, ...base } = process.env;
    const r = spawnSync("python3", ["-c", code, path.join(PLUGINS, plugin, "scripts"), game], { encoding: "utf8", env: { ...base, ...env } });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout.trim();
  };
  it("defaults to the game's asset folder, where the studio counts it; ASSETCREW_COST_LOG wins", async () => {
    expect(py({})).toBe(path.join(game, "asset-studio/costs.jsonl"));
    expect(await spent()).toBe(0.5);
    const other = path.join(tmp, "other", `${plugin}.jsonl`);
    expect(py({ ASSETCREW_COST_LOG: other })).toBe(other);
    expect(fs.existsSync(other)).toBe(true);
  });
});

it("the three plugins offer the same setting", () => {
  for (const p of ["concept-art", "game-audio", "sprite-animation"]) {
    const m = JSON.parse(fs.readFileSync(path.join(PLUGINS, p, "assetcrew-plugin.json"), "utf8"));
    expect(m.settings.find((s: any) => s.id === "ASSETCREW_COST_LOG")?.env, p).toBe("ASSETCREW_COST_LOG");
  }
});
