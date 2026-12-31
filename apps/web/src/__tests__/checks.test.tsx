import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Checks, nextFrame } from "../components/Checks";
import { CompareVersions } from "../components/CompareVersions";
import { contain, isSolid, matchSubject, mixAlpha, subjectBox } from "../components/overlay";
import { reviewNote, withAddedNote, type NoteWas, type StatusCall } from "../../../../packages/schema/src/redo";
import { translate } from "../i18n";
import { conceptOf } from "../pages/EntityDetail";
import { useStudio } from "../store";
import type { Check, EntityDetail, VersionInfo } from "../types";

useStudio.setState({ lang: "en" });
const en = (k: string, p?: Record<string, string | number>) => translate("en", k, p);
const noop = () => {};

describe("checks beside Approve", () => {
  const checks: Check[] = [{ id: "edge", level: "look", text: { en: "Touches the right edge", vi: "Chạm cạnh phải" }, frames: [7, 8], by: "sprite-animation" }, { id: "loud", level: "info", text: "-16 LUFS" }];
  it("show what to look at, with its frames and a way to send it back; measurements are folded away", () => {
    const h = renderToStaticMarkup(<Checks checks={checks} onFrame={noop} onSendBack={noop} />);
    for (const x of ["Touches the right edge", "sprite-animation", en("checks.frame", { n: 7 }), en("checks.sendBack")]) expect(h).toContain(x);
    expect(h.split("<details")[1]).toContain("-16 LUFS");
    expect(h.split("<details")[1]).not.toContain(en("checks.sendBack"));
  });
  it("say so when it is in the note already, and are absent when there is nothing", () => {
    expect(renderToStaticMarkup(<Checks checks={checks} note={"late\nTouches the right edge"} onSendBack={noop} />)).toContain(en("checks.inNote"));
    expect(renderToStaticMarkup(<Checks checks={[]} />)).toBe("");
  });
  it("sending back adds to the open note; an answered request is not carried on", () => {
    const add = (was: NoteWas) => withAddedNote<StatusCall>({ state: "redo", addNote: "a" }, was).note;
    expect(add({})).toBe("a");
    expect(add({ note: "x" })).toBe("x\na");
    expect(add({ note: "x\na" })).toBe("x\na");
    expect(add({ note: "old", answeredBy: "v02" })).toBe("a");
    expect(add({ note: "typed since", answeredBy: "v02", noteFor: "v02" })).toBe("typed since\na");
    expect(add({ note: "about v02", answeredBy: "v03", noteFor: "v02" })).toBe("a");
    expect(add({ note: "love v01", newer: "v02", stillApproved: "v01" })).toBe("a"); expect(add({ note: "leg", newer: "v02", noteFor: "v02", stillApproved: "v01", approvedNote: "love" })).toBe("leg\na");
  });
  it("an agent reads which version a note beside a new one is about", () => {
    const x = { newer: "v02", stillApproved: "v01", note: "arm" };
    expect(reviewNote(x)[1]).toBe("review note on v01: arm"); expect(reviewNote({ ...x, noteFor: "v02" }, "idle")[1]).toBe("review note on idle v02 (written after this version came, waits for the person): arm");
  });
  it("the frame button goes through the list and starts again", () => {
    expect(nextFrame([7, 8])).toBe(7); expect(nextFrame([7, 8], 7)).toBe(8); expect(nextFrame([7, 8], 8)).toBe(7);
  });
});

describe("overlay of a concept and an animation", () => {
  /** w×h picture on `back` with a filled block at x,y,bw,bh */
  const pic = (w: number, h: number, back: number[], [x, y, bw, bh]: number[]) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.set(i >= x && i < x + bw && j >= y && j < y + bh ? [250, 120, 20, 255] : back, (j * w + i) * 4);
    return d;
  };
  it("finds the subject on a transparent and on a painted background; a single spark does not count", () => {
    const want = { x: 0.2, y: 0.3, w: 0.5, h: 0.6 };
    expect(subjectBox(pic(100, 100, [0, 0, 0, 0], [20, 30, 50, 60]), 100, 100)).toEqual(want);
    const painted = pic(100, 100, [40, 70, 70, 255], [20, 30, 50, 60]); painted.set([255, 255, 255, 255], (5 * 100 + 95) * 4);
    expect(subjectBox(painted, 100, 100)).toEqual(want);
    expect(subjectBox(pic(50, 50, [9, 9, 9, 255], [0, 0, 0, 0]), 50, 50)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("puts the concept's subject on the animation's: same height, same ground line, same middle", () => {
    const onto = contain(200, 100, 960, 640), a = { x: 0.25, y: 0.1, w: 0.5, h: 0.8 }, b = { x: 0.3, y: 0.2, w: 0.2, h: 0.4 };
    expect(onto).toEqual({ x: 0, y: 80, w: 960, h: 480 });
    const r = matchSubject(1000, 1000, b, onto, a);
    expect(r.h * b.h).toBeCloseTo(onto.h * a.h);
    expect(r.y + r.h * (b.y + b.h)).toBeCloseTo(onto.y + onto.h * (a.y + a.h));
    expect(r.x + r.w * (b.x + b.w / 2)).toBeCloseTo(onto.x + onto.w * (a.x + a.w / 2));
  });
  it("the slider shows only one side at its ends and both in the middle", () => {
    expect([mixAlpha(0), mixAlpha(50), mixAlpha(100)]).toEqual([[1, 0], [1, 1], [0, 1]]);
    expect([mixAlpha(0, true), mixAlpha(50, true), mixAlpha(100, true)]).toEqual([[1, 0], [1, 0.5], [0, 1]]); // a painted picture on top would hide the other one
    expect(isSolid(pic(10, 10, [9, 9, 9, 255], [0, 0, 0, 0]))).toBe(true); expect(isSolid(pic(10, 10, [0, 0, 0, 0], [2, 2, 5, 5]))).toBe(false);
  });
  it("the concept is only there to compare with: no approve or send back for it", () => {
    const v = (id: string): VersionInfo => ({ id, path: id, media: { type: "image", urls: [`/${id}.png`] } });
    const h = renderToStaticMarkup(<CompareVersions title="t" versions={[v("r1/B"), v("v01")]} pair={["r1/B", "v01"]} reference={(id) => id === "r1/B"} onAsk={noop} onApprove={noop} onRedo={noop} onClose={noop} />);
    for (const x of [en("compare.overlay"), en("compare.blink"), en("compare.reference"), en("compare.ask"), en("action.approveThis", { id: "v01" })]) expect(h).toContain(x);
    expect(h).not.toContain(en("action.approveThis", { id: "r1/B" })); expect(h).not.toContain(en("action.sendBackThis", { id: "r1/B" }));
  });
  it("compares with the chosen concept, else with the one its header is about", () => {
    const o = (key: string) => ({ key, url: "", path: key }); const rounds = [{ id: "r1", round: 1, path: "", options: [o("A"), o("B")] }, { id: "r2", round: 2, path: "", options: [o("A")] }];
    const c = (x: object) => ({ state: "pending", rounds, ...x }) as EntityDetail["concept"];
    expect(conceptOf(c({ pick: { round: 1, key: "B", roundId: "r1" } }))).toBe("r1/B");
    expect(conceptOf(c({ pick: { round: 1, key: "B" } }))).toBe("r1/B");
    expect(conceptOf(c({}))).toBeUndefined();
  });
});
