// link.mjs cli   → puts `assetcrew` on PATH: a symlink in ~/.local/bin (or $BIN_DIR); on Windows an assetcrew.cmd there
// link.mjs skill → links skills/assetcrew and the skills of every enabled plugin into ~/.claude/skills and ~/.agents/skills
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CLI = path.join(ROOT, "packages/cli/bin/assetcrew");
const WIN = process.platform === "win32";
const HOME = os.homedir();
const stat = (f) => fs.lstatSync(f, { throwIfNoEntry: false });

function linkCli() {
  const bin = process.env.BIN_DIR || path.join(HOME, ".local/bin");
  fs.mkdirSync(bin, { recursive: true });
  const to = path.join(bin, WIN ? "assetcrew.cmd" : "assetcrew");
  if (stat(to)) fs.rmSync(to);
  if (WIN) fs.writeFileSync(to, `@node "${CLI}" %*\r\n`);
  else fs.symlinkSync(CLI, to);
  console.log(`assetcrew → ${to}`);
  if (!(process.env.PATH ?? "").split(path.delimiter).includes(bin)) console.log(`note: ${bin} is not on your PATH`);
}

function linkSkills() {
  // the studio's own skill, plus the skills of every enabled plugin (assetcrew plugin skills: "<name>\t<dir>")
  const skills = [["assetcrew", path.join(ROOT, "skills/assetcrew")]];
  const r = spawnSync(process.execPath, [CLI, "plugin", "skills"], { encoding: "utf8" });
  if (r.status !== 0) console.error(`plugin skills could not be listed, only the studio's own is linked: ${(r.stderr || r.error?.message || "").trim()}`);
  for (const line of (r.stdout ?? "").split(/\r?\n/)) { const [name, dir] = line.split("\t"); if (name && dir) skills.push([name, dir]); }
  const agents = [".claude", ".agents"]; const skipped = [];
  for (const agent of agents) {
    if (!fs.existsSync(path.join(HOME, agent))) { skipped.push(agent); console.log(`skip ~/${agent}: this folder does not exist`); continue; }
    const dir = path.join(HOME, agent, "skills");
    fs.mkdirSync(dir, { recursive: true });
    // the skill's folder name before the rename: a link of ours (into this repo, or to a folder that is gone) would show the skill twice
    const before = path.join(dir, "asset-studio");
    if (stat(before)?.isSymbolicLink() && (!fs.existsSync(before) || fs.realpathSync(before).startsWith(fs.realpathSync(ROOT) + path.sep))) { fs.unlinkSync(before); console.log(`removed ${before}: the skill is now called assetcrew`); }
    for (const [name, src] of skills) {
      const to = path.join(dir, name); const old = stat(to);
      if (old && !old.isSymbolicLink()) { console.log(`skip ${to}: a real folder is there (remove it to link)`); continue; }
      if (old) fs.unlinkSync(to);
      fs.symlinkSync(src, to, "junction"); // "junction" only matters on Windows, where it needs no admin rights
      console.log(`skill → ${to}`);
    }
  }
  if (skipped.length < agents.length) return;
  console.error("nothing was linked: no agent folder in your home. Create the one your agent reads (~/.claude for Claude Code, ~/.agents for Codex and others) and run this again.");
  process.exitCode = 1;
}

const what = process.argv[2];
if (what === "cli") linkCli();
else if (what === "skill") linkSkills();
else { console.error("usage: link.mjs cli|skill"); process.exit(1); }
