import { afterEach, describe, expect, it, vi } from "vitest";
import { onProjectChange, watchProject } from "../api/client";
import { keepsPageOnDrop } from "../devReload";

describe("keepsPageOnDrop", () => {
  it("keeps pages opened from another device, reloads on the dev machine", () => {
    for (const h of ["studio.example.com", "192.168.1.20", "localhost.example.com"]) expect(keepsPageOnDrop(h), h).toBe(true);
    for (const h of ["localhost", "studio.localhost", "127.0.0.1", "[::1]"]) expect(keepsPageOnDrop(h), h).toBe(false);
  });
});

describe("watchProject", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reports a change when the stream comes back after a drop, not on the first open", () => {
    const made: any[] = [];
    vi.stubGlobal("EventSource", class { static CLOSED = 2; readyState = 0; constructor() { made.push(this); } close() {} });
    const seen: string[] = [];
    const off = onProjectChange((p) => seen.push(p));
    const stop = watchProject("demo");
    made[0].onopen(); expect(seen).toEqual([]);
    made[0].onerror(); made[0].onopen(); expect(seen).toEqual(["demo"]);
    made[0].onopen(); expect(seen).toEqual(["demo"]);
    stop(); off();
  });
});
