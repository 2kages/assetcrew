#!/usr/bin/env node
// Character image -> flat-key video clip from an image-to-video model on Runware (https://runware.ai), then optionally
// straight into transparent frames with video2frames.py. Node 22+ (built-in fetch), python3 + numpy + pillow, ffmpeg.
//
//   node animate.mjs --image hero.png --subject "a fox archer" --idle "he breathes calmly, his tail sways" \
//        --action "he draws and shoots an arrow to the right" --model h3-lite --duration 8 --out work/fennick-attack
//   node animate.mjs ... --cut "idle=0-3:loop" --cut "attack=3-7.5" --entity-dir game/asset-studio/entities/fennick
//   node animate.mjs --resume work/fennick-attack   # fetch a clip that was already sent and paid; never sends it again
//   node animate.mjs --list            # models, sizes, measured prices
//   node animate.mjs ... --dry-run     # print the request and the price estimate, spend nothing
//
// Key: RUNWARE_API_KEY in the environment, else the value saved in the studio (Settings > Plugins), read from
// <studio data>/plugin-settings.json (ASSETCREW_DATA, default <studio>/.data). Never printed or written to any file.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { costLogPath, isLogged, logCost } from "./cost-log.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = "https://api.runware.ai/v1";

/** A setting saved in the studio (Settings > Plugins): `<data>/plugin-settings.json` {plugin: {setting: value}}; the env var wins. */
function setting(id) {
  if (process.env[id]) return process.env[id];
  try {
    const plugin = JSON.parse(fs.readFileSync(path.join(HERE, "..", "assetcrew-plugin.json"), "utf8")).id;
    const data = process.env.ASSETCREW_DATA || path.join(HERE, "..", "..", "..", ".data");
    const v = JSON.parse(fs.readFileSync(path.join(data, "plugin-settings.json"), "utf8"))?.[plugin]?.[id];
    return typeof v === "string" && v ? v : undefined;
  } catch { return undefined; }
}

// Image-to-video models that take a first frame. Sizes are the ones each model accepts; `usd` is the measured
// price per second at the default resolution, December 2026 (README "Models and prices"). Wan 3.0 and H3 Lite were
// on a Runware discount then (70% / 50% off); the real cost is read back from every response.
const MODELS = {
  "h3-lite": {
    air: "minimax:h3@lite", seconds: [4, 15], last: true, usd: 0.0125, res: "480p", // measured $0.075 / 6 s
    sizes: { "9:16": { "480p": [480, 864], "768p": [768, 1344] }, "3:4": { "480p": [480, 640], "768p": [768, 1024] },
      "1:1": { "480p": [480, 480], "768p": [768, 768] }, "4:3": { "480p": [640, 480], "768p": [1024, 768] },
      "16:9": { "480p": [864, 480], "768p": [1344, 768] } },
  },
  "omni-flash": {
    air: "google:gemini@omni-flash-1.2", seconds: [3, 15], last: false, usd: 0.0253, res: "360p", // measured $0.152 / 6 s
    sizes: { "9:16": { "360p": [360, 640], "720p": [720, 1280] }, "16:9": { "360p": [640, 360], "720p": [1280, 720] } },
  },
  "wan3": {
    air: "alibaba:wan@3.0", seconds: [2, 30], last: true, usd: 0.0506, res: "480p", dims: "size", // measured $0.253 / 5 s, $0.404 / 8 s
    sizes: { "9:16": { "480p": [480, 832], "720p": [720, 1280] }, "3:4": { "480p": [544, 720], "720p": [832, 1104] },
      "1:1": { "480p": [624, 624], "720p": [960, 960] }, "4:3": { "480p": [720, 544], "720p": [1104, 832] },
      "16:9": { "480p": [832, 480], "720p": [1280, 720] } },
  },
  "seedance-flash": {
    air: "bytedance:seedance@2.5-flash", seconds: [4, 30], last: true, usd: 0.0678, res: "480p", // measured $0.339 / 5 s
    sizes: { "9:16": { "480p": [480, 854], "720p": [720, 1280] }, "3:4": { "480p": [560, 752], "720p": [834, 1112] },
      "1:1": { "480p": [640, 640], "720p": [960, 960] }, "4:3": { "480p": [752, 560], "720p": [1112, 834] },
      "16:9": { "480p": [854, 480], "720p": [1280, 720] } },
  },
  "grok-lite": {
    air: "xai:grok-imagine@video-1.5-lite", seconds: [1, 15], last: false, usd: 0.0217, res: "480p", // measured $0.13 / 6 s
    sizes: { "9:16": { "480p": [480, 848], "720p": [720, 1280] }, "3:4": { "480p": [480, 640], "720p": [720, 960] },
      "1:1": { "480p": [480, 480], "720p": [720, 720] }, "4:3": { "480p": [640, 480], "720p": [960, 720] },
      "16:9": { "480p": [848, 480], "720p": [1280, 720] } },
  },
};

const HELP = `animate.mjs: character image -> flat-key clip (Runware image-to-video) -> optional transparent frames

  --image <png|webp>       character (transparent PNG best; else --remove-bg or a plain backdrop with --bg auto)
  --remove-bg              cut the character out with Runware background removal first ($0.0006)
  --bg auto                key a plain one-colour backdrop locally instead (free; shadows may stay)
  --prompt <text>          full prompt; or build one from the parts below
  --subject <text>         "a hollow tree-stump tower with glowing windows"
  --idle <text>            idle motion ("its bells sway gently")
  --action <text>          one action after the idle, then back to the start pose
  --idle-seconds <n>       idle part before the action (default 3)
  --model <name|air>       ${Object.keys(MODELS).join(", ")} or any Runware AIR with --size (default grok-lite)
  --res <p>                model resolution class (default: the model's cheapest)
  --aspect <a>             9:16, 3:4, 1:1, 4:3, 16:9 or auto from the image (default auto)
  --size WxH               exact size (for a raw AIR)
  --duration <s>           clip length (default 8)
  --last-frame             also send the first frame as the last frame (models that take it: ${Object.entries(MODELS).filter(([, m]) => m.last).map(([k]) => k).join(", ")}); default on for them
  --no-last-frame
  --key <k>                auto, magenta, green, blue or #rrggbb (auto: the first of magenta, green, blue the character does
                           not have; #rrggbb is cut by colour distance, with no spill removal and no halo check)
  --x <0..1>               character centre in the canvas (0.4 leaves room for an action to the right)
  --out <dir>              work folder: first.png, job.json, clip.mp4, clip.json
  --costs <file.jsonl>     append {at, model, out, cost} here (else ASSETCREW_COST_LOG, else costs.jsonl in the game's
                           asset-studio/ folder, else in <out>)
  --cut <slot spec>        then run video2frames.py cut with this --slot (repeatable), needs --entity-dir
  --entity-dir <dir>       …/entities/<id> for --cut
  --resume <dir|job.json>  fetch the clip of an interrupted run (its work folder or job file): polls and downloads, never
                           sends the job again; cost log and --cut come from the job file; --costs and --entity-dir replace them
  --dry-run                print the request and the estimated price, spend nothing
  --list                   print the model table`;

const { values: o } = parseArgs({
  options: {
    image: { type: "string" }, "remove-bg": { type: "boolean" }, bg: { type: "string", default: "none" },
    prompt: { type: "string" }, subject: { type: "string" }, idle: { type: "string" }, action: { type: "string" },
    "idle-seconds": { type: "string", default: "3" },
    model: { type: "string", default: "grok-lite" }, res: { type: "string" }, aspect: { type: "string", default: "auto" },
    size: { type: "string" }, duration: { type: "string", default: "8" },
    "last-frame": { type: "boolean" }, "no-last-frame": { type: "boolean" },
    key: { type: "string", default: "auto" }, x: { type: "string", default: "0.5" }, fill: { type: "string" },
    out: { type: "string" }, costs: { type: "string" }, cut: { type: "string", multiple: true },
    "entity-dir": { type: "string" }, fps: { type: "string", default: "12" },
    resume: { type: "string" }, "dry-run": { type: "boolean" }, list: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});

const die = (msg) => { console.error(`animate: ${msg}`); process.exit(1); };

if (o.help) { console.log(HELP); process.exit(0); }
if (o.list) {
  for (const [k, m] of Object.entries(MODELS))
    console.log(`${k.padEnd(15)} ${m.air.padEnd(34)} ${m.seconds.join("-")} s  first${m.last ? "+last" : ""} frame  ~$${m.usd}/s @${m.res}  aspects ${Object.keys(m.sizes).join(" ")}`);
  process.exit(0);
}
const COSTS = /^[\w.-]*costs[\w.-]*\.jsonl$/;
const CUT = /^[A-Za-z0-9][\w.-]*(=[\d.]+-[\d.]+)?(:loop)?$/;
if (o.resume === undefined) {
  if (!o.image) die("--image is required (see --help)");
  if (!o.out) die("--out <work dir> is required");
  if (!fs.existsSync(o.image)) die(`no such image: ${o.image}`);
  const py = spawnSync("python3", ["-c", "import numpy, PIL"], { encoding: "utf8" });
  if (py.status !== 0) die("python3 with numpy and pillow is needed: python3 -m pip install numpy pillow");
  if (o.cut?.length) {
    if (spawnSync("ffmpeg", ["-version"]).status !== 0) die("ffmpeg is needed for --cut (brew install ffmpeg / apt install ffmpeg)");
    if (!o["entity-dir"]) die("--cut needs --entity-dir <…/entities/<id>>");
    for (const c of o.cut) if (!CUT.test(c)) die(`bad --cut ${c}: NAME[=START-END][:loop], e.g. idle=0-3:loop`);
  }
}

const preset = MODELS[o.model];
const air = preset ? preset.air : o.model;
if (!preset && !/^[a-z0-9-]+:[\w.@-]+$/i.test(air)) die(`unknown model ${o.model}; use one of ${Object.keys(MODELS).join(", ")} or a Runware AIR`);
const seconds = Number(o.duration);
if (preset && (seconds < preset.seconds[0] || seconds > preset.seconds[1] || !Number.isInteger(seconds)))
  die(`${o.model} takes ${preset.seconds[0]}-${preset.seconds[1]} whole seconds`);
const useLast = o["no-last-frame"] ? false : (o["last-frame"] ?? preset?.last ?? false);

async function runware(tasks) {
  const key = setting("RUNWARE_API_KEY");
  if (!key) die("RUNWARE_API_KEY is not set (studio: Settings → Plugins → Sprite animation, saved in <studio data>/plugin-settings.json; shell: export it for this command only)");
  const unsure = (message) => Object.assign(new Error(message), { net: true }); // the request may have arrived
  let r;
  try {
    r = await fetch(API, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(tasks), signal: AbortSignal.timeout(120_000) });
  } catch (e) {
    const code = e.cause?.code;
    throw Object.assign(unsure(`could not reach Runware: ${code ?? e.message}`), { unsent: ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(code) });
  }
  const text = await r.text().catch((e) => { throw unsure(`the answer broke off: ${e.message}`); });
  if (r.status >= 500) throw unsure(`HTTP ${r.status}`);
  const refused = r.status === 429 ? { net: true, unsent: true } : {}; // too many requests: a poll tries again, a submit was not taken
  let j = {};
  try { j = JSON.parse(text); } catch { if (r.ok) throw unsure("the answer is not JSON"); }
  if (j.errors?.length) throw Object.assign(new Error(j.errors.map((e) => `${e.code}: ${e.message}`).join("; ")), refused);
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), refused);
  return j.data ?? [];
}

/** A result file, with a few tries: it is already paid. */
async function download(url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === 4) throw e;
      await pause();
    }
  }
}

function python(args) {
  const r = spawnSync("python3", [path.join(HERE, "video2frames.py"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (r.status !== 0) die(`video2frames.py ${args[0]} failed`);
  return r.stdout;
}

// dry-run with --remove-bg spends nothing, so the free local backdrop key stands in for the cut-out
const bgMode = () => (o["remove-bg"] && o["dry-run"] ? "auto" : o.bg);

function pickSize(src) {
  if (o.size) { const [w, h] = o.size.split("x").map(Number); if (!w || !h) die("--size WxH"); return [w, h]; }
  if (!preset) die("a raw AIR needs --size WxH");
  const res = o.res ?? preset.res;
  let aspect = o.aspect;
  if (aspect === "auto") {
    const { w, h } = JSON.parse(python(["prep", src, "--measure", "--bg", bgMode()]).trim().split("\n").pop());
    // the canvas holds the subject at ~62% height and leaves room for motion; pick the closest offered aspect
    const want = (w / h) * 0.62 / 0.8 + 0.15;
    aspect = Object.keys(preset.sizes).sort((a, b) => {
      const r = (s) => { const [x, y] = s.split(":").map(Number); return Math.abs(Math.log((x / y) / want)); };
      return r(a) - r(b);
    })[0];
  }
  const s = preset.sizes[aspect]?.[res];
  if (!s) die(`${o.model} has no ${aspect} at ${res}; offered: ${JSON.stringify(preset.sizes)}`);
  return s;
}

function buildPrompt(keyName) {
  if (o.prompt) return o.prompt;
  if (!o.subject) die("pass --prompt, or --subject with --idle and/or --action");
  const idle = o.idle ?? "it stands still and breathes calmly";
  const motion = o.action
    ? `For the first ${o["idle-seconds"]} seconds ${idle}. Then ${o.action}. Then it returns to exactly the starting pose and holds still for the last second, ending exactly as in the starting image.`
    : `For the whole clip ${idle}, in a smooth cycle that ends exactly as in the starting image.`;
  return `${o.subject} stands on a flat solid pure ${keyName} background. Locked-off static camera: no zoom, no pan, no cut. ` +
    `${motion} Keep the design, colors and proportions exactly as in the image in every frame. ` +
    `Everything stays solid and sharp: no motion blur, no trails. The background stays flat pure ${keyName} the whole time: ` +
    `no floor, no shadows, no particles, no effects, no text.`;
}

const readJob = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } };
/** The record of a paid request: written before it is sent, so a run that breaks off can be picked up. Never holds the key. */
function saveJob(file, job) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(job, null, 1) + "\n");
  fs.renameSync(`${file}.tmp`, file);
}
/** One line per paid job, also when a run stopped between writing the line and writing the job file. */
function logOnce(log, line) { if (!isLogged(log, line)) logCost(log, line); }

const RETRY_MS = 5000;
const LIMIT_MS = 20 * 60_000;
const pause = () => new Promise((r) => setTimeout(r, RETRY_MS));

/** Wait for a job that was sent, log its cost, download the clip, run the cut. The first run and --resume share this. */
async function finish(file, job) {
  const dir = path.dirname(file), clip = path.join(dir, "clip.mp4"), costLog = path.resolve(dir, job.costLog);
  const again = `get it with: --resume ${dir}${COSTS.test(path.basename(costLog)) ? "" : ` --costs ${costLog}`} (task ${job.taskUUID}); a new run would be paid again`;
  const t0 = Date.now();
  let res, warned = "";
  for (;;) {
    await pause();
    try {
      const data = await runware([{ taskType: "getResponse", taskUUID: job.taskUUID }]);
      res = data.find((d) => d.taskUUID === job.taskUUID);
      if (res?.status === "error" || res?.videoURL) break;
      process.stdout.write(".");
    } catch (e) {
      if (!e.net) throw new Error(`Runware does not return the clip: ${e.message}. If the job did arrive, ${again}`);
      if (warned !== e.message) console.error(`\npoll: ${warned = e.message}; trying again`);
    }
    if (Date.now() - t0 > LIMIT_MS) throw new Error(`no result after ${LIMIT_MS / 60_000} min; ${again}`);
  }
  if (res.status === "error") {
    if (res.cost) logOnce(costLog, { at: job.at, model: job.air, out: clip, cost: res.cost });
    saveJob(file, { ...job, status: "failed" });
    throw new Error(`generation failed: ${JSON.stringify(res)}`);
  }
  const cost = res.cost ?? null;
  logOnce(costLog, { at: job.at, model: job.air, out: clip, cost });
  let body;
  try { body = await download(res.videoURL); } catch (e) { throw new Error(`the clip is ready and paid ($${cost ?? "?"}, logged) but the download failed: ${e.message}; ${again}`); }
  fs.writeFileSync(clip, body);
  const { status: _s, estimate, costLog: _l, cut, ...rest } = job;
  const meta = { ...rest, cost, wallSeconds: Math.round((Date.now() - Date.parse(job.at)) / 1000) };
  fs.writeFileSync(path.join(dir, "clip.json"), JSON.stringify(meta, null, 1) + "\n");
  saveJob(file, { ...job, status: "done", cost });
  console.log(`\nclip ${clip}  $${cost ?? "?"} (estimate $${estimate ?? "?"})  ${meta.wallSeconds} s wall`);

  if (cut) {
    const args = ["cut", clip, "--fps", cut.fps, "--entity-dir", path.resolve(dir, cut.entityDir), "--meta", path.join(dir, "clip.json")];
    if (job.key.startsWith("#")) args.push("--key", job.key); // the clip border only tells the named keys apart
    for (const s of cut.slots) args.push("--slot", s);
    process.stdout.write(python(args));
  }
  return { cost, costLog };
}

/** job.json may come from a copied folder: it names files that are written and arguments of the cut, so they must be what this script writes. */
function trust(dir, job) {
  const bad = (what) => die(`job.json: ${what}`);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(job.taskUUID)) bad("the task id is not a UUID");
  if (typeof job.at !== "string" || Number.isNaN(Date.parse(job.at)) || typeof job.air !== "string") bad("the date or the model is missing");
  if (typeof job.key !== "string" || !/^(magenta|green|blue|#[0-9a-f]{6})$/i.test(job.key)) bad("unknown key colour");
  const costs = o.costs ?? setting("ASSETCREW_COST_LOG");
  if (costs) job.costLog = path.relative(path.resolve(dir), path.resolve(costs));
  else if (typeof job.costLog !== "string" || !COSTS.test(path.basename(job.costLog))) bad("the cost log is not a file like costs.jsonl; name it with --costs");
  if (!job.cut) return;
  if (o["entity-dir"]) job.cut.entityDir = path.relative(path.resolve(dir), path.resolve(o["entity-dir"]));
  const { entityDir, slots, fps } = job.cut;
  if (typeof entityDir !== "string" || (!o["entity-dir"] && path.basename(path.dirname(path.resolve(dir, entityDir))) !== "entities")) bad("the cut does not go to entities/<id>; name the folder with --entity-dir");
  if (!(Number(fps) > 0) || !Array.isArray(slots) || !slots.every((s) => typeof s === "string" && CUT.test(s))) bad("the cut settings are not valid");
}

async function resume(file) {
  const job = readJob(file);
  if (!job?.taskUUID) die(`no job to resume in ${file}`);
  const clip = path.join(path.dirname(file), "clip.mp4");
  if (job.status === "done" && fs.existsSync(clip)) { console.log(`already done: ${clip}  $${job.cost ?? "?"}${job.cut ? " (cut it again with video2frames.py cut)" : ""}`); return; }
  trust(path.dirname(file), job);
  if (job.status === "failed") die("that job failed, there is no clip to get: start a new run");
  await finish(file, job);
}

async function main() {
  fs.mkdirSync(o.out, { recursive: true });
  let src = o.image;
  let spent = 0;
  const costLog = costLogPath({ file: o.costs ?? setting("ASSETCREW_COST_LOG"), entityDir: o["entity-dir"], out: o.out });
  const jobFile = path.join(o.out, "job.json");
  if (!o["dry-run"] && readJob(jobFile)?.status === "submitted")
    die(`${o.out} holds a job that was sent and not fetched yet: --resume ${o.out}, or use another --out (a new run is paid again)`);

  if (o["remove-bg"]) {
    if (o["dry-run"]) console.log("dry-run: would remove the background ($0.0006); the plain-backdrop key stands in for it below");
    else {
      const data = "data:image/png;base64," + fs.readFileSync(src).toString("base64");
      const [r] = await runware([{ taskType: "imageBackgroundRemoval", taskUUID: randomUUID(), inputImage: data, outputType: "URL", outputFormat: "PNG", includeCost: true }]);
      const cut = path.join(o.out, "cutout.png");
      spent += r.cost ?? 0;
      logCost(costLog, { at: new Date().toISOString(), model: "runware imageBackgroundRemoval", out: cut, cost: r.cost ?? null });
      fs.writeFileSync(cut, await download(r.imageURL));
      console.log(`cut-out ${cut}  $${r.cost ?? "?"}`);
      src = cut;
    }
  }

  const [W, H] = pickSize(src);
  const first = path.join(o.out, "first.png");
  const prepArgs = ["prep", src, "--out", first, "--size", `${W}x${H}`, "--key", o.key, "--x", o.x, "--bg", bgMode()];
  if (o.fill) prepArgs.push("--fill", o.fill);
  const prep = JSON.parse(python(prepArgs).trim().split("\n").pop());
  const prompt = buildPrompt(prep.key); // the colour of the first frame: a key name or #rrggbb
  const est = preset && (o.res ?? preset.res) === preset.res ? +(preset.usd * seconds).toFixed(3) : null;
  console.log(`first frame ${first} (${W}x${H}, key ${prep.key}); model ${air}, ${seconds} s, ${useLast ? "first+last" : "first"} frame; estimate ${est != null ? "$" + est : `unknown (prices measured at ${preset?.res ?? "-"})`}`);

  const frameImages = [{ image: "<first>", frame: "first" }, ...(useLast ? [{ image: "<first>", frame: "last" }] : [])];
  // most models take the size from the first frame plus a resolution class; Wan wants width/height
  const dims = preset?.dims === "size" || !preset ? { width: W, height: H } : { resolution: o.res ?? preset.res };
  const task = { taskType: "videoInference", taskUUID: randomUUID(), model: air, positivePrompt: prompt, ...dims,
    duration: seconds, outputFormat: "MP4", deliveryMethod: "async", includeCost: true, inputs: { frameImages } };
  if (o["dry-run"]) { console.log(JSON.stringify(task, null, 1)); return; }

  const [up] = await runware([{ taskType: "imageUpload", taskUUID: randomUUID(), image: "data:image/png;base64," + fs.readFileSync(first).toString("base64") }]);
  for (const f of frameImages) f.image = up.imageUUID;
  const rel = (p) => path.relative(path.resolve(o.out), path.resolve(p)); // from the work folder: --resume runs from anywhere
  const job = { status: "submitted", taskUUID: task.taskUUID, at: new Date().toISOString(), model: `${air} (Runware, ${W}x${H}, ${seconds} s)`, air, prompt,
    size: [W, H], duration: seconds, key: prep.key, lastFrame: useLast, estimate: est, costLog: rel(costLog),
    ...(o.cut?.length ? { cut: { slots: o.cut, fps: o.fps, entityDir: rel(o["entity-dir"]) } } : {}) };
  saveJob(jobFile, job);
  try { await runware([task]); } catch (e) {
    if (!e.net || e.unsent) { saveJob(jobFile, { ...job, status: "failed" }); throw e; }
    console.error(`submit: ${e.message}; the job may have arrived, waiting for it`);
  }
  const done = await finish(jobFile, job);
  spent += done.cost ?? 0;
  console.log(`spent $${+spent.toFixed(4)} (logged in ${costLog})`);
}

if (o.resume !== undefined) {
  const isDir = fs.statSync(o.resume, { throwIfNoEntry: false })?.isDirectory();
  await resume(isDir ? path.join(o.resume, "job.json") : o.resume).catch((e) => die(e.message));
} else await main().catch((e) => die(e.message));
