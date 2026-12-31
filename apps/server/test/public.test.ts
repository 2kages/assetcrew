import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STUDIO_ROOT } from "../src/util.ts";

/**
 * Open-source gate (CLAUDE.md §1): no tracked file may carry one machine's or one person's details.
 * Fix the file, never loosen these patterns.
 */
const LEAKS: [string, RegExp][] = [
  ["home folder path", /\/(?:Users|home)\/(?!<|\$|\{|name\b|you\b|me\b)[A-Za-z0-9._-]+\//],
  ["~/Work path", /~\/Work\b/],
  ["Tailscale / CGNAT IP", /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/],
  ["Tailscale host", /\b[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\b/i],
  ["email address", /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org)\b|anthropic\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["API key", /\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16})\b/],
];
const TEXT = /\.(?:ts|tsx|js|mjs|cjs|json|ya?ml|md|txt|sh|py|css|html|toml)$|(?:^|\/)(?:[^./]+)$/;

function trackedFiles(): string[] {
  try {
    return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: STUDIO_ROOT, encoding: "utf8" })
      .split("\0").filter(Boolean);
  } catch { return []; } // not a git checkout (release tarball): nothing to gate
}

describe("open-source gate", () => {
  const files = trackedFiles().filter((f) => TEXT.test(f) && !f.endsWith("pnpm-lock.yaml") && f !== "apps/server/test/public.test.ts");
  it.skipIf(!files.length)("no machine paths, personal details or secrets in tracked files", () => {
    const hits: string[] = [];
    for (const f of files) {
      let text: string; try { text = fs.readFileSync(path.join(STUDIO_ROOT, f), "utf8"); } catch { continue; }
      if (text.includes("\0")) continue;
      text.split("\n").forEach((line, i) => {
        for (const [what, re] of LEAKS) if (re.test(line)) hits.push(`${f}:${i + 1} ${what}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("examples hold only projects whose root ships with the repo", () => {
    const dir = path.join(STUDIO_ROOT, "examples");
    expect(fs.existsSync(dir), "examples/ ships the demo").toBe(true);
    for (const id of fs.readdirSync(dir)) {
      const yaml = path.join(dir, id, "project.yaml"); if (!fs.existsSync(yaml)) continue;
      const root = /^root:\s*(.+)$/m.exec(fs.readFileSync(yaml, "utf8"))?.[1].trim().replace(/^["']|["']$/g, "");
      expect(root, `${id}: root`).toBeDefined();
      expect(path.isAbsolute(root!) || root!.startsWith("~"), `${id}: root must be relative (${root})`).toBe(false);
      expect(fs.existsSync(path.resolve(dir, id, root!)), `${id}: root exists`).toBe(true);
    }
  });

  it("core ships only the native adapter: game-specific adapters come from plugins (CLAUDE.md §2)", () => {
    const dir = path.join(STUDIO_ROOT, "apps/server/src/adapters");
    expect(fs.readdirSync(dir).sort()).toEqual(["native.ts", "types.ts"]);
  });
});
