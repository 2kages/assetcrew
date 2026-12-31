// `pnpm start`: builds the web app, then runs the server in production mode in this process.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pnpm, stopTree } from "./pnpm.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const build = pnpm(["-C", "apps/web", "build"], { cwd: ROOT, stdio: "inherit" });
const cancel = () => { stopTree(build); process.exit(1); };
process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
const code = await new Promise((done) => {
  build.on("error", (e) => { console.error(`cannot run pnpm: ${e.message}`); done(1); });
  build.on("exit", (c) => done(c ?? 1));
});
if (code) process.exit(code);
process.off("SIGINT", cancel); process.off("SIGTERM", cancel); // the server handles them from here

process.env.NODE_ENV = "production";
const server = path.join(ROOT, "apps/server");
process.chdir(server);
await import(pathToFileURL(createRequire(path.join(server, "package.json")).resolve("tsx")).href);
await import(pathToFileURL(path.join(server, "src/index.ts")).href);
