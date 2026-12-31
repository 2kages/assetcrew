// Test harness for plugins: an in-process studio (no port, no browser) with your plugin loaded.
//   import { testStudio, registryProject } from "@assetcrew/plugin-sdk/testing";
//   const t = await testStudio({ plugins: [import.meta.dirname + "/.."] });
//   const { status, json } = await t.call("GET", "/api/tools");
// Studio data (overlay, tool outputs, settings) goes to a temp folder that `cleanup()` removes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../../../apps/server/src/app.ts";
import { PLUGIN_TOKEN_HEADER, pluginToken } from "../../../apps/server/src/auth.ts";
import { REGISTRY_DIR, loadProjects } from "../../../apps/server/src/config.ts";
import { MANIFEST, PluginHost } from "../../../apps/server/src/plugins/host.ts";
import { STUDIO_ROOT } from "../../../apps/server/src/util.ts";
import type { ProjectConfig } from "./types.ts";

export interface TestStudioOptions {
  /** plugin folders to load (one plugin, or a folder of plugins) */
  plugins?: string[];
  /** also load the studio's bundled plugins/ (default false) */
  bundled?: boolean;
  /** ids of projects registered on this machine (ASSETCREW_REGISTRY, default <studio>/.data/projects) to add to the demo */
  registry?: string[];
  /** more projects (their dataDir is moved to the temp folder) */
  projects?: ProjectConfig[];
  /** env the plugins' settings read (default: process.env) */
  env?: NodeJS.ProcessEnv;
}

export interface TestStudio {
  /** One request as the studio's own page sends it: JSON body, and the plugin token on changes under /api/plugin-host/. */
  call(method: string, url: string, body?: unknown): Promise<{ status: number; json: any; text: string; headers: Headers }>;
  host: PluginHost;
  app: ReturnType<typeof createApp>["app"];
  ctx: ReturnType<typeof createApp>["ctx"];
  tmp: string;
  cleanup(): void;
}

/** A project registered on this machine, or undefined (use it to skip tests when the game is not here). */
export function registryProject(id: string, registryDir = REGISTRY_DIR): ProjectConfig | undefined {
  const p = loadProjects(registryDir).get(id);
  return p && fs.existsSync(p.root) ? p : undefined;
}

export async function testStudio(o: TestStudioOptions = {}): Promise<TestStudio> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-plugin-test-"));
  const host = new PluginHost({
    bundledDir: o.bundled ? path.join(STUDIO_ROOT, "plugins") : path.join(tmp, "no-bundled"),
    envDirs: (o.plugins ?? []).map((d) => path.resolve(d)),
    configFile: path.join(tmp, "plugins.json"), settingsFile: path.join(tmp, "plugin-settings.json"), dataDir: path.join(tmp, "plugins"),
    env: o.env,
  });
  // you named these folders in your own test: they run even when a project under test holds them
  host.confirm(host.envDirs.flatMap((d) => [d, ...(fs.existsSync(d) ? fs.readdirSync(d).map((x) => path.join(d, x)) : [])]).filter((d) => fs.existsSync(path.join(d, MANIFEST))));
  await host.load();
  const projects = loadProjects(path.join(tmp, "no-registry"));
  for (const id of o.registry ?? []) { const p = registryProject(id); if (p) projects.set(id, p); }
  for (const p of o.projects ?? []) projects.set(p.id, p);
  for (const p of projects.values()) p.dataDir = path.join(tmp, "data", p.id);
  const { app, ctx } = createApp(projects, undefined, undefined, host);
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(`http://localhost${url}`, {
      method, headers: { host: "localhost", ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" && url.startsWith("/api/plugin-host/") ? { [PLUGIN_TOKEN_HEADER]: pluginToken() } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json, text, headers: res.headers };
  };
  return { call, host, app, ctx, tmp, cleanup: () => { host.stopAll(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}
