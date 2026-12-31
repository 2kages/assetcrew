#!/usr/bin/env node
// Export every APPROVED animation of a project into a game folder, packed for one engine: the "import approved
// assets into the game" step of docs/sync.md, made concrete. Node 22.18+ (loads ../lib/pack.ts with built-in type
// stripping; on 22.6-22.17 run `node --experimental-strip-types`). sharp comes from the studio's apps/server.
//
//   node export-approved.mjs --project lanternwood --engine phaser --out ../my-game/assets/anim
//   assetcrew approved --json --type anim | node export-approved.mjs --manifest - --engine godot --out godot/art --res-path res://art/
//   node export-approved.mjs --url http://127.0.0.1:8790/api/p/lanternwood/approved --engine unity --out Assets/Art
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO = path.resolve(HERE, "../../..");

const HELP = `export-approved.mjs: pack every approved animation for a game engine

source (one of)
  --project <id>          runs \`assetcrew approved --json --type anim --project <id>\`
  --manifest <file|->     manifest JSON from \`assetcrew approved --json\` (- = stdin)
  --url <url>             http://127.0.0.1:8790/api/p/<id>/approved
output
  --engine <e>            phaser | pixi | godot | unity | grid   (pixi = phaser: TexturePacker JSON hash)
  --out <dir>             game folder for the atlases (created); keeps a record in <out>/imported.json
                          (files of earlier exports that nothing uses any more are listed, never deleted)
  --group entity|slot     one atlas per entity with all its approved slots (default), or one per slot
  --max-size <px>         largest atlas side (default 4096); an entity that does not fit is split per slot;
                          an animation too big on its own is left out, the rest is exported, exit code 1
  --padding <px>          default 2
  --no-trim               keep full frames
  --scale <k>             scale frames (default 1)
  --pot                   power-of-two atlas sides
  --image png|webp        atlas image format (default png)
  --quality <1-100>       webp quality (default 90; 100 = lossless)
  --res-path <res://…>    Godot: folder of the atlases inside the Godot project (default res://)
  --ppu <n>               Unity: pixels per unit (default 100)
  --loop <a,b>            slots that loop / --once <a,b> slots that play once
                          (default: the manifest's "loop", else meta.json "loop", else project.yaml animSlots[].loop, else loop)
  --project-yaml <file>   where to read animSlots (default: <root>/project.yaml or the studio registry)
  --force                 re-export items whose pick did not change
  --dry-run               list what would be exported`;

const { values: o } = parseArgs({
  options: {
    project: { type: "string" }, manifest: { type: "string" }, url: { type: "string" },
    engine: { type: "string" }, out: { type: "string" }, group: { type: "string", default: "entity" },
    "max-size": { type: "string", default: "4096" }, padding: { type: "string", default: "2" }, "no-trim": { type: "boolean" },
    scale: { type: "string", default: "1" }, pot: { type: "boolean" }, image: { type: "string", default: "png" }, quality: { type: "string", default: "90" },
    "res-path": { type: "string", default: "res://" }, ppu: { type: "string", default: "100" },
    loop: { type: "string" }, once: { type: "string" }, "project-yaml": { type: "string" },
    force: { type: "boolean" }, "dry-run": { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});
const die = (m) => { console.error(`export-approved: ${m}`); process.exit(1); };
if (o.help) { console.log(HELP); process.exit(0); }
const ENGINE = o.engine === "pixi" ? "phaser" : o.engine;
if (!["phaser", "godot", "unity", "grid"].includes(ENGINE)) die("--engine phaser | pixi | godot | unity | grid");
if (!o.out) die("--out <dir> is required");
if (!["entity", "slot"].includes(o.group)) die("--group entity | slot");

let packLib;
try { packLib = await import("../lib/pack.ts"); }
catch (e) {
  if (e.code === "ERR_UNKNOWN_FILE_EXTENSION") die("this Node cannot load TypeScript: use Node 22.18+ or run `node --experimental-strip-types export-approved.mjs …`");
  throw e;
}
const { DoesNotFit, exportSheet, readMeta } = packLib;

async function manifest() {
  if (o.manifest) return JSON.parse(o.manifest === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(o.manifest, "utf8"));
  if (o.url) { const r = await fetch(o.url); if (!r.ok) die(`${o.url}: HTTP ${r.status}`); return r.json(); }
  if (o.project) {
    const local = path.join(STUDIO, "packages/cli/bin/assetcrew");
    const [bin, pre] = fs.existsSync(local) ? [process.execPath, [local]] : ["assetcrew", []];
    const r = spawnSync(bin, [...pre, "approved", "--json", "--type", "anim", "--project", o.project], { encoding: "utf8", maxBuffer: 64 << 20 });
    if (r.status !== 0) die(`assetcrew approved failed: ${r.stderr || r.error?.message}`);
    return JSON.parse(r.stdout);
  }
  die("pass --project <id>, --manifest <file|-> or --url <…/approved>");
}

/** slot id -> loop, from the project's kinds (project data, never hard-coded here). */
function slotLoops(m) {
  const files = [o["project-yaml"], m.root && path.join(m.root, "project.yaml"),
    path.join(process.env.ASSETCREW_DATA || path.join(STUDIO, ".data"), "projects", m.project ?? "", "project.yaml")].filter(Boolean);
  const file = files.find((f) => fs.existsSync(f));
  if (!file) return null;
  let YAML;
  try { YAML = createRequire(path.join(STUDIO, "apps/server/package.json"))("yaml"); } catch { return null; }
  const cfg = YAML.parse(fs.readFileSync(file, "utf8"));
  const loops = new Map();
  for (const k of cfg?.kinds ?? []) for (const s of k.animSlots ?? []) loops.set(`${k.id}/${s.id}`, !!s.loop);
  return loops;
}

const list = (s) => new Set((s ?? "").split(",").map((x) => x.trim()).filter(Boolean));
const LOOP = list(o.loop), ONCE = list(o.once);

const m = await manifest();
const items = (m.items ?? []).filter((it) => it.type === "anim");
const skipped = items.filter((it) => !["frames", "image"].includes(it.media));
const missing = items.filter((it) => it.missing?.length);
if (missing.length) {
  for (const it of missing) console.error(`missing files for ${it.id}/${it.slot} (${it.pick}): ${it.missing.slice(0, 3).join(", ")}${it.missing.length > 3 ? " …" : ""}`);
  die("the approved pick of these items has files the studio cannot find; fix them in the studio, nothing was exported");
}
const loops = slotLoops(m);
const anims = items.filter((it) => !skipped.includes(it)).map((it) => {
  const meta = readMeta(path.dirname(it.files[0]));
  const loop = LOOP.has(it.slot) ? true : ONCE.has(it.slot) ? false : it.loop ?? meta.loop ?? loops?.get(`${it.kind}/${it.slot}`) ?? true;
  return { it, anim: { name: it.slot, frames: it.files, fps: it.fps ?? meta.fps ?? 12, loop, anchor: it.anchor ?? meta.anchor } };
});

// approved before, then their files changed: they are out until the person approves again
for (const x of (m.changed ?? []).filter((x) => x.type === "anim")) console.log(`waiting for review again: ${x.id}/${x.slot}${x.pick ? ` ${x.pick}` : ""} (${{ content: "files were overwritten", playback: "playback settings changed" }[x.why] ?? "files were added or removed"})`);

const groups = new Map();
for (const a of anims) {
  const key = o.group === "entity" ? a.it.id : `${a.it.id}_${a.it.slot}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(a);
}

const recordFile = path.join(o.out, "imported.json");
const record = fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")) : {};
// Every file an export wrote here, as far as the record knows: `unused` (a plain list next to the "anim:" entries, so scripts that
// read those are not affected) holds the names whose entry moved on to other files, until the files are gone.
const outsOf = (rec) => Object.entries(rec).flatMap(([k, r]) => (k.startsWith("anim:") && Array.isArray(r?.out) ? r.out : []));
const written = new Set([...(Array.isArray(record.unused) ? record.unused : []), ...outsOf(record)].filter((f) => typeof f === "string"));
/** The file itself: on a disk that ignores case, Ada.png and ada.png are one file. */
const onDisk = (f) => { try { const s = fs.statSync(path.join(o.out, f), { bigint: true }); return s.isFile() ? `${s.dev}:${s.ino}` : null; } catch { return null; } };
function unusedFiles(rec = record) {
  const names = new Set(outsOf(rec)), used = new Set([...names].map(onDisk));
  return [...written].filter((f) => { const id = names.has(f) ? null : onDisk(f); return id && !used.has(id); }).sort();
}
function saveRecord() {
  const unused = unusedFiles();
  if (unused.length) record.unused = unused; else delete record.unused;
  fs.mkdirSync(o.out, { recursive: true }); fs.writeFileSync(recordFile, JSON.stringify(record, null, 1) + "\n");
}
const itemKey = (it) => `anim:${it.id}/${it.slot}`;
const opts = { engine: ENGINE, outDir: o.out, maxSize: Number(o["max-size"]), padding: Number(o.padding), trim: !o["no-trim"],
  scale: Number(o.scale), pot: !!o.pot, image: o.image === "webp" ? "webp" : "png", quality: Number(o.quality), resPath: o["res-path"], pixelsPerUnit: Number(o.ppu) };

/** The same version, engine and approved content as in the last export (`rev` changes when a version is approved again with other files), and its files are still there. */
const sameAsBefore = ({ it }) => { const r = record[itemKey(it)]; return r?.pick === it.pick && r.engine === ENGINE && (it.rev === undefined || r.rev === it.rev) && (r.out ?? []).every(onDisk); };
/** Records of animations that are not approved any more but sit in an atlas this group is written to: the atlas has to be made again without them. */
const leftIn = (group) => {
  const ours = new Set(group.flatMap((a) => record[itemKey(a.it)]?.out ?? []));
  return Object.keys(record).filter((k) => k.startsWith("anim:") && !anims.some((a) => itemKey(a.it) === k) && record[k].out?.some((f) => ours.has(f)));
};

console.log(`${m.project}: ${anims.length} approved animations in ${groups.size} atlas${groups.size === 1 ? "" : "es"} → ${o.out} (${o.engine})`);
let done = 0, same = 0;
const planned = []; // --dry-run: [atlas name, its animations]
const tooBig = []; // the rest is exported and recorded all the same
const pack = async (g, name) => { try { return [[g, await exportSheet(g.map((a) => a.anim), { ...opts, name })]]; } catch (e) { if (!(e instanceof DoesNotFit)) throw new Error(`${name}: ${e.message}`); return e; } };
for (const [name, group] of groups) {
  const left = leftIn(group);
  const unchanged = !left.length && group.every(sameAsBefore);
  if (unchanged && !o.force) { same++; continue; }
  const describe = (a) => `${a.it.slot} ${a.it.pick} (${a.anim.frames.length} f, ${a.anim.fps} fps${a.anim.loop ? ", loop" : ""})`;
  if (o["dry-run"]) { console.log(`  ${name}: ${group.map(describe).join(", ")}`); planned.push([name, group]); continue; }
  const out = [];
  const add = (a, r) => { if (r instanceof Error) tooBig.push({ a, why: r.message }); else out.push(...r); };
  try {
    const all = await pack(group, name);
    if (!(all instanceof Error)) out.push(...all);
    else if (group.length < 2) add(group[0], all);
    else {
      console.log(`  ${name}: too big for one ${opts.maxSize} px atlas, one atlas per slot`);
      for (const a of group) add(a, await pack([a], `${name}_${a.it.slot}`));
    }
  } catch (e) { saveRecord(); die(e.message); } // a frame that cannot be read: what was written before it stays recorded
  for (const [g, r] of out) {
    for (const a of g) record[itemKey(a.it)] = { pick: a.it.pick, ...(a.it.rev ? { rev: a.it.rev } : {}), engine: ENGINE, out: r.files.map((f) => path.relative(o.out, f).split(path.sep).join("/")), at: new Date().toISOString() };
    for (const a of g) for (const f of record[itemKey(a.it)].out) written.add(f);
    console.log(`  ${path.basename(r.image)} ${r.width}×${r.height}, ${r.frames} frames + ${path.basename(r.data)}`);
  }
  const wrote = new Set(out.flatMap(([, r]) => r.files.map((f) => path.relative(o.out, f).split(path.sep).join("/"))));
  // an atlas was written over: what an earlier run had put into it, and is not in it now, has to be exported again
  const inIt = new Set(out.flatMap(([g]) => g.map((a) => itemKey(a.it))));
  for (const [k, r] of Object.entries(record)) if (!inIt.has(k) && !left.includes(k) && r.out?.some((f) => wrote.has(f))) delete record[k];
  for (const k of left.filter((k) => record[k].out.some((f) => wrote.has(f)))) {
    delete record[k];
    console.log(`  ${name}: made again without ${k.slice(5)} (not approved any more)`);
  }
  if (!out.length) continue;
  console.log(`    ${out.flatMap(([g]) => g).map(describe).join(", ")}`);
  done++;
}
const gone = Object.keys(record).filter((k) => k.startsWith("anim:") && !anims.some((a) => itemKey(a.it) === k));
if (!o["dry-run"]) saveRecord();
console.log(`${done} exported, ${same} unchanged${skipped.length ? `, ${skipped.length} not frames (${skipped.map((it) => `${it.id}/${it.slot}: ${it.media}`).join(", ")}) skipped` : ""}.`);
if (gone.length) console.log(`no longer approved (files left in place, remove them from the game if wanted): ${gone.join(", ")}`);
const unused = unusedFiles();
if (unused.length) console.log(`no longer used, left in place (an earlier export wrote them; delete them once the game does not load them): ${unused.join(", ")}`);
if (planned.length) {
  // Which atlases are too big is only known after packing: an old file counts as used while one of them may still get its name,
  // and the entry of an animation that is not planned goes only when its atlas is written over in both cases.
  const data = { phaser: ".json", godot: ".tres", unity: ".unity.json", grid: ".grid.json" }[ENGINE];
  const after = { ...record }, filesOf = (n) => [`${n}.${opts.image}`, n + data];
  const again = new Set(planned.flatMap(([, group]) => group.map((a) => itemKey(a.it))));
  for (const [name, group] of planned) {
    const split = group.length > 1 ? group.map((a) => `${name}_${a.it.slot}`) : [name];
    for (const [k, r] of Object.entries(record)) if (!again.has(k) && [[name], split].every((names) => names.flatMap(filesOf).some((f) => r.out?.includes(f)))) delete after[k];
    group.forEach((a, i) => { after[itemKey(a.it)] = { out: [...new Set([name, split[i]])].flatMap(filesOf) }; });
  }
  const next = unusedFiles(after).filter((f) => !unused.includes(f));
  if (next.length) console.log(`no longer used after this export (if every animation fits; it leaves them in place): ${next.join(", ")}`);
  if (written.size) console.log("A dry run packs nothing, so it cannot tell which atlases are too big and get split, or which animations are too big on their own: those are left out and keep their old files. The export lists every file that is no longer used at its end.");
}
const notApproved = Object.entries(m.notApproved ?? {}).filter(([t]) => t === "anim").map(([, n]) => n)[0];
if (notApproved) console.log(`${notApproved} animation slot(s) are not approved yet and were not exported.`);
if (tooBig.length) {
  console.error(`\nnot exported, too big for a ${opts.maxSize} px atlas on their own:`);
  for (const { a, why } of tooBig) console.error(`  ${a.it.id}/${a.it.slot} ${a.it.pick}: ${why}${record[itemKey(a.it)] ? ` (the game still has ${record[itemKey(a.it)].pick})` : ""}`);
  console.error("Run it again with a larger --max-size (most phones and browsers take 4096, many 8192) or a smaller --scale. Everything else was exported.");
  process.exitCode = 1;
}
