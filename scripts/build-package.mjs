// `pnpm build:npm`: the npm package behind `npx assetcrew`, in packages/npm/dist/package (publish from that folder).
// It keeps the layout of this repo, so paths resolve as in a checkout, with every TypeScript file compiled to a .js next
// to where it was: Node does not run TypeScript inside node_modules. Nothing is bundled but the web app.
//   --out <dir>   another output folder    --web <dir>   take this built web app instead of building it
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { pnpm } from "./pnpm.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const REPO = "https://github.com/2kages/assetcrew";
const { values: o } = parseArgs({ options: { out: { type: "string" }, web: { type: "string" } } });
const OUT = path.resolve(o.out ?? path.join(ROOT, "packages/npm/dist/package"));
const server = createRequire(path.join(ROOT, "apps/server/package.json"));
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (rel, text) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const fail = (m) => { console.error(`build-package: ${m}`); process.exit(1); };

// a folder with other things in it is never emptied
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length && !(fs.existsSync(path.join(OUT, "package.json")) && readJson(path.join(OUT, "package.json")).name === "assetcrew" && !fs.existsSync(path.join(OUT, "pnpm-lock.yaml")))) fail(`${OUT} is not empty and is not an earlier build`);
fs.rmSync(OUT, { recursive: true, force: true });
write("package.json", '{ "name": "assetcrew" }\n'); // marks the folder as ours if this build stops half way

const WEB = path.resolve(o.web ?? path.join(ROOT, "apps/web/dist"));
if (!o.web) {
  const code = await new Promise((done) => pnpm(["-C", "apps/web", "build"], { cwd: ROOT, stdio: "inherit" }).on("error", () => done(1)).on("exit", done));
  if (code) fail("the web app did not build");
}
if (!fs.existsSync(path.join(WEB, "index.html"))) fail(`no built web app in ${WEB}`);
// written by apps/web/licenses.ts; the package gives out other people's code, so every license text must be there
const LICENSES = "THIRD_PARTY_LICENSES.txt";
if (!fs.existsSync(path.join(WEB, LICENSES))) fail(`no ${LICENSES} in ${WEB}: build the web app again`);
const unlicensed = [...fs.readFileSync(path.join(WEB, LICENSES), "utf8").matchAll(/^-{80}\n(.*)\n.*\n\nLICENSE TEXT NOT FOUND$/gm)].map((m) => m[1]);
if (unlicensed.length) fail(`no license text for ${unlicensed.join(", ")} (see apps/web/licenses.ts)`);

// Only files git knows (or would add) are considered, so nothing private or left over on this machine is packed.
const ls = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
if (ls.status !== 0) fail("needs a git checkout");
// Git on Windows may check a symlink out as a text file that holds the target, so git says what is a link.
const index = spawnSync("git", ["ls-files", "-s", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }).stdout.split("\0");
const links = new Set(index.filter((l) => l.startsWith("120000 ")).map((l) => l.slice(l.indexOf("\t") + 1)));
const isLink = (f) => links.has(f) || fs.lstatSync(path.join(ROOT, f)).isSymbolicLink();
const linkTarget = (f) => { const at = path.join(ROOT, f); return (fs.lstatSync(at).isSymbolicLink() ? fs.readlinkSync(at) : fs.readFileSync(at, "utf8").trim()).replaceAll("\\", "/"); };
const files = [...new Set(ls.stdout.split("\0"))].filter((f) => f && fs.existsSync(path.join(ROOT, f)));

const ts = files.filter((f) => /\.ts$/.test(f) && /^(apps\/server\/src|packages\/(cli|plugin-sdk|schema)\/src|plugins)\//.test(f) && !/(^|\/)tests?\//.test(f));
const copy = files.filter((f) => /^(examples|plugins|skills)\/|^docs\/[^/]+\.md$|^packages\/plugin-sdk\/package\.json$|^LICENSE$/.test(f) && !/(^|\/)tests?\/|\.tsx?$/.test(f));

// ---- compile
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-build-"));
try {
  const tsc = path.join(path.dirname(server.resolve("typescript/package.json")), readJson(server.resolve("typescript/package.json")).bin.tsc);
  const run = (name, list, options) => {
    const cfg = path.join(tmp, `${name}.json`);
    fs.writeFileSync(cfg, JSON.stringify({ files: list.map((f) => path.join(ROOT, f)), compilerOptions: {
      target: "ES2023", module: "ESNext", moduleResolution: "Bundler", rootDir: ROOT, outDir: OUT, skipLibCheck: true,
      noCheck: true, // `pnpm typecheck` checks types
      allowImportingTsExtensions: true, rewriteRelativeImportExtensions: true, types: ["node"], typeRoots: [path.join(ROOT, "apps/server/node_modules/@types")],
      paths: { "@assetcrew/plugin-sdk": [path.join(ROOT, "packages/plugin-sdk/src/index.ts")] }, ...options } }));
    const r = spawnSync(process.execPath, [tsc, "-p", cfg], { encoding: "utf8" });
    if (r.status !== 0) fail(`tsc failed:\n${r.stdout}${r.stderr}`);
  };
  run("js", ts, {});
  // types of the SDK, for people who write plugins against the installed package
  run("types", ts.filter((f) => f.startsWith("packages/plugin-sdk/")), { declaration: true, emitDeclarationOnly: true });
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// ---- the rest
for (const f of copy.filter((f) => !isLink(f))) { fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f)); }
fs.cpSync(WEB, path.join(OUT, "apps/web/dist"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "packages/npm/README.md"), path.join(OUT, "README.md"));
write("packages/cli/bin/data-dir.mjs", fs.readFileSync(path.join(ROOT, "packages/npm/data-dir.mjs")));
write("packages/cli/bin/assetcrew", fs.readFileSync(path.join(ROOT, "packages/npm/launcher.mjs"), "utf8").replaceAll("\r\n", "\n"));
fs.chmodSync(path.join(OUT, "packages/cli/bin/assetcrew"), 0o755);

// npm leaves symlinks out of a package. A skill folder links to its plugin's scripts: a link to a file becomes a copy, and
// each script behind a link to a folder becomes a stub that runs the real one, which finds its plugin from its own path.
const compiled = [...copy.filter((f) => !isLink(f)), ...ts.map((f) => f.replace(/\.ts$/, ".js"))];
for (const link of files.filter((f) => /^(plugins|skills)\//.test(f) && isLink(f))) {
  const target = path.posix.join(path.posix.dirname(link), linkTarget(link));
  if (compiled.includes(target)) { write(link, fs.readFileSync(path.join(ROOT, target))); continue; }
  const behind = compiled.filter((f) => f.startsWith(`${target}/`));
  if (!behind.length) fail(`${link} links to ${target}, which is not in the package`);
  for (const f of behind) {
    const stub = link + f.slice(target.length); const to = path.posix.relative(path.posix.dirname(stub), f);
    if (/\.m?js$/.test(f)) write(stub, `#!/usr/bin/env node\nexport * from ${JSON.stringify(to)};\n`);
    else if (f.endsWith(".py")) write(stub, `#!/usr/bin/env python3\nimport os, runpy\nrunpy.run_path(os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), ${JSON.stringify(to)})), run_name=__name__)\n`);
    else write(stub, fs.readFileSync(path.join(ROOT, f)));
  }
}

const all = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() || e.isSymbolicLink()).map((e) => path.relative(OUT, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
const edit = (rel, fn) => { const f = path.join(OUT, rel); const a = fs.readFileSync(f, "utf8"); const b = fn(a); if (a !== b) fs.writeFileSync(f, b); };
const TEXT = /\.(?:m?js|d\.ts|json|ya?ml|md|py|html|css)$|\/bin\/assetcrew$/;
for (const f of all(OUT).filter((f) => TEXT.test(f) && !f.startsWith("apps/web/") && !f.startsWith("examples/"))) {
  // what a person of the package types instead of the checkout's scripts
  edit(f, (t) => t.replaceAll("PORT=${port + 1} pnpm start", "npx assetcrew --port ${port + 1}").replaceAll("pnpm start", "npx assetcrew").replaceAll("pnpm run link-cli", "npm install -g assetcrew"));
  if (/\.(?:m?js|d\.ts)$/.test(f)) edit(f, (t) => t.replace(/((?:from|import)\s*\(?\s*["']\.{1,2}\/[^"']+)\.ts(["'])/g, "$1.js$2"));
  // the package's own plugins import the SDK by path: no link and no resolve hook needed
  if (/^plugins\/.*\.js$/.test(f)) edit(f, (t) => t.replaceAll('"@assetcrew/plugin-sdk"', JSON.stringify(`${"../".repeat(f.split("/").length - 1)}packages/plugin-sdk/src/index.js`)));
}
// Plugin scripts that an agent runs outside the studio look for the data folder themselves; in a checkout it is .data
const pyDataDir = fs.readFileSync(path.join(ROOT, "packages/npm/data_dir.py"), "utf8").replaceAll("\r\n", "\n");
for (const f of all(path.join(OUT, "plugins")).filter((f) => /\.(?:mjs|js|py)$/.test(f))) edit(f, (t) => {
  if (!t.includes('".data"')) return t;
  if (f.endsWith(".py")) return `${t.replaceAll('PLUGIN_DIR.parent.parent / ".data"', "_platform_data_dir()").trimEnd()}\n${pyDataDir}`;
  return `${t.replace(/path\.join\((?:STUDIO|HERE)(?:, "\.\.")*, "\.data"\)/g, "platformDataDir()").trimEnd()}\nimport { platformDataDir } from ${JSON.stringify(path.posix.relative(path.posix.dirname(f), "packages/cli/bin/data-dir.mjs"))};\n`;
});
for (const f of all(path.join(OUT, "plugins")).filter((f) => f.endsWith("assetcrew-plugin.json"))) edit(f, (t) => t.replace(/("server":\s*"[^"]+)\.ts"/, '$1.js"'));
edit("packages/plugin-sdk/package.json", (t) => { const j = JSON.parse(t); for (const [k, v] of Object.entries(j.exports)) j.exports[k] = { types: v.replace(/\.ts$/, ".d.ts"), default: v.replace(/\.ts$/, ".js") }; return `${JSON.stringify(j, null, 2)}\n`; });

// ---- package.json: the server's own version ranges, so a fixed release of a library reaches people without a new assetcrew
const root = readJson(path.join(ROOT, "package.json"));
const app = readJson(path.join(ROOT, "apps/server/package.json"));
write("package.json", `${JSON.stringify({
  name: "assetcrew", version: root.version, description: root.description, license: root.license, type: "module", engines: root.engines,
  keywords: ["gamedev", "game-assets", "asset-review", "sprites", "ai-agents"],
  homepage: `${REPO}#readme`, repository: { type: "git", url: `git+${REPO}.git` }, bugs: `${REPO}/issues`,
  bin: { assetcrew: "packages/cli/bin/assetcrew" },
  dependencies: app.dependencies,
  optionalDependencies: { tsx: app.devDependencies.tsx }, // TypeScript plugins people add; the studio itself does not use it
}, null, 2)}\n`);

// ---- checks
const out = all(OUT); const bad = [];
for (const f of out) {
  if (/\.tsx?$/.test(f) && !f.endsWith(".d.ts")) bad.push(`${f}: TypeScript source`);
  if (fs.lstatSync(path.join(OUT, f)).isSymbolicLink()) bad.push(`${f}: a symlink, npm leaves it out`);
  if (!TEXT.test(f)) continue;
  const t = fs.readFileSync(path.join(OUT, f), "utf8");
  if (t.includes(ROOT) || t.includes(os.homedir() + path.sep)) bad.push(`${f}: a path of this machine`);
  if (/^plugins\/.*\.(?:m?js|py)$/.test(f) && t.includes('".data"')) bad.push(`${f}: reads ".data" in the package, teach this script about it`);
  if (/\.m?js$/.test(f) && !f.startsWith("apps/web/") && /(?:from|import)\s*\(?\s*["']\.{1,2}\/[^"']+\.ts["']/.test(t)) bad.push(`${f}: imports a .ts file`);
}
if (bad.length) fail(bad.join("\n"));
const bytes = (re) => out.filter((f) => re.test(f)).reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0);
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
console.log(`assetcrew@${root.version}: ${out.length} files, ${mb(bytes(/./))} (demo game ${mb(bytes(/^examples\//))}, web app ${mb(bytes(/^apps\/web\//))}) → ${OUT}`);
