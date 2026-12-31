import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { nativeAdapter } from "../../../apps/server/src/adapters/native.ts";
import { readWeekBudget } from "../../../apps/server/src/budget.ts";
import { projectFromYaml } from "../../../apps/server/src/config.ts";

const SCRIPTS = path.resolve(import.meta.dirname, "../scripts");
const DEMO = path.resolve(import.meta.dirname, "../../../examples/lanternwood/asset-studio/entities/bramble/concept/r1");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-rounds-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { ASSETCREW_COST_LOG: _log, CONCEPT_ART_PROVIDER: _prov, GEMINI_IMAGE_COST: _cost, GOOGLE_API_KEY: _google, ...base } = process.env;
const env = { ...base, ASSETCREW_DATA: path.join(tmp, "data"), ASSETCREW_URL: "http://127.0.0.1:9", RUNWARE_API_KEY: "", OPENAI_API_KEY: "", GEMINI_API_KEY: "", PYTHONDONTWRITEBYTECODE: "1" };
const noPython = spawnSync("python3", ["--version"]).status !== 0;

let game = "", n = 0;
beforeEach(() => {
  game = path.join(tmp, `game${n++}`); const dir = path.join(game, "asset-studio/entities/fox"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "entity.json"), '{"kind":"hero"}');
});
const round = (r: string, f = "") => path.join(game, "asset-studio/entities/fox/concept", r, f);
const json = (r: string) => JSON.parse(fs.readFileSync(round(r, "round.json"), "utf8"));
const costs = (): any[] => { const f = path.join(game, "asset-studio/costs.jsonl"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []; };
const png = (w: number, h: number, tail = "") => {
  const b = Buffer.alloc(33); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return Buffer.concat([b, Buffer.from(tail)]);
};
const file = (name: string, data: Buffer | string) => { const f = path.join(tmp, name); fs.writeFileSync(f, data); return f; };

// `answer` is Python: answer(i, url, body) gives the reply to request number i, or raises. Nothing reaches the network.
const FAKE = `import base64, http.client, io, json, sys
sys.path.insert(0, sys.argv[1])
import concept_art, providers
IMG = b"RIFF0000WEBPpicture"; B64 = base64.b64encode(IMG).decode(); sent = []
ns = dict(globals()); exec(sys.argv[2], ns)
def urlopen(req, timeout=None):
    url = req if isinstance(req, str) else req.full_url
    body = None if isinstance(req, str) else json.loads(req.data)
    sent.append(url); r = ns["answer"](len(sent) - 1, url, body)
    return io.BytesIO(r if isinstance(r, bytes) else json.dumps(r).encode())
providers.urllib.request.urlopen = urlopen; providers.time.sleep = lambda s: None
try:
    concept_art.main(sys.argv[3:])
finally:
    print("SENT", len(sent))`;
const run = (...a: string[]) => spawnSync("python3", [path.join(SCRIPTS, "concept_art.py"), "concept", "fox", "--root", game, ...a], { encoding: "utf8", env });
const fake = (key: string, answer: string, ...a: string[]) =>
  spawnSync("python3", ["-c", FAKE, SCRIPTS, answer, "concept", "fox", "--root", game, "--prompt", "a small fox", ...a], { encoding: "utf8", env: { ...env, [key]: "test" } });

describe.skipIf(noPython)("concept --from-file", () => {
  it("files pictures as the next round, unchanged, without a key, a cost line or the source path", () => {
    const a = file("one.png", png(640, 480)), b = path.join(DEMO, "A.webp");
    const args = ["--from-file", a, "--from-file", b, "--option", "hood", "--option", "it's old", "--prompt", "a small fox", "--model", "my paint app"];
    const dry = run(...args, "--dry-run"); expect(dry.status, dry.stderr).toBe(0); expect(dry.stdout).toContain("[A] one.png  640x480"); expect(fs.existsSync(round("r1"))).toBe(false);
    const r = run(...args); expect(r.status, r.stderr).toBe(0);
    expect(fs.readdirSync(round("r1")).sort()).toEqual(["A.png", "B.webp", "round.json"]);
    expect(fs.readFileSync(round("r1", "A.png")).equals(fs.readFileSync(a))).toBe(true); expect(fs.readFileSync(round("r1", "B.webp")).equals(fs.readFileSync(b))).toBe(true);
    const j = json("r1");
    expect(j).toMatchObject({ model: "my paint app", cost: 0, provider: "local-file", options: { A: { prompt: "hood", size: "640x480" }, B: { prompt: "it's old" } } });
    expect(j.prompt).toContain("Character concept art"); expect(j.prompt).toContain("a small fox");
    const text = JSON.stringify(j); expect(text).not.toContain(tmp); expect(text).not.toContain("one.png"); expect(costs()).toEqual([]);
    const again = run("--from-file", a); expect(again.status, again.stderr).toBe(0); // no prompt, no model
    expect(json("r2")).toMatchObject({ prompt: null, model: null, size: "640x480" });
  }, 60_000);
  it("goes by the content, not the name, and reads the size behind a long JPEG header", () => {
    const seg = Buffer.alloc(60_004); seg.set([0xff, 0xe2, 0xea, 0x62]); // a 60002 byte profile
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg, seg, Buffer.from([0xff, 0xc0, 0, 17, 8, 1, 0x2c, 1, 0x90]), Buffer.alloc(20)]);
    const r = run("--from-file", file("photo.JPEG", jpg), "--from-file", file("wrong.webp", png(8, 9))); expect(r.status, r.stderr).toBe(0);
    expect(fs.readdirSync(round("r1")).sort()).toEqual(["A.jpeg", "B.png", "round.json"]);
    expect(json("r1")).toMatchObject({ size: null, options: { A: { size: "400x300" }, B: { size: "8x9" } } });
  }, 60_000);
  it("refuses what is not a new picture, and writes nothing", () => {
    const a = file("a.png", png(10, 10)), copy = file("copy.png", png(10, 10)); const big = file("big.png", png(5, 5)); fs.truncateSync(big, 51 * 1024 * 1024);
    const bad: [string[], string][] = [[["--from-file", path.join(tmp, "none.png")], "no such file"], [["--from-file", tmp], "not a regular file"], [["--from-file", file("t.png", "hello")], "not a PNG, WebP or JPEG"],
      [["--from-file", file("cut.png", png(1, 1).subarray(0, 12))], "looks damaged"], [["--from-file", big], "larger than 50 MB"], [["--from-file", copy, "--ref", a], "the same picture as a --ref"],
      [["--from-file", a, "--from-file", copy], "the same picture as a.png"], [["--from-file", a, "--option", "x", "--option", "y"], "one --option per file"], [["--from-file", a, "--size", "8x8"], "--size and --seed"], [[], "--prompt is required (or --from-file)"]];
    for (const [args, why] of bad) { const r = run(...args); expect(r.status, why).not.toBe(0); expect(r.stderr).toContain(why); expect(r.stderr).not.toContain("Traceback"); }
    expect(fs.existsSync(path.dirname(round("r1")))).toBe(false);
  }, 60_000);
});

describe.skipIf(noPython)("a paid round where something fails", () => {
  it("OpenAI: keeps the pictures before the failure, sends nothing after it, logs an unknown price as null", async () => {
    const r = fake("OPENAI_API_KEY", `def answer(i, url, body):
    if i == 1: return {"error": {"message": "blocked"}}
    return {"data": [{"b64_json": B64}]}`, "--provider", "openai", "--option", "hood", "--option", "it's old", "--option", "scarf", "--seed", "5");
    expect(r.status, r.stderr).toBe(4); expect(r.stdout).toContain("SENT 2"); expect(r.stdout).toContain("cost unknown");
    expect(fs.readdirSync(round("r1")).sort()).toEqual(["A.webp", "round.json"]);
    expect(json("r1").cost).toBeNull(); expect(Object.keys(json("r1").options)).toEqual(["A"]); expect(json("r1").note).toContain("Did not arrive: B, C.");
    expect(r.stderr).toContain("Missing: B, C"); expect(r.stderr).toContain("OpenAI: blocked"); expect(r.stderr).toContain(`only --option 'it'"'"'s old' --option scarf --seed 8`);
    expect(costs()).toHaveLength(1); expect(costs()[0]).toMatchObject({ cost: null, out: "asset-studio/entities/fox/concept/r1/A.webp" });
    expect((await readWeekBudget(game, new Date(Date.now() + 1000))).weekSpent).toBe(0);
    // the page prints a cost it is given: the studio must leave an unknown one out
    const cfg = projectFromYaml({ id: "game", names: { en: "game" }, adapter: "native", root: game, kinds: [] }, path.join(game, "project.yaml"), path.join(tmp, "data"))!;
    expect(nativeAdapter(cfg).detail("fox")!.concept.rounds[0].cost).toBeUndefined();
  }, 60_000);
  it("Gemini: a connection cut in the middle of an answer does not lose the picture before it", () => {
    const r = fake("GEMINI_API_KEY", `def answer(i, url, body):
    if i == 1: raise http.client.IncompleteRead(b"")
    return {"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": B64}}]}}]}`, "--provider", "gemini", "--n", "2");
    expect(r.status, r.stderr).toBe(4); expect(fs.existsSync(round("r1", "A.png"))).toBe(true); expect(r.stderr).toContain("may have been billed"); expect(r.stderr).toContain("with only --n 1");
    expect(costs().map((c) => c.cost)).toEqual([0.039]);
  }, 60_000);
  it("Runware: an error entry and a failed download leave the other options, and every charge is logged", () => {
    const r = fake("RUNWARE_API_KEY", `def answer(i, url, body):
    if url.endswith("/B.webp"): raise OSError("connection reset")
    if i: return IMG
    a, b, c = [t["taskUUID"] for t in body]
    return {"data": [{"taskUUID": b, "imageURL": "https://img.test/B.webp", "cost": 0.002}, {"taskUUID": c, "imageURL": "https://img.test/C.webp", "cost": 0.003}], "errors": [{"taskUUID": a, "message": "bad prompt"}]}`, "--n", "3");
    expect(r.status, r.stderr).toBe(4); expect(fs.readdirSync(round("r1")).sort()).toEqual(["C.webp", "round.json"]);
    expect(json("r1").cost).toBe(0.005); expect(costs().map((c) => [path.basename(c.out), c.cost])).toEqual([["B", 0.002], ["C.webp", 0.003]]);
    expect(r.stderr).toContain("Runware: bad prompt"); expect(r.stderr).toContain("download it from https://img.test/B.webp"); expect(r.stderr).toContain("To continue with A: run the same command again with only --n 1");
  }, 60_000);
  it("a charge is logged also when the picture cannot be cropped or written", () => {
    const paid = `def full(*a): raise OSError("disk full")
STEP
def answer(i, url, body): return {"data": [{"b64_json": B64}]}`;
    const crop = fake("OPENAI_API_KEY", paid.replace("STEP", "concept_art.crop_exact = full"), "--provider", "openai", "--n", "1", "--size", "1000x1000");
    expect(crop.status, crop.stderr).toBe(0); expect(fs.existsSync(round("r1", "A.webp"))).toBe(true); expect(costs()).toHaveLength(1);
    const map = spawnSync("python3", ["-c", FAKE, SCRIPTS, paid.replace("STEP", "concept_art.Path.write_bytes = full"), "map", "marsh", "--root", game, "--prompt", "a marsh", "--provider", "openai", "--size", "1024x1024"], { encoding: "utf8", env: { ...env, OPENAI_API_KEY: "test" } });
    expect(map.status).not.toBe(0); expect(costs().map((c) => c.out).at(-1)).toBe("asset-studio/maps/marsh.webp"); expect(costs()).toHaveLength(2);
  }, 60_000);
  it("no picture at all: no round, but a charge is still logged", () => {
    const lost = `def answer(i, url, body):
    if i: raise OSError("down")
    return {"data": [{"taskUUID": body[0]["taskUUID"], "imageURL": "https://img.test/A.webp", "cost": 0.002}]}`;
    const r = fake("RUNWARE_API_KEY", lost, "--n", "1"); expect(r.status).toBe(1); expect(r.stderr).toContain("no picture arrived"); expect(r.stderr).toContain("https://img.test/A.webp");
    expect(fs.existsSync(round("r1"))).toBe(false); expect(costs().map((c) => c.cost)).toEqual([0.002]);
    const none = fake("OPENAI_API_KEY", `def answer(i, url, body): return {"error": {"message": "no credit"}}`, "--provider", "openai");
    expect(none.status).toBe(1); expect(none.stderr).toContain("OpenAI: no credit"); expect(none.stdout).toContain("SENT 1"); expect(costs()).toHaveLength(1);
  }, 60_000);
});
