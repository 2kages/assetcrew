#!/usr/bin/env node
// The `assetcrew` command of the npm package (scripts/build-package.mjs puts it at packages/cli/bin/assetcrew).
//   assetcrew [start] [--port <n>] [--no-open]   the studio
//   assetcrew <anything else>                    the CLI
// State lives in a folder of the user, never in the package: npx deletes and replaces its cache.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { platformDataDir } from "./data-dir.mjs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const die = (m) => { console.error(`assetcrew: ${m}`); process.exit(1); };
if (Number(process.versions.node.split(".")[0]) < 22) die(`needs Node.js 22 or newer, this is ${process.version}`);

/**
 * The demo is copied once: agents may write new rounds into a game's folder, and its path must outlive the npx cache.
 * Never overwritten; delete <data>/examples to get the current one, or only the game's folder in it to drop the demo.
 */
function demoDir(data) {
  const to = path.join(data, "examples");
  if (fs.existsSync(to)) return to;
  const tmp = path.join(data, `.examples-${process.pid}`);
  try {
    fs.cpSync(path.join(ROOT, "examples"), tmp, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
    fs.renameSync(tmp, to);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (!fs.existsSync(to)) throw e; // else another assetcrew process made it first
  }
  return to;
}

const args = process.argv.slice(2);
// --port works for every command: the CLI talks to the studio on that port
const at = args.findIndex((a) => a === "--port" || a.startsWith("--port="));
if (at >= 0) {
  const [flag] = args.splice(at, 1);
  process.env.PORT = flag.includes("=") ? flag.slice(7) : args.splice(at, 1)[0] ?? "";
  if (!process.env.PORT) die("--port needs a number");
}
const port = Number(process.env.PORT || 8790);
if (!Number.isInteger(port) || port < 1 || port > 65535) die(`port must be a number from 1 to 65535, not "${process.env.PORT}"`);

const start = !args.length || args[0] === "start" || args[0] === "--no-open";
if (args.length === 1 && ["-v", "--version"].includes(args[0])) {
  console.log(JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version);
} else {
  if (start) {
    const unknown = args.filter((a, i) => a !== "--no-open" && !(i === 0 && a === "start"));
    if (unknown.length) die(`unknown option ${unknown[0]}. Usage: assetcrew [start] [--port <n>] [--no-open], or assetcrew --help`);
  }
  // set before any studio code loads: it reads these once
  const data = path.resolve(process.env.ASSETCREW_DATA || platformDataDir());
  process.env.ASSETCREW_DATA = data;
  try {
    fs.mkdirSync(data, { recursive: true });
    process.env.ASSETCREW_EXAMPLES ||= demoDir(data);
  } catch (e) { die(`cannot write the data folder ${data}: ${e.message}. Set ASSETCREW_DATA to another folder.`); }
  if (start) await studio(data);
  else {
    if (args.some((a) => a === "-h" || a === "--help")) console.log("assetcrew [start] [--port <n>] [--no-open]\n    Start the studio (what `assetcrew` alone does). --port also goes with any command below.\n");
    await import(pathToFileURL(path.join(ROOT, "packages/cli/src/index.js")).href);
  }
}

async function studio(data) {
  const url = `http://127.0.0.1:${port}`;
  const show = () => { if (process.stdout.isTTY && !process.env.CI && !args.includes("--no-open")) openBrowser(url); };
  if (await isStudio(url)) { console.log(`AssetCrew is already running on ${url}`); return show(); }
  // The working folder must not matter to the server (tsx reads a tsconfig.json there), so relative settings are resolved first.
  for (const k of ["ASSETCREW_EXAMPLES", "ASSETCREW_REGISTRY"]) if (process.env[k]) process.env[k] = path.resolve(process.env[k]);
  if (process.env.ASSETCREW_PLUGIN_DIRS) process.env.ASSETCREW_PLUGIN_DIRS = process.env.ASSETCREW_PLUGIN_DIRS.split(path.delimiter).filter(Boolean).map((d) => (/^~(\/|$)/.test(d) ? d : path.resolve(d))).join(path.delimiter);
  process.env.NODE_ENV = "production";
  process.chdir(data);
  await import(pathToFileURL(path.join(ROOT, "apps/server/src/index.js")).href);
  for (let i = 0; i < 100 && !(await isStudio(url)); i++) await new Promise((r) => setTimeout(r, 100));
  console.log(`Your data: ${data}\nStop with Ctrl-C.`);
  show();
}

/** An AssetCrew answers on this address (another program on the port does not count). */
async function isStudio(url) {
  // The abort timer alone does not keep Node running: with nothing else open it would quit in the middle of the question.
  const awake = setTimeout(() => {}, 3000);
  try {
    const r = await fetch(`${url}/api/plugin-host/dirs`, { signal: AbortSignal.timeout(2000) });
    return r.ok && typeof (await r.json()).bundled === "string";
  } catch { return false; } finally { clearTimeout(awake); }
}

function openBrowser(url) {
  const [cmd, a] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  const p = spawn(cmd, a, { stdio: "ignore", detached: true });
  p.on("error", () => {}); // no opener here: the address is printed
  p.unref();
}
