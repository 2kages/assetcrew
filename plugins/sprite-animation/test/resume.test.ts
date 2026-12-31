import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// animate.mjs against a local stand-in for Runware: nothing here reaches the network or costs anything.
const ANIMATE = path.resolve(import.meta.dirname, "../scripts/animate.mjs");
const KEY = "test-key-not-real";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-resume-"));
const noImaging = spawnSync("python3", ["-c", "import numpy, PIL"]).status !== 0;

type Answer = "drop" | "gateway" | "busy" | { data?: object[]; errors?: object[] };
let sent: any[] = [], polls: Answer[] = [], submit: Answer = { data: [] }, clipFails = 0, base = "", atSubmit: any, out = "", n = 0;
const server = http.createServer((req, res) => {
  if (req.method === "GET") { if (clipFails-- > 0) { res.writeHead(503).end(); return; } res.end("mp4 bytes"); return; }
  let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
    const [task] = JSON.parse(body); sent.push(task);
    let a: Answer = { data: [{ imageUUID: "img" }] };
    if (task.taskType === "videoInference") { a = submit; atSubmit = JSON.parse(fs.readFileSync(path.join(out, "job.json"), "utf8")); }
    if (task.taskType === "getResponse") a = polls.shift() ?? { data: [{ taskUUID: task.taskUUID, status: "success", videoURL: `${base}/clip.mp4`, cost: 0.13 }] };
    if (a === "drop") { req.socket.destroy(); return; }
    if (a === "gateway") { res.writeHead(502).end("<html>bad gateway</html>"); return; }
    if (a === "busy") { res.writeHead(429).end("{}"); return; }
    res.writeHead(a.errors ? 400 : 200, { "content-type": "application/json" }).end(JSON.stringify(a));
  });
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { sent = []; polls = []; submit = { data: [] }; clipFails = 0; atSubmit = undefined; out = path.join(tmp, `work${n++}`); });

/** The script with its API address pointed at the stand-in, every other address refused, and no waiting. */
const run = (...args: string[]) => {
  const preload = `const f = fetch, t = setTimeout; globalThis.setTimeout = (fn, ms, ...a) => t(fn, Math.min(ms, 5), ...a);
globalThis.fetch = (u, o) => { u = String(u).replace("https://api.runware.ai", ${JSON.stringify(base)}); if (!u.startsWith(${JSON.stringify(base)})) throw new Error("not the stand-in: " + u); return f(u, o); };`;
  const { ASSETCREW_COST_LOG: _, ...env } = process.env;
  const p = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, ANIMATE, ...args], { cwd: tmp, env: { ...env, RUNWARE_API_KEY: KEY, ASSETCREW_DATA: path.join(tmp, "data"), PYTHONDONTWRITEBYTECODE: "1" } });
  let text = ""; p.stdout.on("data", (d) => (text += d)); p.stderr.on("data", (d) => (text += d));
  return new Promise<{ code: number | null; text: string }>((r) => p.on("close", (code) => r({ code, text })));
};
const json = (f: string) => JSON.parse(fs.readFileSync(path.join(out, f), "utf8"));
const costs = (f = path.join(out, "costs.jsonl")) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const submits = () => sent.filter((t) => t.taskType === "videoInference").length;
const ID = "0b9d3a52-4c1e-4f7a-9a55-1f2e3d4c5b6a";
const JOB = { status: "submitted", taskUUID: ID, at: "2026-12-01T10:00:00.000Z", model: "m (Runware)", air: "xai:m", prompt: "a knight", size: [480, 480], duration: 8, key: "magenta", lastFrame: false, estimate: 0.17, costLog: "costs.jsonl" };
const interrupted = (more: object = {}) => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, "job.json"), JSON.stringify({ ...JOB, ...more })); };

describe("animate.mjs --resume", () => {
  it("refuses a job file that would write or run something this script does not", async () => {
    const cut = { slots: ["idle"], fps: "12", entityDir: "../g/asset-studio/entities/fennick" };
    for (const [more, why] of [[{ costLog: "../../.profile" }, "cost log"], [{ taskUUID: "x" }, "UUID"], [{ at: "soon" }, "date"], [{ key: "--out" }, "key"],
      [{ cut: { ...cut, entityDir: "../../elsewhere" } }, "entities/<id>"], [{ cut: { ...cut, slots: ["--force"] } }, "cut settings"], [{ cut: { ...cut, fps: "--x" } }, "cut settings"]] as const) {
      interrupted(more); const r = await run("--resume", out); expect(r.code, why).toBe(1); expect(r.text).toContain(why);
    }
    expect(sent).toEqual([]); expect(fs.existsSync(path.join(tmp, "../.profile"))).toBe(false);
    interrupted({ costLog: "../../.profile" }); const log = path.join(tmp, "mine.jsonl"); // the person may name the log
    expect((await run("--resume", out, "--costs", log)).code).toBe(0); expect(costs(log)).toHaveLength(1);
  });
  it("fetches the clip, logs its cost once and never sends the job again", async () => {
    interrupted(); polls = ["drop", "gateway", "busy", { data: [{ taskUUID: ID, status: "processing" }] }];
    const r = await run("--resume", out); expect(r.code, r.text).toBe(0);
    expect(new Set(sent.map((t) => t.taskType))).toEqual(new Set(["getResponse"])); expect(sent[0].taskUUID).toBe(ID);
    expect(fs.readFileSync(path.join(out, "clip.mp4"), "utf8")).toBe("mp4 bytes");
    expect(json("clip.json")).toMatchObject({ model: "m (Runware)", cost: 0.13, prompt: "a knight", key: "magenta", taskUUID: ID }); expect(json("clip.json")).not.toHaveProperty("status");
    expect(costs()).toEqual([expect.objectContaining({ at: JOB.at, model: "xai:m", cost: 0.13 })]);
    const calls = sent.length, again = await run("--resume", path.join(out, "job.json"));
    expect(again.code).toBe(0); expect(again.text).toContain("already done"); expect(sent).toHaveLength(calls); expect(costs()).toHaveLength(1);
  });
  it("logs the cost before the download, and only once when that is resumed", async () => {
    const log = path.join(tmp, "game-costs.jsonl"); interrupted({ costLog: "../game-costs.jsonl" }); clipFails = 99;
    const r = await run("--resume", out); expect(r.code).toBe(1); expect(r.text).toMatch(/ready and paid \(\$0\.13, logged\).*--resume/);
    expect(costs(log)).toHaveLength(1); expect(fs.existsSync(path.join(out, "clip.mp4"))).toBe(false);
    clipFails = 1; expect((await run("--resume", out)).code).toBe(0); expect(costs(log)).toHaveLength(1); expect(submits()).toBe(0);
  });
  it("a price the provider does not give is null, not 0", async () => {
    interrupted(); polls = [{ data: [{ taskUUID: ID, status: "success", videoURL: `${base}/clip.mp4` }] }];
    expect((await run("--resume", out)).code).toBe(0); expect(costs()[0].cost).toBeNull();
  });
  it("stops without sending when the provider does not know the job, when the job failed, or without a job file", async () => {
    interrupted(); polls = [{ errors: [{ code: "unknownTask", message: "no such task" }] }];
    let r = await run("--resume", out); expect(r.code).toBe(1); expect(r.text).toContain("no such task"); expect(json("job.json").status).toBe("submitted");
    polls = [{ data: [{ taskUUID: ID, status: "error" }] }];
    r = await run("--resume", out); expect(r.code).toBe(1); expect(json("job.json").status).toBe("failed"); expect(costs()).toEqual([]);
    expect((await run("--resume", out)).text).toContain("start a new run"); expect((await run("--resume", path.join(tmp, "none"))).text).toContain("no job to resume");
    expect(submits()).toBe(0);
  });
});

describe.skipIf(noImaging)("animate.mjs, a new clip", () => {
  const image = path.join(tmp, "hero.png");
  beforeAll(() => { spawnSync("python3", ["-c", `import sys; from PIL import Image; im = Image.new("RGBA", (60, 100)); im.paste((150, 150, 150, 255), (10, 10, 50, 90)); im.save(sys.argv[1])`, image]); });
  const make = () => run("--image", image, "--subject", "A knight", "--out", out);
  it("writes the job down before it is sent, without the key", async () => {
    polls = ["drop"]; const r = await make(); expect(r.code, r.text).toBe(0);
    expect(atSubmit).toMatchObject({ status: "submitted", taskUUID: sent.find((t) => t.taskType === "videoInference").taskUUID, costLog: "costs.jsonl" });
    expect(json("job.json")).toMatchObject({ status: "done", cost: 0.13 }); expect(costs()).toHaveLength(1);
    for (const f of ["job.json", "clip.json", "costs.jsonl"]) expect(fs.readFileSync(path.join(out, f), "utf8")).not.toContain(KEY);
  }, 60_000);
  it("waits for the job when the connection drops while sending, and does not send twice", async () => {
    submit = "drop"; const r = await make(); expect(r.code, r.text).toBe(0); expect(submits()).toBe(1); expect(costs()).toHaveLength(1);
  }, 60_000);
  it("a refused job is no job to resume; one that is still out stops a new run into the folder", async () => {
    submit = { errors: [{ code: "bad", message: "no credits" }] };
    const r = await make(); expect(r.code).toBe(1); expect(r.text).toContain("no credits"); expect(json("job.json").status).toBe("failed");
    submit = { data: [] }; polls = [{ errors: [{ code: "x", message: "expired key" }] }]; expect((await make()).code).toBe(1);
    const calls = sent.length, refused = await make(); expect(refused.code).toBe(1); expect(refused.text).toContain("--resume"); expect(sent).toHaveLength(calls);
  }, 60_000);
});
