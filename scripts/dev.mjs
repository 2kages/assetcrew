// Runs the API server (tsx watch) and the web dev server (vite) together; Ctrl-C stops both.
import { pnpm, stopTree } from "./pnpm.mjs";

const port = process.env.PORT || "8790";
const procs = [
  ["server", ["-C", "apps/server", "dev"]],
  ["web", ["-C", "apps/web", "dev"]],
].map(([name, args]) => {
  const p = pnpm(args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PORT: port, API_PORT: port } });
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, `[${name}] `)));
  p.on("exit", (code) => { console.log(`[${name}] exited (${code})`); stop(); });
  return p;
});
let stopping = false;
function stop() { if (stopping) return; stopping = true; for (const p of procs) stopTree(p); }
process.on("SIGINT", stop); process.on("SIGTERM", stop);
console.log(`AssetCrew: http://127.0.0.1:${port}  (hot reload through the vite dev server)`);
