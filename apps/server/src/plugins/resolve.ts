// Module resolution for plugin code running in the server process (Node ≥ 22.15 `module.registerHooks`):
// - `@assetcrew/plugin-sdk[/web|/testing]` resolves to this checkout's SDK even when the plugin folder has no
//   node_modules link (the loader also links it, for type checkers and test runners).
// - Files of a plugin load as ES modules, and get a `?v=<n>` per reload so a reload re-evaluates the plugin's own
//   files (its node_modules stay cached).
import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { STUDIO_ROOT } from "../util.ts";

export const SDK_DIR = path.join(STUDIO_ROOT, "packages/plugin-sdk");
/** ".ts" in a checkout; ".js" in the npm package, which ships this code compiled (scripts/build-package.mjs). */
const EXT = path.extname(fileURLToPath(import.meta.url));
const SDK_ENTRIES: Record<string, string> = {
  "@assetcrew/plugin-sdk": `src/index${EXT}`, "@assetcrew/plugin-sdk/web": `src/web${EXT}`, "@assetcrew/plugin-sdk/testing": `src/testing${EXT}`,
};

/** plugin dir (with trailing separator) → reload generation */
const generations = new Map<string, number>();
let installed = false;

const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
function pluginOf(file: string): [string, number] | undefined {
  for (const [dir, gen] of generations) if (file.startsWith(dir) && !file.slice(dir.length).split(path.sep).includes("node_modules")) return [dir, gen];
  return undefined;
}

export function installResolveHooks() {
  if (installed) return;
  installed = true;
  const register = (module as any).registerHooks as undefined | ((h: unknown) => unknown);
  if (!register) return; // older Node: plugins still load through the node_modules link, reload re-imports only the entry
  register({
    resolve(spec: string, ctx: any, next: (s: string, c: any) => any) {
      const sdk = SDK_ENTRIES[spec];
      if (sdk) return { url: pathToFileURL(path.join(SDK_DIR, sdk)).href, format: "module", shortCircuit: true };
      const r = next(spec, ctx);
      if (!r?.url?.startsWith("file:") || !generations.size) return r;
      let file: string; try { file = fileURLToPath(r.url); } catch { return r; }
      const hit = pluginOf(real(file)) ?? pluginOf(file);
      if (!hit) return r;
      const out = { ...r };
      if (/\.(?:ts|tsx|mts|mjs)$/.test(file)) out.format = "module";
      if (hit[1] > 0) { const u = new URL(r.url); u.searchParams.set("v", String(hit[1])); out.url = u.href; }
      return out;
    },
  });
}

let typescript: Promise<void> | undefined;
/**
 * Before the code of an added plugin loads: it may be TypeScript. A checkout already runs under tsx. The npm package is
 * plain JS and loads tsx here, only when there is such a plugin. Without tsx, Node's own type stripping is what is left.
 */
export function enableTypeScript(): Promise<void> {
  if (EXT === ".ts") return Promise.resolve();
  const tsx = "tsx";
  return (typescript ??= import(tsx).then(() => {}, (e) => console.error(`[plugins] tsx did not load, TypeScript plugins may fail: ${e.message}`)));
}

/** Mark a plugin folder (its files load as ESM) and return the URL to import its entry with, fresh after each call. */
export function entryUrl(dir: string, entry: string): string {
  const key = real(dir) + path.sep;
  const gen = (generations.get(key) ?? -1) + 1;
  generations.set(key, gen);
  const u = pathToFileURL(path.join(dir, entry));
  if (gen > 0) u.searchParams.set("v", String(gen));
  return u.href;
}

/**
 * Make `import … from "@assetcrew/plugin-sdk"` work for type checkers, editors and test runners in a plugin folder:
 * `<dir>/node_modules/@assetcrew/plugin-sdk` → this checkout's packages/plugin-sdk. Left alone when the plugin
 * installed the SDK itself. Failure (read-only folder) is fine: the resolve hook covers the server.
 */
export function linkSdk(dir: string): void {
  if (EXT !== ".ts" && (real(dir) + path.sep).startsWith(real(STUDIO_ROOT) + path.sep)) return; // the package's own plugins need no link: the install folder stays as npm made it
  const link = path.join(dir, "node_modules", "@assetcrew", "plugin-sdk");
  try {
    const st = fs.lstatSync(link);
    if (!st.isSymbolicLink()) return;
    if (real(link) === real(SDK_DIR)) return;
    fs.unlinkSync(link); // stale link to another checkout
  } catch { /* absent */ }
  try { fs.mkdirSync(path.dirname(link), { recursive: true }); fs.symlinkSync(SDK_DIR, link, "dir"); } catch { /* read-only: resolve hook only */ }
}
