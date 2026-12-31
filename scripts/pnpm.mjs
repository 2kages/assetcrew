// Starts pnpm on every OS. On Windows pnpm is a .cmd file, which Node only runs through a shell.
import { spawn } from "node:child_process";

const WIN = process.platform === "win32";

/** `args` are fixed words from our own scripts, never user input. */
export function pnpm(args, opts = {}) {
  return WIN ? spawn(["pnpm", ...args].join(" "), { ...opts, shell: true }) : spawn("pnpm", args, opts);
}

/** Stop a process started by `pnpm()`. Windows does not pass signals to children, so the whole tree is ended. */
export function stopTree(p) {
  if (p.exitCode !== null || !p.pid) return;
  if (WIN) spawn("taskkill", ["/pid", String(p.pid), "/t", "/f"], { stdio: "ignore" });
  else p.kill("SIGTERM");
}
