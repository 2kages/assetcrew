// Runtime helpers re-exported by the plugin SDK. They live in the server package because that is where the
// dependencies (sharp, yaml) are installed; plugins import them from "@assetcrew/plugin-sdk".
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

export { default as sharp } from "sharp";

const execFileP = promisify(execFile);

/** Run a program (no shell). Rejects with the program's stderr in the message when it fails or times out. */
export async function run(cmd: string, args: string[], opts: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<{ stdout: string; stderr: string }> {
  try {
    const r = await execFileP(cmd, args, { timeout: opts.timeout ?? 120_000, cwd: opts.cwd, env: opts.env, maxBuffer: 32 * 1024 * 1024 });
    return { stdout: String(r.stdout), stderr: String(r.stderr) };
  } catch (e: any) {
    const why = String(e?.stderr || e?.message || e).trim().split("\n").slice(-3).join(" ");
    throw new Error(`${path.basename(cmd)} failed: ${why}`);
  }
}

/** Absolute path of an executable on PATH, or undefined. */
export function which(cmd: string): string | undefined {
  if (cmd.includes("/")) return isExec(cmd) ? cmd : undefined;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, cmd);
    if (isExec(f)) return f;
  }
  return undefined;
}
function isExec(f: string) {
  try { const st = fs.statSync(f); if (!st.isFile()) return false; fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; }
}
