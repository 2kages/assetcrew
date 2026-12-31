import { describe, expect, it } from "vitest";
import { dateRange, dayCounts, dayKey, inRange, newestIn, rangeParts, rangeSpec, timesOf } from "../components/dateFilter";

// local times, so the tests hold in any time zone
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const NOW = at(2026, 12, 20, 10, 30);

describe("dateRange", () => {
  it("presets are local calendar days relative to now", () => {
    expect(dateRange("today", NOW)).toEqual({ from: at(2026, 12, 20), to: at(2026, 12, 21) });
    expect(dateRange("yesterday", NOW)).toEqual({ from: at(2026, 12, 19), to: at(2026, 12, 20) });
    expect(dateRange("7d", NOW)).toEqual({ from: at(2026, 12, 14), to: at(2026, 12, 21) });
    expect(dateRange("30d", NOW)!.from).toBe(at(2026, 11, 21));
  });
  it("one day, a range, open ends, a reversed range; junk is no filter", () => {
    expect(dateRange("2026-12-18", NOW)).toEqual({ from: at(2026, 12, 18), to: at(2026, 12, 19) });
    expect(dateRange("2026-12-01..2026-12-18", NOW)).toEqual({ from: at(2026, 12, 1), to: at(2026, 12, 19) });
    expect(dateRange("2026-12-18..", NOW)).toEqual({ from: at(2026, 12, 18), to: Infinity });
    expect(dateRange("..2026-12-18", NOW)).toEqual({ from: -Infinity, to: at(2026, 12, 19) });
    expect(dateRange("2026-12-18..2026-12-01", NOW)).toEqual({ from: at(2026, 12, 1), to: at(2026, 12, 19) });
    for (const bad of ["", "..", "soon", "2026-1-1", "2026-12-01..x"]) expect(dateRange(bad, NOW)).toBeNull();
  });
  it("just before local midnight is still that day", () => {
    const r = dateRange("yesterday", NOW)!;
    expect(inRange([iso(at(2026, 12, 19, 23, 59))], r)).toBe(true);
    expect(inRange([iso(at(2026, 12, 20, 0, 0))], r)).toBe(false);
  });
});

describe("items", () => {
  const item = { time: iso(at(2026, 12, 20, 9)), times: [iso(at(2026, 12, 16, 11)), iso(at(2026, 12, 20, 9))] };
  it("an item matches when any of its generations is in range (retried today, first made on the 16th)", () => {
    expect(inRange(timesOf(item), dateRange("2026-12-16", NOW)!)).toBe(true);
    expect(inRange(timesOf(item), dateRange("yesterday", NOW)!)).toBe(false);
    expect(timesOf({ time: "2026-12-01T00:00:00Z" })).toEqual(["2026-12-01T00:00:00Z"]);
    expect(timesOf({})).toEqual([]);
  });
  it("newestIn picks the newest generation inside the filter", () => {
    expect(newestIn(timesOf(item), dateRange("2026-12-16", NOW))).toBe(at(2026, 12, 16, 11));
    expect(newestIn(timesOf(item), null)).toBe(at(2026, 12, 20, 9));
    expect(newestIn([], null)).toBeUndefined();
  });
  it("dayCounts counts an item once per day it had a generation, newest day first", () => {
    expect(dayCounts([item, { time: iso(at(2026, 12, 20, 1)) }, { times: ["bad"] }])).toEqual([["2026-12-20", 2], ["2026-12-16", 1]]);
    expect(dayKey(at(2026, 1, 5, 23, 59))).toBe("2026-01-05");
  });
  it("range values round-trip through the two day inputs", () => {
    expect(rangeSpec("2026-12-01", "2026-12-18")).toBe("2026-12-01..2026-12-18");
    expect(rangeSpec("2026-12-18", "2026-12-18")).toBe("2026-12-18");
    expect(rangeSpec("", "")).toBe("");
    expect(rangeParts("2026-12-01..")).toEqual(["2026-12-01", ""]);
    expect(rangeParts("2026-12-18")).toEqual(["2026-12-18", "2026-12-18"]);
    expect(rangeParts("today")).toEqual(["", ""]);
  });
});
