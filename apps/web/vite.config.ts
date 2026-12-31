import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { fileURLToPath } from "node:url";
import { thirdPartyLicenses } from "./licenses.ts";

/** Repo root: bundled plugins (`plugins/<id>/index.web.tsx`) live outside this app and are compiled into it. */
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const APP = fileURLToPath(new URL(".", import.meta.url));

/** Dev server serves pages itself, so `/?key=…` never reaches the API's key check. Bounce it through /api/login (sets the cookie, then returns to the page). */
const keyLink: Plugin = {
  name: "assetcrew-key-link",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const u = new URL(req.url ?? "/", "http://x");
      const key = u.searchParams.get("key");
      if (!key || u.pathname.startsWith("/api") || u.pathname.startsWith("/files")) return next();
      u.searchParams.delete("key");
      res.statusCode = 302;
      res.setHeader("Location", `/api/login?${new URLSearchParams({ key, next: u.pathname + u.search })}`);
      res.end();
    });
  },
};

const target = `http://127.0.0.1:${process.env.API_PORT ?? 8790}`;
/**
 * changeOrigin stays off: the API compares Origin with the Host the page was opened on (port 5320 here), so it must see that Host.
 * Requests whose Host is not localhost (tailscale IP/tcp forward) are remote: add X-Forwarded-For so the API applies the key check instead of trusting the loopback proxy.
 */
const api = {
  target, changeOrigin: false,
  configure: (proxy: any) => proxy.on("proxyReq", (pr: any, req: any) => {
    const host = String(req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host) && !req.headers["x-forwarded-for"]) pr.setHeader("x-forwarded-for", req.socket?.remoteAddress ?? "remote");
  }),
};
export default defineConfig({
  plugins: [react(), keyLink, thirdPartyLicenses()],
  // Files under plugins/ import react, the router, zustand and the SDK types by bare name: resolve them from this app
  // (one React instance); the dev server may read plugins/ and packages/ (see server.fs).
  resolve: {
    alias: { "@assetcrew/plugin-sdk/web": fileURLToPath(new URL("../../packages/plugin-sdk/src/web.ts", import.meta.url)) },
    dedupe: ["react", "react-dom", "react-router-dom", "zustand"],
  },
  server: { host: "127.0.0.1", port: 5320, allowedHosts: [".ts.net"], // remote = tailscale serve → 127.0.0.1:5320 (goes through the key check); never 0.0.0.0: the /api proxy would look local
    // No CORS for other local ports (Vite allows them by default) and no framing by other sites, as on the API server.
    cors: false, headers: { "Content-Security-Policy": "frame-ancestors 'self'", "Cross-Origin-Resource-Policy": "same-origin" },
    strictPort: true, proxy: { "/api": api, "/files": api },
    // The dev server is reachable from other devices (tailscale serve) without the API key: let it read only source
    // folders, never the studio data (.data: overlay, plugin secrets), scratch files or git internals.
    fs: { allow: [APP, `${REPO}packages`, `${REPO}plugins`], deny: [".env", ".env.*", "*.{crt,pem,key}", "**/.data/**", "**/.scratch/**", "**/.git/**"] } },
  preview: { port: 5320, cors: false, proxy: { "/api": api, "/files": api } },
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: "node" },
});
