import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readChecks } from "../src/checks.ts";
import { testApp } from "./helpers.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const LW = path.join(ROOT, "examples/lanternwood/asset-studio");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-checks-"));
const t = testApp();
afterAll(() => { t.cleanup(); fs.rmSync(tmp, { recursive: true, force: true }); });
const get = async (p: string) => (await t.call("GET", `/api/p/lanternwood${p}`)).json;

describe("checks of a version", () => {
  it("come from the version's meta.json: animation versions and sound takes", async () => {
    const v = (await get("/entities/wren")).slots.find((s: any) => s.id === "attack").versions[0];
    expect(v.checks).toContainEqual(expect.objectContaining({ id: "edge-right", level: "look", frames: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], by: "sprite-animation" }));
    const a = (await get("/audio")).find((x: any) => x.id === "gloam-battle");
    expect(a.takes.find((x: any) => x.path.includes("/v02/")).checks).toContainEqual(expect.objectContaining({ id: "loudness", level: "info" }));
  });
  it("never stand in the way of an approval", async () => {
    const v = (await get("/entities/wren")).slots.find((s: any) => s.id === "attack").versions[0];
    const r = await t.call("POST", "/api/p/lanternwood/entities/wren/status", { target: "slot:attack", state: "approved", version: "v01", files: v.files, rev: v.rev });
    expect(r.status).toBe(200);
  });
  it("entries that are no check are dropped, long ones are cut", () => {
    for (const x of [undefined, null, {}, { seam: { pass: false } }, [], [null, 3, { id: "x" }, { id: "x", level: "fail", text: "a" }, { id: "", level: "look", text: "a" }, { id: "x", level: "look", text: { vi: "chỉ tiếng Việt" } }]]) expect(readChecks(x)).toBeUndefined();
    expect(readChecks([{ id: "a", level: "look", text: "one\n two", frames: [0, 1.5, "2", 3], extra: 1 }])).toEqual([{ id: "a", level: "look", text: "one two", frames: [3] }]);
    expect(readChecks([{ id: "a", level: "info", text: { en: "x", vi: "y", fr: "z" }, by: "me" }])).toEqual([{ id: "a", level: "info", text: { en: "x", vi: "y" }, by: "me" }]);
    const many = readChecks(Array.from({ length: 99 }, () => ({ id: "a", level: "look", text: "x".repeat(9999) })))!;
    expect(many).toHaveLength(20); expect((many[0].text as string).length).toBe(400);
  });
});

describe("an agent told about an asset gets the review note", () => {
  const text = async (m: object) => (await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", label: "x", ...m }] })).json.text as string;
  const status = (p: string, b: object) => t.call("POST", `/api/p/lanternwood${p}/status`, b);
  it("slot, whole entity, sound and UI part", async () => {
    expect((await status("/entities/gloamling", { target: "slot:walk", state: "redo", version: "v01", note: "hops too high\nand too fast" })).status).toBe(200);
    const slot = await text({ type: "slot", id: "gloamling", slot: "walk", version: "v01" });
    expect(slot).toContain("\nreview note on v01 (sent back, not answered yet): hops too high\n  and too fast\npaths:");
    expect(await text({ type: "entity", id: "gloamling" })).toContain("review note on walk v01 (sent back, not answered yet): hops too high");
    expect(await text({ type: "audio", id: "gloam-death" })).toMatch(/review note.*Too synthetic/);
    expect(await text({ type: "ui", id: "icon/moonstone" })).toMatch(/review note.*egg at 48 px/);
  });
  it("says when a newer version already answers it, and nothing without a note", async () => {
    expect((await status("/entities/thornhound", { target: "slot:walk", state: "redo", version: "v01", note: "feet slide" })).status).toBe(200);
    expect(await text({ type: "slot", id: "fennick", slot: "idle" })).not.toContain("review note");
    const seeded = testApp();
    try {
      const r = await seeded.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "slot", id: "thornhound", slot: "walk", label: "x" }] });
      expect(r.json.text).toMatch(/review note on v01 \(answered by v02, which waits for the person\): Feet slide/);
      // a check added to an answered request starts a new note, unless the person has written there since
      const put = (b: object) => seeded.call("POST", "/api/p/lanternwood/entities/thornhound/status", { target: "slot:walk", ...b });
      const walk = (r: any) => r.json.slots.find((s: any) => s.id === "walk");
      expect(walk(await put({ state: "pending", note: "v02: tail clips" }))).toMatchObject({ redoOn: "v01", answeredBy: "v02", noteFor: "v02" });
      expect((await seeded.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "slot", id: "thornhound", slot: "walk", label: "x" }] })).json.text).toContain("review note on v02 (written after this version came, waits for the person): v02: tail clips");
      expect(walk(await put({ state: "redo", version: "v02", addNote: "right edge" }))).toMatchObject({ redoOn: "v02", note: "v02: tail clips\nright edge" });
    } finally { seeded.cleanup(); }
    const fresh = testApp();
    try {
      const r = await fresh.call("POST", "/api/p/lanternwood/entities/thornhound/status", { target: "slot:walk", state: "redo", version: "v02", addNote: "right edge" });
      expect(r.json.slots.find((s: any) => s.id === "walk").note).toBe("right edge");
    } finally { fresh.cleanup(); }
  });
});

const py = (...a: string[]) => spawnSync("python3", a, { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
const noImaging = py("-c", "import numpy, PIL").status !== 0;
describe.skipIf(noImaging)("the scripts that write checks", () => {
  const V2F = path.join(ROOT, "plugins/sprite-animation/scripts/video2frames.py"), CM = path.join(ROOT, "plugins/concept-match/scripts/concept_match.py");
  const copy = (name: string) => { const d = path.join(tmp, name, "anim/attack/v01"); fs.cpSync(path.join(LW, "entities/wren/anim/attack/v01"), d, { recursive: true }); return d; };
  const meta = (d: string) => JSON.parse(fs.readFileSync(path.join(d, "meta.json"), "utf8"));
  it("each replaces its own entries and leaves the rest of the file alone", () => {
    const d = copy("a"); const { checks: _c, ...before } = meta(d);
    const found = path.join(tmp, "f.json"); fs.writeFileSync(found, JSON.stringify([{ id: "hat", text: { en: "The hat lost its leaves." }, frames: [2] }]));
    expect(py(CM, "write", d, "--findings", found).status).toBe(0);
    expect(py(V2F, "check", d, "--write").status).toBe(0);
    expect(py(CM, "write", d, "--findings", found).status).toBe(0);
    const { checks, ...after } = meta(d);
    expect(after).toEqual(before);
    expect(checks.filter((c: any) => c.by === "concept-match")).toEqual([{ id: "hat", level: "look", text: { en: "The hat lost its leaves." }, frames: [2], by: "concept-match" }]);
    expect(checks.filter((c: any) => c.id === "edge-right")).toHaveLength(1);
    expect(readChecks(checks)).toHaveLength(checks.length);
  });
  it("concept-match refuses a folder that is no version, and findings without a text", () => {
    const bad = path.join(tmp, "bad.json"); fs.writeFileSync(bad, JSON.stringify([{ id: "x" }]));
    expect(py(CM, "write", copy("b"), "--findings", bad).stderr).toContain('needs a "text"');
    expect(py(CM, "write", tmp, "--findings", bad).stderr).toContain("not a version folder");
  });
  it("a check without --key or --loop keeps what it did not measure", () => {
    const d = path.join(tmp, "stag/anim/idle/v01"); fs.cpSync(path.join(LW, "entities/hollow-stag/anim/idle/v01"), d, { recursive: true });
    const ids = () => meta(d).checks.map((c: any) => c.id); expect(ids()).toContain("seam");
    const m = meta(d); delete m.loop; m.checks.push({ id: "halo", level: "look", text: "rim", by: "sprite-animation" }); fs.writeFileSync(path.join(d, "meta.json"), JSON.stringify(m));
    expect(py(V2F, "check", d, "--write").status).toBe(0);
    expect(ids().filter((x: string) => x === "seam" || x === "halo").sort()).toEqual(["halo", "seam"]);
  });
  it("frames count as in the studio: 2 before 10", () => {
    const r = py("-c", `import sys; sys.path.insert(0, ${JSON.stringify(path.dirname(CM))}); import concept_match as c; print(sorted(["10.png", "2.png", "1.png"], key=c.natural))`);
    expect(r.stdout.trim()).toBe("['1.png', '2.png', '10.png']");
  });
  it("concept-match draws the board and the details", () => {
    const out = path.join(tmp, "new/folder/board.jpg");
    const r = py(CM, "board", path.join(LW, "entities/wren/concept/r2/B.webp"), copy("c"), "--out", out);
    expect(r.stderr).toBe(""); for (const f of [out, out.replace(".jpg", "-details.jpg"), out.replace(".jpg", "-frames.jpg")]) expect(fs.statSync(f).size).toBeGreaterThan(10_000);
  });
});

const noFfmpeg = spawnSync("ffmpeg", ["-version"]).status !== 0;
describe.skipIf(noFfmpeg || py("-c", "").status !== 0)("game-audio check", () => {
  const GA = path.join(ROOT, "plugins/game-audio/scripts/game_audio.py");
  it("refuses a file that is not there or cannot be read, and writes nothing", () => {
    const d = path.join(tmp, "audio/music/x/v01"); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "bad.ogg"), "no audio");
    for (const f of ["zz.wav", "bad.ogg"]) expect(py(GA, "check", path.join(d, f), "--write").status).not.toBe(0);
    expect(fs.existsSync(path.join(d, "meta.json"))).toBe(false);
  });
  it.skipIf(process.platform === "win32")("leaves the next command pasted into the terminal alone", () => {
    const f = path.join(LW, "audio/music/gloam-battle/v02/A.ogg");
    const r = spawnSync("sh", ["-c", `python3 "${GA}" check "${f}" >/dev/null; cat`], { encoding: "utf8", input: "next command\n", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    expect(r.stdout).toBe("next command\n");
  });
  it("does not look for a loop point in a sound effect", () => {
    const wav = (kind: string) => {
      const f = path.join(tmp, "audio", kind, "hit/v01/A.wav"); fs.mkdirSync(path.dirname(f), { recursive: true });
      spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=440:duration=1.5", "-af", "afade=t=out:st=0.2:d=1.3", f]); return f;
    };
    const seam = (f: string) => "seam" in JSON.parse(py(GA, "check", f).stdout);
    expect(seam(wav("sfx"))).toBe(false); expect(seam(wav("music"))).toBe(true);
  });
  it("says when a take is silent, and prints JSON", () => {
    const f = path.join(tmp, "audio/sounds/mute/v01/A.wav"); fs.mkdirSync(path.dirname(f), { recursive: true });
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "1.5", f]);
    const r = JSON.parse(py(GA, "check", f).stdout); expect(r.lufs).toBeNull(); expect(r.checks).toEqual([expect.objectContaining({ id: "silent", level: "look" })]);
  });
});
