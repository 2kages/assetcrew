import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** In the web build output: name, version and license text of every npm package whose code is in it. */
export const LICENSES = "THIRD_PARTY_LICENSES.txt";
/** Stands in for a text nobody found. `scripts/build-package.mjs` refuses to pack a web app whose file has this line. */
export const MISSING = "LICENSE TEXT NOT FOUND";
/** Texts of libraries that a package carries inside its own files without a license text: `<package>/<file name up to the first dot>.txt`. */
const INSIDE = fileURLToPath(new URL("./licenses/", import.meta.url));
/** Folders of a package that hold copies of other libraries. */
const VENDORED: Record<string, RegExp> = { three: /^examples\/jsm\/libs\/(?:.*\/)?([^/.]+)[^/]*$/ };

export interface Notice { name: string; license: string; text?: string }

const read = (f: string) => { try { return fs.readFileSync(f, "utf8").replaceAll("\r\n", "\n").trim(); } catch { return ""; } };

/** The packages behind these module ids, and the libraries copied into them. Ids outside node_modules are our own code. */
export function noticesOf(ids: Iterable<string>, inside = INSIDE): Notice[] {
  const out = new Map<string, Notice>(); const roots = new Set<string>();
  for (const id of ids) {
    const m = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\/([^?]*)/.exec(id.replaceAll("\\", "/"));
    if (!m || id.startsWith("\0")) continue;
    const [, root, name, file] = m;
    const lib = VENDORED[name]?.exec(file)?.[1];
    if (lib) out.set(`${lib} in ${name}`, { name: `${lib} (inside ${name})`, license: "see the text", text: read(path.join(inside, name, `${lib}.txt`)) || undefined });
    if (roots.has(root)) continue;
    roots.add(root);
    const pkg = JSON.parse(read(path.join(root, "package.json")) || "{}");
    const files = fs.readdirSync(root).filter((f) => /^(?:licen[sc]e|copying|notice)(?:[-_.].*)?$/i.test(f) && !/\.[cm]?[jt]s$/i.test(f)).sort();
    // a NOTICE goes along with a license, it does not replace one
    const text = files.some((f) => !/^notice/i.test(f)) ? files.map((f) => read(path.join(root, f))).filter(Boolean).join("\n\n") : "";
    out.set(`${name}@${pkg.version}`, { name: `${name} ${pkg.version ?? ""}`.trim(), license: typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "see the text", text: text || undefined });
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export const licensesText = (list: Notice[]) => [
  "The AssetCrew web app contains code of these packages.",
  ...list.map((n) => `${"-".repeat(80)}\n${n.name}\nLicense: ${n.license}\n\n${n.text ?? MISSING}`),
].join("\n\n") + "\n";

/** Writes LICENSES next to index.html from the modules that are really in the bundle, so nested packages count and unused ones do not. */
export const thirdPartyLicenses = (inside = INSIDE): Plugin => ({
  name: "assetcrew-licenses",
  apply: "build",
  generateBundle(_, bundle) {
    const inChunks = Object.values(bundle).flatMap((f) => (f.type === "chunk" ? Object.keys(f.modules) : []));
    // styles, fonts and pictures leave the chunks and become files of their own
    const list = noticesOf([...inChunks, ...[...this.getModuleIds()].filter((id) => !/\.[cm]?[jt]sx?(?:\?.*)?$/.test(id))], inside);
    const missing = list.filter((n) => !n.text).map((n) => n.name);
    if (missing.length) this.warn(`no license text for ${missing.join(", ")}: build:npm will refuse this build (see apps/web/licenses.ts)`);
    this.emitFile({ type: "asset", fileName: LICENSES, source: licensesText(list) });
  },
});
