import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readWeekBudget } from "../../../apps/server/src/budget.ts";

// game_audio.py against a local stand-in for Runware: nothing here reaches the network or costs anything.
const SCRIPTS = path.resolve(import.meta.dirname, "../scripts");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-takes-"));
const noTools = spawnSync("python3", ["--version"]).status !== 0 || !/libopus|libvorbis/.test(spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout ?? "");

/** One second of a 440 Hz tone that fades out, 16-bit mono. */
const wav = (() => {
  const rate = 48000, b = Buffer.alloc(44 + rate * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + rate * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(rate * 2, 40);
  for (let i = 0; i < rate; i++) b.writeInt16LE(Math.round(12000 * Math.sin((i * 2 * Math.PI * 440) / rate) * (1 - i / rate)), 44 + i * 2);
  return b;
})();

let polls: any[] = [], submits = 0, base = "", game = "", n = 0, submit: "ok" | "drop" = "ok";
const take = (id: string, cost: number | undefined, file = "ok.wav") => ({ audioUUID: id, status: "success", audioURL: `${base}/${file}`, cost });
const server = http.createServer((req, res) => {
  if (req.method === "GET") { if (req.url === "/ok.wav") res.end(wav); else res.writeHead(503).end(); return; }
  let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
    if (JSON.parse(body)[0].taskType === "audioInference") { submits++; if (submit === "drop") { req.socket.destroy(); return; } res.end(`{"data":[]}`); return; }
    const a = polls.length > 1 ? polls.shift() : polls[0]; // the last answer repeats, as Runware does
    if (a === "gateway") { res.writeHead(502).end("<html>"); return; }
    if (a === "busy") { res.writeHead(429).end(`{"errors":[{"message":"rate limit"}]}`); return; }
    res.writeHead(a.errors && !a.data ? 400 : 200).end(JSON.stringify(a));
  });
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { submits = 0; submit = "ok"; game = path.join(tmp, `game${n++}`); fs.mkdirSync(path.join(game, "asset-studio/audio"), { recursive: true }); });

/** The script with its API address pointed at the stand-in, and a clock that jumps instead of waiting. */
const sfx = (takes: number) => {
  const code = `import sys, time, urllib.request
sys.path.insert(0, sys.argv.pop(1)); base = sys.argv.pop(1); import game_audio
real, now, skipped = urllib.request.urlopen, time.time, [0]
def sleep(s): skipped[0] += s
def urlopen(req, *a, **k):
    if isinstance(req, urllib.request.Request): req.full_url = req.full_url.replace("https://api.runware.ai", base)
    url = req if isinstance(req, str) else req.full_url
    assert url.startswith("http://127.0.0.1:"), url
    return real(req, *a, **k)
time.sleep = sleep; time.time = lambda: now() + skipped[0]; urllib.request.urlopen = urlopen
game_audio.main()`;
  const { ASSETCREW_COST_LOG: _, ...env } = process.env;
  const p = spawn("python3", ["-c", code, SCRIPTS, base, "sfx", "hit", "--root", game, "--prompt", "a hit", "--takes", String(takes), "--raw-dir", path.join(game, "raw")],
    { env: { ...env, RUNWARE_API_KEY: "test-key-not-real", ASSETCREW_DATA: path.join(tmp, "data"), ASSETCREW_URL: "http://127.0.0.1:9", PYTHONDONTWRITEBYTECODE: "1" } });
  let text = ""; p.stdout.on("data", (d) => (text += d)); p.stderr.on("data", (d) => (text += d));
  return new Promise<{ code: number | null; text: string }>((r) => p.on("close", (code) => r({ code, text })));
};
const costs = () => fs.readFileSync(path.join(game, "asset-studio/costs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((l) => [path.posix.basename(l.out), l.cost]);
const v01 = () => fs.readdirSync(path.join(game, "asset-studio/audio/sound/hit/v01")).sort();

describe.skipIf(noTools)("game_audio.py keeps what is paid", () => {
  it("logs a take whose download failed, and the others keep their letters", async () => {
    polls = ["gateway", { data: [take("a", 0.01), take("b", 0.02, "gone.wav"), take("c", undefined)] }];
    const r = await sfx(3); expect(r.code, r.text).toBe(0);
    expect(costs()).toEqual([["A.ogg", 0.01], ["B.ogg", 0.02], ["C.ogg", null]]); expect(v01()).toEqual(["A.ogg", "C.ogg", "meta.json"]);
    expect(r.text).toMatch(/take B: paid \(\$0\.02, logged\).*--from-file: http.*gone\.wav/);
    expect((await readWeekBudget(game, new Date(Date.now() + 1000))).weekSpent).toBe(0.03); // null adds nothing
  }, 60_000);
  it("logs them also when no download worked", async () => {
    polls = [{ data: [take("a", 0.01, "gone.wav")] }]; const r = await sfx(1);
    expect(r.code).toBe(1); expect(costs()).toEqual([["A.ogg", 0.01]]);
  }, 60_000);
  it("keeps the finished takes when another one errors, and waits for those still in the making", async () => {
    const errors = [{ message: "content moderation" }];
    polls = [{ data: [take("a", 0.01), { status: "processing" }], errors }, { data: [take("a", 0.01), take("c", 0.01)], errors }];
    const r = await sfx(3); expect(r.code, r.text).toBe(0); expect(v01()).toEqual(["A.ogg", "B.ogg", "meta.json"]); expect(r.text).toContain("2 of 3 takes came back");
    expect(r.text.match(/content moderation/g)).toHaveLength(1);
  }, 60_000);
  it("a poll that is turned away, or an error that goes away, is no failed take", async () => {
    polls = ["busy", { data: [take("a", 0.01)] }]; let r = await sfx(1); expect(r.code, r.text).toBe(0); expect(submits).toBe(1);
    fs.rmSync(path.join(game, "asset-studio"), { recursive: true }); fs.mkdirSync(path.join(game, "asset-studio/audio"), { recursive: true });
    polls = [{ data: [], errors: [{ message: "try later" }] }, { data: [take("a", 0.01)] }, { data: [take("a", 0.01), take("b", 0.02)] }];
    r = await sfx(2); expect(r.code, r.text).toBe(0); expect(costs()).toEqual([["A.ogg", 0.01], ["B.ogg", 0.02]]);
  }, 60_000);
  it("one error for the whole task ends the wait; a dropped submit is not sent again", async () => {
    submit = "drop"; polls = [{ errors: [{ message: "no credits" }] }];
    const r = await sfx(4); expect(r.code).toBe(1); expect(r.text).toContain("no credits"); expect(submits).toBe(1);
    expect(fs.existsSync(path.join(game, "asset-studio/costs.jsonl"))).toBe(false);
  }, 60_000);
});
