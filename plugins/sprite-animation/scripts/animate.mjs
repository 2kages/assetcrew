#!/usr/bin/env node
// Character image -> flat-key video clip from an image-to-video model on Runware (https://runware.ai), then optionally
// straight into transparent frames with video2frames.py. Node 22+ (built-in fetch), python3 + numpy + pillow, ffmpeg.
//
//   node animate.mjs --image hero.png --subject "a fox archer" --idle "he breathes calmly, his tail sways" \
//        --action "he draws and shoots an arrow to the right" --model h3-lite --duration 8 --out work/fennick-attack
//   node animate.mjs ... --cut "idle=0-3:loop" --cut "attack=3-7.5" --entity-dir game/asset-studio/entities/fennick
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
import { costLogPath, logCost } from "./cost-log.mjs";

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
  --key <k>                auto, magenta, green (auto: green when the character has magenta / purple)
  --x <0..1>               character centre in the canvas (0.4 leaves room for an action to the right)
  --out <dir>              work folder: first.png, clip.mp4, clip.json
  --costs <file.jsonl>     append {at, model, out, cost} here (else ASSETCREW_COST_LOG, else costs.jsonl in the game's
                           asset-studio/ folder, else in <out>)
  --cut <slot spec>        then run video2frames.py cut with this --slot (repeatable), needs --entity-dir
  --entity-dir <dir>       …/entities/<id> for --cut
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
    "dry-run": { type: "boolean" }, list: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});

const die = (msg) => { console.error(`animate: ${msg}`); process.exit(1); };

if (o.help) { console.log(HELP); process.exit(0); }
if (o.list) {
  for (const [k, m] of Object.entries(MODELS))
    console.log(`${k.padEnd(15)} ${m.air.padEnd(34)} ${m.seconds.join("-")} s  first${m.last ? "+last" : ""} frame  ~$${m.usd}/s @${m.res}  aspects ${Object.keys(m.sizes).join(" ")}`);
  process.exit(0);
}
if (!o.image) die("--image is required (see --help)");
if (!o.out) die("--out <work dir> is required");
if (!fs.existsSync(o.image)) die(`no such image: ${o.image}`);
const py = spawnSync("python3", ["-c", "import numpy, PIL"], { encoding: "utf8" });
if (py.status !== 0) die("python3 with numpy and pillow is needed: python3 -m pip install numpy pillow");
if (o.cut?.length) {
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) die("ffmpeg is needed for --cut (brew install ffmpeg / apt install ffmpeg)");
  if (!o["entity-dir"]) die("--cut needs --entity-dir <…/entities/<id>>");
  for (const c of o.cut) if (!/^[A-Za-z0-9][\w.-]*(=[\d.]+-[\d.]+)?(:loop)?$/.test(c)) die(`bad --cut ${c}: NAME[=START-END][:loop], e.g. idle=0-3:loop`);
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
  const r = await fetch(API, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(tasks) });
  const j = await r.json().catch(() => ({}));
  if (j.errors?.length) throw new Error(j.errors.map((e) => `${e.code}: ${e.message}`).join("; "));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return j.data ?? [];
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

const costLog = costLogPath({ file: o.costs ?? setting("ASSETCREW_COST_LOG"), entityDir: o["entity-dir"], out: o.out });

async function main() {
  fs.mkdirSync(o.out, { recursive: true });
  let src = o.image;
  let spent = 0;

  if (o["remove-bg"]) {
    if (o["dry-run"]) console.log("dry-run: would remove the background ($0.0006); the plain-backdrop key stands in for it below");
    else {
      const data = "data:image/png;base64," + fs.readFileSync(src).toString("base64");
      const [r] = await runware([{ taskType: "imageBackgroundRemoval", taskUUID: randomUUID(), inputImage: data, outputType: "URL", outputFormat: "PNG", includeCost: true }]);
      const cut = path.join(o.out, "cutout.png");
      fs.writeFileSync(cut, Buffer.from(await (await fetch(r.imageURL)).arrayBuffer()));
      spent += r.cost ?? 0;
      logCost(costLog, { at: new Date().toISOString(), model: "runware imageBackgroundRemoval", out: cut, cost: r.cost ?? 0 });
      console.log(`cut-out ${cut}  $${r.cost ?? "?"}`);
      src = cut;
    }
  }

  const [W, H] = pickSize(src);
  const first = path.join(o.out, "first.png");
  const prepArgs = ["prep", src, "--out", first, "--size", `${W}x${H}`, "--key", o.key, "--x", o.x, "--bg", bgMode()];
  if (o.fill) prepArgs.push("--fill", o.fill);
  const prep = JSON.parse(python(prepArgs).trim().split("\n").pop());
  const keyName = prep.key === "green" ? "green" : "magenta";
  const prompt = buildPrompt(keyName);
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
  const t0 = Date.now();
  await runware([task]);
  let res;
  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    const data = await runware([{ taskType: "getResponse", taskUUID: task.taskUUID }]);
    res = data.find((d) => d.taskUUID === task.taskUUID);
    if (res?.status === "success" || res?.videoURL) break;
    if (res?.status === "error") throw new Error(`generation failed: ${JSON.stringify(res)}`);
    if (Date.now() - t0 > 20 * 60_000) throw new Error(`no result after 20 min (taskUUID ${task.taskUUID})`);
    process.stdout.write(".");
  }
  const clip = path.join(o.out, "clip.mp4");
  fs.writeFileSync(clip, Buffer.from(await (await fetch(res.videoURL)).arrayBuffer()));
  const cost = res.cost ?? null;
  spent += cost ?? 0;
  const model = `${air} (Runware, ${W}x${H}, ${seconds} s)`;
  const meta = { model, air, cost, prompt, size: [W, H], duration: seconds, key: prep.key, lastFrame: useLast,
    taskUUID: task.taskUUID, wallSeconds: Math.round((Date.now() - t0) / 1000), at: new Date().toISOString() };
  fs.writeFileSync(path.join(o.out, "clip.json"), JSON.stringify(meta, null, 1) + "\n");
  logCost(costLog, { at: meta.at, model: air, out: clip, cost });
  console.log(`\nclip ${clip}  $${cost} (estimate $${est})  ${meta.wallSeconds} s wall`);

  if (o.cut?.length) {
    const args = ["cut", clip, "--fps", o.fps, "--entity-dir", o["entity-dir"], "--meta", path.join(o.out, "clip.json")];
    for (const s of o.cut) args.push("--slot", s);
    process.stdout.write(python(args));
  }
  console.log(`spent $${+spent.toFixed(4)} (logged in ${costLog})`);
}

main().catch((e) => die(e.message));
