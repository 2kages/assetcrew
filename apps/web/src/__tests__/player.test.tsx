import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { anchorOf, loops, neighbours, shownWidth, stepFrame, VIEW } from "../components/player";
import { Viewer, ViewTools } from "../components/Viewer";
import { translate } from "../i18n";
import { useStudio } from "../store";
import type { VersionInfo } from "../types";

useStudio.setState({ lang: "en" });
const en = (k: string) => translate("en", k);
type Media = VersionInfo["media"];
const frames: Media = { type: "frames", urls: ["/1.png", "/2.png", "/3.png"], fps: 12 };

describe("playing once or in a loop", () => {
  it("the version's own setting counts, then the slot's; media outside a slot repeats", () => {
    expect([loops({ ...frames, loop: false }, true), loops({ ...frames, loop: true }, false)]).toEqual([false, true]);
    expect([loops(frames, true), loops(frames, false), loops(frames, undefined)]).toEqual([true, false, true]);
  });
  it("steps around the end of a loop, and stops at the ends of a clip that plays once", () => {
    expect([stepFrame(2, 1, 3, true), stepFrame(0, -1, 3, true)]).toEqual([0, 2]);
    expect([stepFrame(2, 1, 3, false), stepFrame(0, -1, 3, false), stepFrame(1, 1, 3, false)]).toEqual([2, 0, 2]);
  });
  it("ghosts are the neighbours; the last and the first frame are neighbours only in a loop", () => {
    expect([neighbours(0, 3, true), neighbours(0, 3, false), neighbours(2, 3, false)]).toEqual([[2, 1], [undefined, 1], [1, undefined]]);
    expect(neighbours(0, 1, true)).toEqual([undefined, undefined]);
  });
  it("the viewer uses it: no frame before the first of a clip that plays once, and a video that ends", () => {
    const back = (loop?: boolean) => /aria-disabled="(\w+)"[^>]*title="Previous frame"/.exec(renderToStaticMarkup(<Viewer media={frames} loop={loop} />))?.[1];
    expect([back(false), back(true), back()]).toEqual(["true", "false", "false"]);
    const video = (loop: boolean) => renderToStaticMarkup(<Viewer media={{ type: "video", urls: ["/a.mp4"] }} loop={loop} />);
    expect(video(true)).toContain('loop=""'); expect(video(false)).not.toContain('loop=""');
  });
});

describe("how the picture is shown", () => {
  it("fits by default; 1:1 counts CSS pixels per picture pixel", () => {
    expect(shownWidth(VIEW, 48, 96, "296px")).toBe("min(100%, 48px, calc(296px * 0.5))");
    expect(shownWidth({ zoom: 3, px: false }, 48, 96, "296px")).toBe("300%");
    expect([1, 4].map((zoom) => shownWidth({ zoom, px: true }, 48, 96, "296px"))).toEqual(["48px", "192px"]);
    const tools = (px: boolean) => renderToStaticMarkup(<ViewTools view={{ ...VIEW, px }} set={() => {}} />);
    expect(tools(false)).toContain(">3×<"); expect(tools(true)).toContain(">8×<");
  });
  it("only a usable anchor counts", () => {
    expect(anchorOf([0.5, 1])).toEqual([0.5, 1]);
    for (const x of [undefined, [0.5], [64, 120], ["a", 1], { x: 0.5, y: 1 }]) expect(anchorOf(x)).toBeUndefined();
  });
  it("the review aids sit behind one button, and only when there is something to aid", () => {
    const h = (m: Media) => renderToStaticMarkup(<Viewer media={m} />);
    expect(h(frames)).toContain('aria-expanded="false"'); expect(h(frames)).not.toContain(en("viewer.ghost"));
    expect(h({ type: "image", urls: ["/a.png"] })).not.toContain("aria-expanded");
    expect(h({ type: "image", urls: ["/a.png"], anchor: [0.5, 1] })).toContain("aria-expanded");
  });
});
