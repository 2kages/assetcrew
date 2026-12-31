import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cachedBudget, pendingBudget, readWeekBudget, weekStart } from "../src/budget.ts";

describe("14: Overview.budget reads this week's costs*.jsonl under the project root", () => {
  it("sums only lines of this week (Mon–Sun, local), dedups, ignores node_modules and other filenames", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-budget-"));
    const now = new Date(2026, 11, 4, 12, 0, 0); // Fri 2026-12-04 → week starts Mon 2026-11-30
    expect(weekStart(now).getDate()).toBe(30); expect(weekStart(now).getMonth()).toBe(10);
    const l = (at: string, cost: number, out = at) => JSON.stringify({ at, model: "m", out, cost });
    fs.mkdirSync(path.join(root, "work/x"), { recursive: true }); fs.mkdirSync(path.join(root, "node_modules/p"), { recursive: true });
    fs.writeFileSync(path.join(root, "work/x/costs.jsonl"), [l("2026-12-01T10:00:00", 1.5), l("2026-12-01T10:00:00", 1.5), l("2026-11-29T23:59:00", 9), l("2026-12-03T08:00:00", 0.25), "garbage", ""].join("\n"));
    fs.writeFileSync(path.join(root, "node_modules/p/costs.jsonl"), l("2026-12-02T10:00:00", 100));
    fs.writeFileSync(path.join(root, "work/x/other.jsonl"), l("2026-12-02T10:00:00", 100));
    const inWeek = await readWeekBudgetFor(root, now);
    expect(inWeek.weekSpent).toBe(1.75);
    expect((await readWeekBudgetFor(root, new Date(2026, 11, 9, 12))).weekSpent).toBe(0); // next week: nothing yet
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe("the budget is shown only when there is something to show", () => {
  const roots: string[] = []; const env = process.env.ASSETCREW_WEEK_BUDGET;
  afterEach(() => { if (env === undefined) delete process.env.ASSETCREW_WEEK_BUDGET; else process.env.ASSETCREW_WEEK_BUDGET = env; for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
  const shown = async (limit: string | undefined, cost?: number) => {
    if (limit === undefined) delete process.env.ASSETCREW_WEEK_BUDGET; else process.env.ASSETCREW_WEEK_BUDGET = limit;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-budget-")); roots.push(root);
    if (cost) fs.writeFileSync(path.join(root, "costs.jsonl"), JSON.stringify({ at: new Date().toISOString(), cost }));
    cachedBudget(root); const scan = pendingBudget(root); await scan;
    return { value: cachedBudget(root), scanned: !!scan };
  };
  it("no limit: absent until something is spent, then the spend without a limit nobody chose", async () => {
    expect((await shown(undefined)).value).toBeUndefined();
    expect((await shown(undefined, 1.5)).value).toEqual({ weekLimit: null, weekSpent: 1.5 });
    expect((await shown("lots", 1.5)).value).toEqual({ weekLimit: null, weekSpent: 1.5 }); // not a number: no limit
  });
  it("a limit is shown even when nothing was spent", async () => {
    expect((await shown("35")).value).toEqual({ weekLimit: 35, weekSpent: 0 });
  });
  it("0 and off turn it off: nothing shown, nothing scanned", async () => {
    for (const v of ["0", "off", "OFF"]) expect(await shown(v, 5), v).toEqual({ value: undefined, scanned: false });
  });
});

// only files changed this week are read: keep them fresh so the test date only decides which lines count
async function readWeekBudgetFor(root: string, now: Date) {
  for (const f of ["work/x/costs.jsonl", "node_modules/p/costs.jsonl", "work/x/other.jsonl"]) fs.utimesSync(path.join(root, f), now, now);
  return readWeekBudget(root, now);
}
