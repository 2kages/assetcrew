import net from "node:net";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { createApp, VITE_DEV } from "./app.ts";
import { cachedBudget } from "./budget.ts";
import { startWatch } from "./watch.ts";

import { PluginHost } from "./plugins/host.ts";
import { loadProjects } from "./config.ts";

const port = Number(process.env.PORT || 8790);
// Plugins start first: a project's adapter may come from one.
const projects = loadProjects();
const plugins = new PluginHost({ console: true, games: () => [...projects.values()] });
await plugins.load();
// Plugin code runs in this process: an error it throws later (timer, event handler) is logged, not fatal.
// Errors from the studio's own code keep Node's default (crash), so they are not hidden.
const attribute = (kind: string) => (e: unknown) => {
  const p = plugins.ownerOf(String((e as Error)?.stack ?? ""));
  if (p) return plugins.report(p, e);
  console.error(`[studio] ${kind}:`, e);
  process.exit(1);
};
process.on("uncaughtException", attribute("uncaught exception"));
process.on("unhandledRejection", attribute("unhandled rejection"));
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => { ctx.chat.close?.(); plugins.stopAll(); process.exit(0); });
const { app, ctx } = createApp(projects, undefined, undefined, plugins);
ctx.onRegister = (s) => { cachedBudget(s.cfg.root); return startWatch(s); }; // budget scan runs in the background
for (const s of ctx.studios.values()) ctx.onRegister(s);
const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST || "127.0.0.1" }, (i) => console.log(`AssetCrew on http://127.0.0.1:${i.port}`));
(server as Server).once("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.error(`Port ${port} is already in use. Stop the program that uses it, or choose another port: PORT=${port + 1} pnpm start`);
  plugins.stopAll(); process.exit(1);
});

// Vite HMR websocket (the page connects back to this host): pipe the upgrade straight to the vite dev server.
const vite = VITE_DEV;
if (vite) (server as Server).on("upgrade", (req, socket, head) => {
  if (req.url?.startsWith("/api/")) return socket.destroy();
  const up = net.connect(Number(vite.port || 80), vite.hostname, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i].toLowerCase() === "host" ? vite.host : req.rawHeaders[i + 1]}`);
    up.write(lines.join("\r\n") + "\r\n\r\n");
    if (head.length) up.write(head);
    up.pipe(socket).pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});
