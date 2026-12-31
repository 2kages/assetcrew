import { describe, expect, it } from "vitest";
import { nextQuery } from "../layout/urlState";

describe("nextQuery", () => {
  it("adds up setters called in the same tick (tree: cat then feat)", () => {
    const stale = new URLSearchParams("tab=components&feat=old");
    nextQuery(stale, (q) => q.set("cat", "font"));
    const out = nextQuery(stale, (q) => q.delete("feat"));
    expect(out.toString()).toBe("tab=components&cat=font");
  });
  it("starts from the router's params again on the next tick", async () => {
    nextQuery(new URLSearchParams("a=1"), (q) => q.set("b", "2"));
    await Promise.resolve();
    expect(nextQuery(new URLSearchParams("c=3"), () => {}).toString()).toBe("c=3");
  });
});
