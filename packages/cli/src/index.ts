import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadProjects, noRoot, normalizeKinds } from "../../../apps/server/src/config.ts";
import { DEFAULT_LAYOUT, normalizeLayout } from "../../../apps/server/src/adapters/native.ts";
import { isDir, readYaml, STUDIO_ROOT } from "../../../apps/server/src/util.ts";
import { resolveMentions } from "../../../apps/server/src/chat/mentions.ts";
import { Studio, UnknownAdapterError } from "../../../apps/server/src/studio.ts";
import { PluginHost } from "../../../apps/server/src/plugins/host.ts";
import { listTools } from "../../../apps/server/src/plugins/tools.ts";
import type { PluginInfo, StaleApproval, ToolRunResult } from "../../schema/src/index.ts";
import type { MentionRef } from "../../schema/src/index.ts";

const HELP = `assetcrew — AssetCrew CLI

Usage: assetcrew <group> <command> [options]

  redo [--project <id>] [--answered] [--json]
      Everything the person sent back that still needs work: concepts, animation slots, audio, maps, UI items, design sections,
      each with the version that was sent back and the note. Read this first. An item leaves the list once a newer version exists
      (a map: once its file is replaced).
      --answered: also list those, with the version that waits for the person.
  project which [--root <dir>] [--json]
      The studio project whose game root contains <dir> (default: the current folder), with its adapter and layout.
      --json: also its kinds; "declared" is false for a kind that is only found in the files.
  approved [--project <id>] [--type concept|anim|audio|ui|map] [--json]
      Approved picks, the only files a game should import (docs/sync.md): item, version, path in the project.
      --json: the full manifest with absolute file paths, for scripts. Read-only.
  entity ls [--project <id>] [--kind <kind>] [--state missing|pending|approved|redo] [--archived] [--json]
      --state lists an entity when its concept, model or any single animation slot has that state, and prints each match with its version and note.
  mention resolve <type> <id> [--project <id>] [--slot <slot>] [--version <v>] [--label <text>] [--text <message>]
      type: entity | concept | slot | version | audio | map | ui. Prints the context block an agent receives.
  lint [--project <id>] [--domain ui|entity|audio] [--json]
      Organisation check (docs/organize.md): unclassified items, look-alike duplicates (same name but a model / try / state
      token), ids that break the id rules, sounds without a description (docs/sync.md), and how many auto-classifier suggestions wait in the Inbox. Exit 3 when anything is reported.
      Also warns about metadata values that cannot be meant, e.g. an anchor in pixels (native projects; no effect on the exit code).
  import scan <folder> [--mapping <layout.yaml>] [--json]
      Check a game folder against the standard storage layout (docs/import.md), or against a mapping file. Read-only.

Plugins (docs/plugins.md):
  plugin ls [--json]
      Plugins with status (running / disabled / error), tools, adapters. Asks the running studio; loads them here if it is not running.
  plugin link [<dir>]
      Link @assetcrew/plugin-sdk into a plugin folder's node_modules (default: the current folder), for tsc and tests.
  plugin skills
      Skill folders of enabled plugins, one "<name><TAB><dir>" per line (pnpm install-skill uses it).
  tool ls [--json]
  tool run <plugin>/<tool> [--project <id>] (--entity <id> [--slot <s> [--version <v>] | --round <n> --key <k>] | --audio <id> [--take <v01:A>] | --path <file>)
           [--param k=v]... [--save] [--json]
      Runs on the studio server (it must be running: pnpm start). Prints output files and URLs.
      No --slot / --round: the entity's picked concept. --save adds the result as a new version (edit): every output frame for a slot version's frames, else the first image.

Project: --project <id>, else the project whose root contains the current folder (or --root <dir>).
Options: -h, --help`;
const STATES = ["missing", "pending", "approved", "redo"];

function parse(argv: string[]) {
  const pos: string[] = []; const flags: Record<string, string | true> = {}; const params: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--param") { const n = argv[i + 1]; if (n !== undefined) { params.push(n); i++; } }
    else if (a.startsWith("--")) { const k = a.slice(2); const n = argv[i + 1]; if (n === undefined || n.startsWith("--")) flags[k] = true; else { flags[k] = n; i++; } }
    else if (a === "-h") flags.help = true; else pos.push(a);
  }
  return { pos, flags, params };
}

const SERVER = `http://127.0.0.1:${process.env.PORT || 8790}`;
/** JSON from the running studio, or undefined when it is not running. Errors from the server are thrown with its message. */
async function server<T>(method: string, url: string, body?: unknown): Promise<T | undefined> {
  let res: Response;
  try {
    // writes carry the studio's own Origin and a JSON body, like its web page: the server refuses anything cross-origin
    res = await fetch(SERVER + url, { method, headers: { ...(method === "GET" ? {} : { origin: SERVER }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30 * 60_000) });
  } catch { return undefined; }
  const j = await res.json().catch(() => undefined) as any;
  if (!res.ok) throw new Error(j?.error ?? `${res.status} ${res.statusText}`);
  return j as T;
}
const nameOf = (n: { en: string; vi?: string } | string | undefined) => (typeof n === "string" ? n : n?.en ?? "");

const STALE = { files: "files were added, removed or swapped", content: "files were overwritten", playback: "playback settings changed", gone: "its files are gone" };
/** Why an approval does not count any more, with the first files. */
const staleText = (x: StaleApproval) => `${STALE[x.why]}${x.files.length ? `: ${x.files.slice(0, 3).join(", ")}${x.files.length > 3 ? ` +${x.files.length - 3}` : ""}` : ""}`;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** Rows with every column but the last padded to its widest cell. */
const table = (rows: string[][]) => {
  const w = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const r of rows) console.log(r.map((c, i) => (i < r.length - 1 ? c.padEnd(w[i]) : c)).join("  "));
};

async function main() {
  const { pos, flags, params } = parse(process.argv.slice(2));
  if (flags.help || !pos.length) { console.log(HELP); return 0; }
  const key = pos.slice(0, 2).join(" ");
  if (key === "import scan") {
    const { detect, readMapping, repoLayout, validateRoot } = await import("../../../apps/server/src/importer.ts");
    try {
      const root = validateRoot(pos[2]);
      const m = typeof flags.mapping === "string" ? readMapping(flags.mapping) : undefined;
      if (typeof flags.mapping === "string" && !m) { console.error(`mapping not found: ${flags.mapping}`); return 1; }
      const l = m ? { layout: m.layout, source: "mapping" as const } : repoLayout(root);
      const r = detect(root, l.layout, l.source);
      if (flags.json) { console.log(JSON.stringify(r, null, 1)); return r.standard ? 0 : 3; }
      console.log(`${r.standard ? "STANDARD — imports without an agent" : "NOT STANDARD — import with an agent or fix the layout"}  (layout: ${r.layoutSource}, base: ${r.base})`);
      for (const x of r.rules) console.log(`  ${x.ok ? "✓" : "✗"} ${x.id.padEnd(9)} ${x.detail}`);
      for (const d of r.unmatched.topDirs) console.log(`    unmatched ${String(d.files).padStart(6)}  ${d.dir}/`);
      return r.standard ? 0 : 3;
    } catch (e: any) { console.error(e.message); return 1; }
  }
  if (key === "plugin link") {
    const { linkSdk } = await import("../../../apps/server/src/plugins/resolve.ts");
    const dir = path.resolve(pos[2] ?? process.cwd());
    const dirs = fs.existsSync(path.join(dir, "assetcrew-plugin.json")) ? [dir] : fs.readdirSync(dir).map((d) => path.join(dir, d)).filter((d) => fs.existsSync(path.join(d, "assetcrew-plugin.json")));
    if (!dirs.length) { console.error(`no assetcrew-plugin.json in ${dir} or its sub-folders`); return 1; }
    for (const d of dirs) { linkSdk(d); console.log(`${path.join(d, "node_modules/@assetcrew/plugin-sdk")} → ${fs.realpathSync(path.join(d, "node_modules/@assetcrew/plugin-sdk"))}`); }
    return 0;
  }
  // plugins first: a project's adapter may come from one
  const projects = loadProjects();
  const host = new PluginHost({ games: () => [...projects.values()] });
  await host.load();
  if (key === "plugin ls") {
    const list = (await server<PluginInfo[]>("GET", "/api/plugins").catch(() => undefined)) ?? host.list();
    if (flags.json) { console.log(JSON.stringify(list, null, 1)); return 0; }
    for (const p of list) {
      const what = [p.tools.length && `tools: ${p.tools.join(", ")}`, p.adapters.length && `adapters: ${p.adapters.join(", ")}`, p.skills.length && `skills: ${p.skills.join(", ")}`].filter(Boolean).join(" · ");
      console.log(`${p.id.padEnd(22)} ${p.status.padEnd(8)} ${p.version.padEnd(8)} ${p.source.padEnd(8)} ${what}${p.error ? `\n${" ".repeat(23)}error: ${p.error}` : ""}`);
    }
    if (!list.length) console.log("no plugins");
    return list.some((p) => p.status === "error") ? 3 : 0;
  }
  if (key === "plugin skills") {
    for (const x of host.skillDirs()) console.log(`${path.basename(x.dir)}\t${x.dir}`);
    return 0;
  }
  if (key === "tool ls") {
    const tools = await listTools(host);
    if (flags.json) { console.log(JSON.stringify(tools, null, 1)); return 0; }
    for (const x of tools) {
      const ps = x.params.map((p) => `${p.id}=${p.type}${p.default !== undefined ? `(${p.default})` : ""}`).join(" ");
      console.log(`${`${x.plugin}/${x.id}`.padEnd(32)} ${x.accepts.join("|").padEnd(14)} ${x.available ? "" : `UNAVAILABLE (${x.reason}) `}${nameOf(x.names)}${ps ? `  params: ${ps}` : ""}`);
    }
    if (!tools.length) console.log("no tools (no running plugin adds one)");
    return 0;
  }
  const studios = new Map<string, Studio>();
  const broken = new Map((projects.broken ?? []).map((b) => [b.id, { root: b.root, reason: b.reason }])); // one broken project must not stop the others
  for (const [id, cfg] of projects) {
    if (!isDir(cfg.root)) { broken.set(id, noRoot(cfg)); continue; }
    try { studios.set(id, new Studio(cfg, (n) => host.adapter(n))); }
    catch (e) {
      broken.set(id, { root: cfg.root, reason: e instanceof UnknownAdapterError ? `${e.message}. Check: assetcrew plugin ls` : `${(e as Error)?.message ?? e} (${cfg.file ?? id})` });
    }
  }
  const here = path.resolve(typeof flags.root === "string" ? flags.root : process.cwd());
  const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  // also one that cannot open: its folder must not look like a game nobody imported
  const byRoot = () => [...[...studios.values()].map((s) => s.cfg), ...[...broken].map(([id, b]) => ({ id, root: b.root }))].filter((p) => { const r = p.root && real(p.root); const h = real(here); return r && (h === r || h.startsWith(r + path.sep)); })
    .sort((a, b) => b.root.length - a.root.length)[0];
  const project = typeof flags.project === "string" ? flags.project : byRoot()?.id;
  const pick = () => {
    const s = project ? studios.get(project) : undefined;
    if (project && broken.has(project)) { console.error(`project ${project} cannot open: ${broken.get(project)!.reason}`); process.exit(1); }
    if (!s) { console.error(`${project ? `unknown project ${project}` : `no studio project has its root at or above ${here}`}. Known: ${[...studios.values()].map((x) => `${x.cfg.id} (${x.cfg.root})`).join(", ")}${[...broken].map(([id, b]) => `\nCannot open ${id}: ${b.reason}`).join("")}\nImport the game first: docs/import.md`); process.exit(1); }
    return s;
  };
  if (key === "project which") {
    const s = pick();
    // the adapter adds the kinds it finds in the files to those of project.yaml
    const declared = new Set(normalizeKinds(readYaml<any>(s.cfg.file ?? "")?.kinds).map((k) => k.id));
    const studio = STUDIO_ROOT; const server = `http://127.0.0.1:${process.env.PORT || 8790}/api/p/${s.cfg.id}`;
    const out = { id: s.cfg.id, names: s.cfg.names, adapter: s.cfg.adapter, root: s.cfg.root, importState: s.cfg.importState, layout: s.cfg.adapterConfig?.layout, dataDir: s.cfg.dataDir,
      kinds: s.cfg.kinds.map((k) => ({ id: k.id, names: k.names, representation: k.representation, ...(k.page ? { page: k.page } : {}), declared: declared.has(k.id) })), studio, docs: path.join(studio, "docs/sync.md"), server };
    if (flags.json) console.log(JSON.stringify(out, null, 1));
    else {
      // an automatic import stores the standard layout in full; only other patterns are a mapping
      const l = out.adapter === "native" ? normalizeLayout(out.layout) : undefined;
      const standard = l && isDeepStrictEqual({ ...l }, { ...DEFAULT_LAYOUT, base: l.base });
      console.log(`${out.id}  adapter=${out.adapter}  root=${out.root}${standard ? `\nlayout: standard (${l.base}/…)` : out.layout ? `\nlayout: ${JSON.stringify(out.layout)}` : ""}\nrules: ${out.docs}\nserver: ${out.server}`);
    }
    return 0;
  }
  if (pos[0] === "approved") {
    const { approvedManifest } = await import("../../../apps/server/src/approved.ts");
    const m = approvedManifest(pick());
    if (typeof flags.type === "string") { m.items = m.items.filter((x) => x.type === flags.type); if (m.changed) m.changed = m.changed.filter((x) => x.type === flags.type); }
    if (flags.json) { console.log(JSON.stringify(m, null, 1)); return 0; }
    table(m.items.map((x) => {
      const many = x.paths.length > 1 && x.paths.every((p) => path.posix.dirname(p) === path.posix.dirname(x.paths[0]));
      const where = many ? `${path.posix.dirname(x.paths[0])}/ (${x.paths.length} files)` : x.paths.join(", ");
      return [x.type, x.slot ? `${x.id}/${x.slot}` : x.id, x.pick, `${where}${x.missing ? `  MISSING ${x.missing.length}` : ""}`];
    }));
    for (const x of m.changed ?? []) console.log(`waiting for review again: ${x.type} ${x.slot ? `${x.id}/${x.slot}` : x.id}${x.pick ? ` ${x.pick}` : ""}: ${staleText(x)}`);
    console.log(`${m.items.length} approved in ${m.root} · not approved: ${Object.entries(m.notApproved).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
    return 0;
  }
  if (pos[0] === "redo") {
    const s = pick(); const open = s.redo(); const done = s.redo(true); const list = flags.answered ? [...open, ...done] : open;
    if (flags.json) { console.log(JSON.stringify(list, null, 1)); return 0; }
    for (const x of list) console.log(`${x.type.padEnd(7)} ${x.slot ? `${x.id}/${x.slot}` : x.id}${x.version ? ` ${x.version}` : ""}${x.answeredBy ? ` -> ${x.answeredBy}` : ""}${x.path ? `  ${x.path}` : ""}\n        ${x.answeredBy ? "answered, waits for review: " : ""}${x.note ? oneLine(x.note) : "(no note)"}`);
    console.log(`${open.length || "nothing"} sent back${done.length ? ` · ${done.length} answered, waiting for review${flags.answered ? "" : " (--answered)"}` : ""}`);
    return 0;
  }
  if (pos[0] === "lint") {
    const { orgLint } = await import("../../../apps/server/src/orgRoutes.ts"); const { lintOk } = await import("../../../apps/server/src/organize.ts");
    const l = orgLint(pick());
    if (typeof flags.domain === "string") for (const d of Object.keys(l.domains)) if (d !== flags.domain) delete (l.domains as any)[d];
    if (typeof flags.domain === "string" && l.metadata) l.metadata = l.metadata.filter((w) => w.domain === flags.domain);
    const ok = Object.values(l.domains).every((d) => lintOk(d!));
    if (flags.json) { console.log(JSON.stringify({ ...l, ok }, null, 1)); return ok ? 0 : 3; }
    for (const [d, x] of Object.entries(l.domains)) {
      const top = (r: Record<string, number>) => Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "none";
      console.log(`${d}: ${x!.total} items · ${x!.classified} classified · ${x!.unclassified.length} unclassified · ${x!.merged} with merged candidates/states · ${x!.suggestions} suggestions waiting`);
      console.log(`  categories: ${top(x!.byCategory)}`);
      console.log(`  features:   ${top(x!.byFeature)}`);
      if (x!.unclassified.length) console.log(`  unclassified: ${x!.unclassified.slice(0, 12).join(", ")}${x!.unclassified.length > 12 ? ` … +${x!.unclassified.length - 12}` : ""}`);
      for (const g of x!.duplicates.slice(0, 20)) console.log(`  look-alike (${g.reason}) → ${g.key}: ${g.ids.join(", ")}`);
      if (x!.duplicates.length > 20) console.log(`  … +${x!.duplicates.length - 20} more look-alike groups`);
      if (x!.badIds.length) console.log(`  id rules: ${x!.badIds.slice(0, 8).join(", ")}${x!.badIds.length > 8 ? ` … +${x!.badIds.length - 8}` : ""} (lower-case kebab, one separator style)`);
      if (x!.undescribed?.length) console.log(`  no description: ${x!.undescribed.slice(0, 12).join(", ")}${x!.undescribed.length > 12 ? ` … +${x!.undescribed.length - 12}` : ""} (say when each one plays and what it should sound like: docs/sync.md)`);
    }
    const warn = l.metadata ?? [];
    if (warn.length) console.log(`metadata: ${warn.length} warning${warn.length > 1 ? "s" : ""} (docs/sync.md; does not change the exit code)`);
    for (const w of warn.slice(0, 20)) console.log(`  ${w.path}: ${w.field ? `${w.field} ` : ""}${w.problem}`);
    if (warn.length > 20) console.log(`  … +${warn.length - 20} more`);
    console.log(ok ? "OK: everything is classified, no look-alikes, every sound has a description." : "Fix: accept the suggestions in the studio Inbox, or write category / feature (sounds: also description) into the catalog (docs/organize.md).");
    return ok ? 0 : 3;
  }
  if (key === "entity ls") {
    if (flags.state !== undefined && !STATES.includes(String(flags.state))) { console.error(`--state must be one of ${STATES.join(", ")}`); return 1; }
    const list = pick().summaries({ kind: flags.kind as string, state: flags.state as string, archived: flags.archived ? "all" : undefined });
    if (flags.json) console.log(JSON.stringify(list, null, 1));
    else for (const e of list) {
      console.log(`${e.id.padEnd(28)} ${e.kind.padEnd(9)} ${Object.entries(e.stages).map(([k, v]) => `${k}=${v}`).join(" ")}  ${e.path}`);
      for (const m of e.matches ?? []) console.log(`    ${m.state}  ${m.target.replace(":", " ")}${m.version ? ` ${m.version}` : ""}${m.answeredBy ? ` answers ${m.redoOn ?? "the request"}` : ""}${m.newer ? ` is new${m.stillApproved ? `, ${m.stillApproved} stays approved` : ""}` : ""}${m.stale ? ` (approved before: ${staleText(m.stale)})` : ""}${m.note ? `: ${oneLine(m.note)}` : ""}`);
    }
    return 0;
  }
  if (key === "tool run") {
    const [pl, tl] = String(pos[2] ?? "").split("/");
    if (!pl || !tl) { console.error("usage: assetcrew tool run <plugin>/<tool> --entity … (assetcrew tool ls lists them)"); return 1; }
    const s = pick();
    const target: Record<string, unknown> = {};
    for (const k of ["entity", "slot", "version", "roundId", "key", "audio", "take", "path"]) if (typeof flags[k] === "string") target[k] = flags[k];
    if (typeof flags.round === "string") target.round = Number(flags.round);
    const p: Record<string, string> = {};
    for (const kv of params) { const i = kv.indexOf("="); if (i < 1) { console.error(`--param ${kv}: use key=value`); return 1; } p[kv.slice(0, i)] = kv.slice(i + 1); }
    try {
      const url = `/api/p/${encodeURIComponent(s.cfg.id)}/tools/${encodeURIComponent(pl)}/${encodeURIComponent(tl)}/run`;
      const r = await server<ToolRunResult>("POST", url, { target, params: p, ...(flags.save ? { saveAs: "edit-version" } : {}) });
      if (!r) { console.error(`the studio is not running at ${SERVER} (start it: pnpm start). Tools run on the server so review state stays consistent.`); return 1; }
      const out = r.outputs.map((o) => ({ ...o, path: path.join(s.cfg.dataDir, decodeURIComponent(o.url.split("/~overlay/")[1] ?? "")), href: SERVER + o.url }));
      if (flags.json) { console.log(JSON.stringify({ ...r, outputs: out }, null, 1)); return 0; }
      const on = r.inputs.length > 1 ? `${r.inputs.length} frames` : r.inputs[0];
      console.log(`${r.plugin}/${r.tool} on ${on} (${r.media}) · ${r.ms} ms${r.cost ? ` · $${r.cost}` : ""}${r.note ? ` · ${r.note}` : ""}`);
      for (const o of out) console.log(`  ${o.file}  ${o.bytes} B\n    ${o.path}\n    ${o.href}`);
      if (r.saved) console.log(`saved as a new version: ${r.saved.entity} ${r.saved.target} ${r.saved.key}${r.saved.frames ? ` (${r.saved.frames} frames)` : ""}`);
      return 0;
    } catch (e: any) { console.error(e.message); return 1; }
  }
  if (key === "mention resolve") {
    const [, , type, id] = [...pos.slice(0, 2), ...pos.slice(2)];
    if (!type || !id) { console.error("usage: assetcrew mention resolve <type> <id> [--slot s] [--version v] [--project p] [--label l]"); return 1; }
    const s = pick();
    const m: MentionRef = { project: s.cfg.id, type: type as MentionRef["type"], id, slot: flags.slot as string, version: flags.version as string, label: (flags.label as string) ?? id };
    try { console.log((await resolveMentions(studios, typeof flags.text === "string" ? flags.text : "", [m])).text); return 0; }
    catch (e: any) { console.error(e.message); return 1; }
  }
  console.error(`unknown command: ${pos.join(" ")}\n`); console.error(HELP); return 1;
}
process.exitCode = await main();
