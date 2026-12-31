import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPTS = path.resolve(import.meta.dirname, "../scripts");
const V2F = path.join(SCRIPTS, "video2frames.py");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-key-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", RUNWARE_API_KEY: "", ASSETCREW_DATA: path.join(tmp, "data") };
const py = (...a: string[]) => spawnSync("python3", a, { encoding: "utf8", env });
const noImaging = py("-c", "import numpy, PIL").status !== 0;
/** Run Python with video2frames as `v`; the code prints JSON. */
const probe = (code: string) => {
  const r = py("-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(SCRIPTS)})\nimport numpy as np, video2frames as v\n${code}`);
  expect(r.status, r.stderr).toBe(0); return JSON.parse(r.stdout);
};
/** A transparent character of coloured stripes, equal in height. */
const image = (name: string, ...colours: string[]) => {
  const f = path.join(tmp, `${name}.png`);
  const r = py("-c", `import sys; from PIL import Image
im = Image.new("RGBA", (60, 100))
for i, c in enumerate(sys.argv[2:]): im.paste(Image.new("RGBA", (40, 80 // len(sys.argv[2:])), c), (10, 10 + i * (80 // len(sys.argv[2:]))))
im.save(sys.argv[1])`, f, ...colours);
  expect(r.status, r.stderr).toBe(0); return f;
};

describe.skipIf(noImaging)("key colours", () => {
  it.each(["magenta", "green", "blue"])("%s: a mixed edge comes out neutral, and the halo check sees a rim", (key) => {
    const r = probe(`K = v.KEYS["${key}"]; f = np.zeros((40, 40, 3), np.uint8); f[:] = K
f[10:30, 10:30] = 150; f[10:30, 9] = [round(150 * .8 + c * .2) for c in K]
out = v.key_frame(f, "${key}", K, *v.RAMP["${key}"], 0)
rim = np.zeros((40, 40, 4), np.uint8); rim[10:30, 10:30] = (150, 150, 150, 255); rim[10:30, 10] = [*K, 255]
g = lambda a: v.gates([a], False, "${key}", 4)["edges"]
print(json.dumps({"edge": out[20, 9].tolist(), "inside": out[20, 20].tolist(), "bg": int(out[0, 0, 3]), "detect": v.detect_key(f)[0], "clean": g(out)["pass"], "rim": g(rim)["pass"]}))`);
    const [a, b, c, alpha] = r.edge;
    expect(Math.max(a, b, c) - Math.min(a, b, c)).toBeLessThanOrEqual(1); expect(alpha).toBeGreaterThan(150);
    expect(r).toMatchObject({ inside: [150, 150, 150, 255], bg: 0, detect: key, clean: true, rim: false });
  });
  it("#0000ff is blue, another colour stays custom", () => {
    expect(probe(`print(json.dumps([v.parse_key(k) for k in ["#0000ff", "0000FF", "blue", "auto", "#ff8000"]]))`)).toEqual([["blue", null], ["blue", null], ["blue", null], ["auto", null], ["custom", [255, 128, 0]]]);
  });
  it("auto takes the first of magenta, green, blue that the character does not have, and says so", () => {
    const pick = (f: string, ...a: string[]) => {
      const r = py(V2F, "prep", f, "--out", path.join(tmp, "first.png"), "--size", "128x128", ...a); expect(r.status, r.stderr).toBe(0);
      return { key: JSON.parse(r.stdout).key, said: r.stderr };
    };
    expect(pick(image("grey", "#969696")).key).toBe("magenta");
    expect(pick(image("pink", "#ff60c0")).key).toBe("green");
    const both = pick(image("both", "#ff60c0", "#30c030")); expect(both.key).toBe("blue"); expect(both.said).toMatch(/key blue; .*magenta 50\.0%, green 50\.0%, blue 0\.0%/);
    const all = pick(image("all", "#ff60c0", "#ff60c0", "#30c030", "#30c030", "#2040e0")); expect(all.key).toBe("blue"); expect(all.said).toContain("no key colour is free");
    expect(pick(image("sky", "#2040e0"), "--key", "#0000ff")).toMatchObject({ key: "blue", said: expect.stringContaining("try --key auto") });
    expect(pick(image("grey", "#969696"), "--key", "#FF8000").key).toBe("#ff8000");
  });
  it("animate.mjs names the colour of the first frame in the prompt", () => {
    const prompt = (key: string) => {
      const r = spawnSync(process.execPath, [path.join(SCRIPTS, "animate.mjs"), "--image", image("p", "#969696"), "--subject", "A knight", "--key", key, "--out", path.join(tmp, "dry"), "--dry-run"], { encoding: "utf8", env });
      expect(r.status, r.stderr).toBe(0); return JSON.parse(r.stdout.slice(r.stdout.indexOf("\n{"))).positivePrompt as string;
    };
    for (const [key, name] of [["auto", "magenta"], ["green", "green"], ["#0000ff", "blue"], ["#ff8000", "#ff8000"]]) {
      expect(prompt(key)).toContain(`on a flat solid pure ${name} background`); expect(prompt(key)).toContain(`stays flat pure ${name} the whole time`);
    }
  }, 60_000);
  it.skipIf(spawnSync("ffmpeg", ["-version"]).status !== 0)("scan and cut a blue clip, with and without --key", () => {
    const clip = path.join(tmp, "blue.mp4");
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=0x0000ff:s=128x128:r=12:d=1", "-vf", "drawbox=40:40:40:60:0x969696:fill", "-pix_fmt", "yuv444p", clip], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const priced = (name: string, clipMeta: object) => {
      const f = path.join(tmp, `${name}.json`), out = path.join(tmp, name); fs.writeFileSync(f, JSON.stringify(clipMeta));
      expect(py(V2F, "cut", clip, "--slot", "idle", "--format", "png", "--out", out, "--meta", f).status).toBe(0); return JSON.parse(fs.readFileSync(path.join(out, "meta.json"), "utf8"));
    };
    expect(priced("paid", { model: "m", cost: 0.13 }).cost).toBe(0.13);
    expect(priced("unpriced", { model: "m", cost: null })).not.toHaveProperty("cost"); // 0 would say it was free
    for (const [i, key] of ["auto", "blue"].entries()) {
      expect(py(V2F, "scan", clip, "--key", key).status).toBe(0);
      const out = path.join(tmp, `cut/anim/idle/v0${i + 1}`), c = py(V2F, "cut", clip, "--slot", "idle", "--key", key, "--format", "png", "--out", out, "--strict");
      expect(c.status, c.stdout + c.stderr).toBe(0); expect(c.stdout).toContain("key blue");
      expect(py(V2F, "check", out, "--key", "blue", "--strict").status).toBe(0);
    }
  }, 60_000);
});
