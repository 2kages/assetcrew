import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// Skill installers (`npx skills add`, the Claude Code marketplace) copy one skill or one plugin folder, not this repo.
const ROOT = path.resolve(import.meta.dirname, "../../..");
const YAML = createRequire(path.join(ROOT, "apps/server/package.json"))("yaml");
const SKILLS = ["skills/assetcrew", "plugins/concept-art/skills/concept-art", "plugins/concept-match/skills/concept-match", "plugins/game-audio/skills/game-audio",
  "plugins/sprite-animation/skills/sprite-animation", "plugins/spritesheet/skills/sprite-sheet"];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-skills-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("skills work when installed without the repo", () => {
  it.each(SKILLS)("%s: valid front matter, and every script it names is in its own folder", (rel) => {
    const text = fs.readFileSync(path.join(ROOT, rel, "SKILL.md"), "utf8");
    const fm = YAML.parse(/^---\n([\s\S]*?)\n---/.exec(text)![1]);
    expect(fm.name).toBe(path.basename(rel));
    expect(fm.description.length).toBeGreaterThan(50);
    const copy = path.join(tmp, path.basename(rel));
    fs.cpSync(path.join(ROOT, rel), copy, { recursive: true, dereference: true });
    for (const [file] of text.matchAll(/(?<![\w./-])(?:scripts|lib)\/[\w-]+\.(?:py|mjs|ts)\b/g)) expect(fs.existsSync(path.join(copy, file)), file).toBe(true);
    expect(text).not.toMatch(/<repo>\/plugins\//);
  });

  it("no command in the docs hides in a variable: zsh does not split `$CMD arg` into words", () => {
    const files = execFileSync("git", ["ls-files", "*.md"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f && fs.existsSync(path.join(ROOT, f)));
    const bad = files.flatMap((f) => fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").flatMap((l, i) =>
      /^\s*\$\{?\w+\}?\s+\S|`\$\{?[A-Z_]+\}? [\w-]|^\s*\w+=(["'])(python3?|node|npx|pnpm|bash|sh) .*\1/.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : []));
    expect(bad).toEqual([]);
  });

  it("a copied script starts on its own", () => {
    const run = (skill: string, script: string, arg: string) => execFileSync(process.execPath, [path.join(tmp, skill, "scripts", script), arg], { encoding: "utf8" });
    expect(run("sprite-animation", "animate.mjs", "--list")).toMatch(/grok-lite/);
    expect(run("sprite-sheet", "export-approved.mjs", "--help")).toMatch(/--engine/);
  });

  it("the marketplace lists every skill once, from folders in this repo", () => {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin/marketplace.json"), "utf8"));
    const listed = m.plugins.flatMap((p: any) => {
      const dir = path.join(ROOT, p.source);
      if (fs.existsSync(path.join(dir, "SKILL.md"))) return [path.relative(ROOT, dir)];
      expect(JSON.parse(fs.readFileSync(path.join(dir, ".claude-plugin/plugin.json"), "utf8")).name).toBe(p.name);
      return fs.readdirSync(path.join(dir, "skills")).map((s) => path.relative(ROOT, path.join(dir, "skills", s)));
    });
    expect(listed.map((d: string) => d.split(path.sep).join("/")).sort()).toEqual([...SKILLS].sort());
  });
});
