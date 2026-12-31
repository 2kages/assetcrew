import fs from "node:fs";
import path from "node:path";
import type {
  AnimSlot, AnimSlotDef, AudioItem, ConceptRound, DesignSystem, EntityDetail, EntitySummary, KindDef, MapItem, Names, OrgDomain, OrgFields, Overview, ProjectInfo, RedoInfo, RedoItem, ReviewState, ReviewTarget, StaleApproval, StudioEvent, UiComponent, UiKit, VersionInfo,
} from "../../../packages/schema/src/index.ts";
import { nativeAdapter } from "./adapters/native.ts";
import { resolveProjectFile } from "./files.ts";
import type { AdapterFactory, RawSummary, StorageAdapter } from "./adapters/types.ts";
import type { ProjectConfig } from "./config.ts";
import { cachedBudget } from "./budget.ts";
import { buildDesign, type DesignResult } from "./design.ts";
import { Overlay, type EditRec, type EntityOv, type OverlayData } from "./overlay.ts";
import { fileRev, firstFile, isOther, revision, seal, shipRev, staleness, type Ship } from "./seal.ts";
import { classify, filesToShip, genTimes, mergeUi, orgConfig, readCatalog, readMeta, readSidecar, type LayerCtx, type Layered, type UiIn } from "./organize.ts";
import { audioPath, audioPickIds, audioVersions, candidatePath, conceptRef, holds, isNamed as named, keepsApproval, keepsState, lookedAt, markNote, newerThan, noteAfter, noteOnly, redoAnswer, refuseUnnamed, refuseUnseen, saveNote, setAside, uiOnScreen, uiSeen, uiVersions, withAddedNote, type Approved, type Decision, type OnScreen, type StatusCall, type Ver } from "../../../packages/schema/src/redo.ts";
import { now, timeFields, worst, isDir } from "./util.ts";

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
const bad = (m: string) => new HttpError(400, m);
/** `"text"` or `{en, vi?}` (strings only) → Names; anything else → undefined. A lone `vi` is used for `en` too. */
const asNames = (v: unknown): Names | undefined => {
  if (typeof v === "string") return v.trim() ? { en: v.trim() } : undefined;
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>; const en = typeof o.en === "string" && o.en.trim() ? o.en.trim() : undefined; const vi = typeof o.vi === "string" && o.vi.trim() ? o.vi.trim() : undefined;
  return en || vi ? { en: (en ?? vi)!, ...(vi ? { vi } : {}) } : undefined;
};
const notFound = (m: string) => new HttpError(404, m);

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/;
const STATES: ReviewState[] = ["missing", "pending", "approved", "redo"];

export { audioPickIds };

/** The version an approval without one stands for: the one chosen in the studio. */
const standsFor = (what: string, was: RedoInfo, pick: string | undefined, note: unknown): string => {
  const no = refuseUnnamed(what, was, pick, note); if (no) throw new HttpError(409, no);
  return pick!;
};

/**
 * Write a review decision into an overlay entry. Approving closes the open note (the redo it asked for is done) unless the
 * same call sends a new one. Returns the event detail: the note given, the one closed (the history keeps both) and the version sent back.
 * `about`: the version that is approved; for a redo, the version sent back and everything that exists now. Absent for items without versions.
 */
function decide(o: Decision, state: ReviewState, note: string | undefined, was: { state: ReviewState; note?: string } & RedoInfo, about?: string | (() => { on: string; explicit: boolean; seen: string[] })): { note?: string; closedNote?: string; version?: string } {
  // saving a note sends the state the client shows: `pending` on an answered item, `redo` on an open one. Neither is a new request.
  const same = state === "pending" ? !!was.answeredBy : state === "redo" && was.state === "redo" && o.redoOn !== undefined;
  const on = state === "redo" && typeof about === "function" ? about() : undefined;
  const text = same ? was.note : noteAfter(state, was, on?.on ?? (typeof about === "string" ? about : undefined));
  const closed = state === "approved" && was.state !== "approved" && was.note && was.note !== (note ?? text) ? was.note : undefined; // approved already: the note was no request
  if (!same || on?.explicit) {
    o.state = state; delete o.redoOn; delete o.redoSeen; delete o.noteFor; delete o.ok; delete o.approvedNote;
    if (on) { o.redoOn = on.on; o.redoSeen = on.seen; }
  }
  if (note !== undefined) { o.note = note; if (same && !on?.explicit) markNote(o, was); } else if ((text ?? "") !== (was.note ?? "") || (o.note !== undefined && o.note !== text)) o.note = text; // "" also hides a note that comes from the adapter
  return { ...(note ? { note } : {}), ...(closed ? { closedNote: closed } : {}), ...(state === "redo" && o.redoOn ? { version: o.redoOn } : {}) };
}
/** Rounds and sound versions with their first file. */
const roundVers = (rounds: ConceptRound[]): Ver[] => rounds.map((r) => ({ id: r.id, file: r.options[0]?.path }));
const audioVers = (a: Pick<AudioItem, "takes">): Ver[] => { const ids = audioPickIds(a); const takes = a.takes.filter((t) => !t.id.startsWith("build:")); return audioVersions(a).map((v) => ({ ...v, file: takes[ids.findIndex((x) => holds(v.id, x))]?.path })); };
/** A stored concept pick as a version id ("r1/A"). */
const conceptPickRef = (p: { round: number; key: string; roundId?: string } | null | undefined) => (p ? `${p.roundId ?? `r${p.round}`}/${p.key}` : undefined);
/** The version a redo is about: the one the client names (`resolve` checks it), else `pick` (the one that answered the last request, the new one beside an approved one, or the chosen one), else the newest. */
function sentBack(version: unknown, resolve: (v: string) => string | undefined, pick: string | undefined, seen: string[], newest: string | undefined) {
  if (version === undefined || version === null || version === "") return { on: pick ?? newest ?? "", explicit: false, seen };
  const on = resolve(String(version)); if (!on) throw bad(`unknown version ${version}`);
  return { on, explicit: true, seen };
}

const levelRank = (l: number | string | undefined) => (typeof l === "number" ? l : 100);
/** Family order: numeric levels ascending, then named branches alphabetically, ties by id. */
const byLevel = (a: EntitySummary, b: EntitySummary) =>
  levelRank(a.level) - levelRank(b.level) || String(a.level ?? "").localeCompare(String(b.level ?? "")) || a.id.localeCompare(b.id);

/** Finds the adapter for `project.yaml` `adapter:`. Core has `native`; plugins add others (PluginHost.adapter). */
export type AdapterLookup = (name: string) => AdapterFactory | undefined;
export const coreAdapters: AdapterLookup = (name) => (name === "native" ? nativeAdapter : undefined);
export class UnknownAdapterError extends Error {}

export class Studio {
  adapter: StorageAdapter;
  factory: AdapterFactory;
  overlay: Overlay;
  constructor(public cfg: ProjectConfig, adapters: AdapterLookup = coreAdapters) {
    const make = coreAdapters(cfg.adapter) ?? adapters(cfg.adapter);
    if (!make) throw new UnknownAdapterError(`project ${cfg.id}: unknown adapter "${cfg.adapter}" (no running plugin adds it)`);
    /** the factory this studio was built with: a plugin reload replaces it, and the project is rebuilt */
    this.factory = make;
    this.adapter = make(cfg);
    this.overlay = new Overlay(cfg.dataDir, [], cfg.file ? path.join(path.dirname(cfg.file), "overlay.seed.json") : undefined);
    this.overlay.onEvent((e) => this.emitExternal(e));
    // an older studio stored a picked concept without a state: it meant approved
    for (const { concept: c } of Object.values(this.overlay.data.entities)) if (c?.pick && c.state === undefined) c.state = "approved";
  }
  private bus = new Set<(e: StudioEvent) => void>();
  /** Set by the file watcher: called with the id of every entity whose detail is read, so its state files get watched. */
  onOpen?: (id: string) => void;
  subscribe(fn: (e: StudioEvent) => void) { this.bus.add(fn); return () => { this.bus.delete(fn); }; }
  emitExternal(e: StudioEvent) { this.recheck(); for (const f of this.bus) f(e); }
  kind(id: string): (KindDef) | undefined { return this.cfg.kinds.find((k) => k.id === id); }
  private url(rel: string) { return `/files/${this.cfg.id}/${rel.split("/").map(encodeURIComponent).join("/")}`; }

  /** Kind id that carries the maps / ui page items (first kind declaring that `page`). */
  private pageKind(page: "maps" | "ui"): string | undefined { return this.cfg.kinds.find((k) => k.page === page)?.id; }

  /** Studio path of a `/files/<project>/…` URL. */
  relOf(url: string): string {
    const prefix = `/files/${this.cfg.id}/`;
    if (!url.startsWith(prefix)) return url;
    const rel = url.slice(prefix.length).split("?")[0];
    try { return rel.split("/").map(decodeURIComponent).join("/"); } catch { return rel; } // an adapter that does not encode its URLs
  }

  // ---- what an approval covers -------------------------------------------
  private checked = new WeakMap<Approved, Map<string, { at: number; stale?: StaleApproval }>>();
  /** Look at the files of every approval again (lists check them at most once a second). */
  recheck() { this.checked = new WeakMap(); this.gameRead = undefined; }
  /** `of`: what the answer is about, for an approval that more than one item could read. */
  private stale(ok: Approved, ship: () => Ship | undefined, of = ""): StaleApproval | undefined {
    const known = this.checked.get(ok) ?? new Map<string, { at: number; stale?: StaleApproval }>(); this.checked.set(ok, known);
    const hit = known.get(of); if (hit && Date.now() - hit.at < 1000) return hit.stale;
    const now = ship(); const stale = now && staleness(this.cfg, ok, now); // the whole version is gone: still approved, the manifest lists it as missing
    known.set(of, { at: Date.now(), stale }); return stale;
  }
  private gameRead?: { at: number; found: boolean };
  /** The game's own files can be read. An empty folder (a mount point without its drive) looks like a game whose files are all gone: nothing is recorded from it. */
  private hasGame(): boolean {
    if (this.gameRead && Date.now() - this.gameRead.at < 1000) return this.gameRead.found;
    const a = this.adapter; const some = (list: () => unknown[]) => { try { return list().length > 0; } catch { return false; } };
    const found = isDir(this.cfg.root) && (some(() => a.entities()) || some(() => a.audio()) || some(() => a.ui().components) || some(() => a.maps()));
    this.gameRead = { at: Date.now(), found }; return found;
  }
  private adopting?: "scan" | "queued"; private keeps = false;
  /** An approval without a record of its files (a seed, an overlay of an older studio): what is there the first time they are seen is what was approved. */
  private adopt(o: Decision, ship: Ship | undefined) {
    if (!ship?.paths.length || !this.hasGame()) return; // none to be seen (the game folder is not there yet)
    o.ok = seal(this.cfg, ship); this.keepAdopted();
  }
  private keepAdopted() {
    if (!this.keeps || this.adopting) return;
    this.adopting = "queued"; // after the running call, which may still undo what it changed
    queueMicrotask(() => { this.adopting = undefined; try { this.overlay.save(); } catch (e) { console.error(`[studio] ${this.cfg.id}: overlay not saved:`, e); } });
  }
  /** Looked at, and still the same version: one whose content is another now waits as new. A record that has no content yet gets what is there. */
  private stillSeen(ok: Approved, all: Ver[]): string[] {
    const as = ok.seenAs ?? {}; const blank = this.keeps ? all.filter((v) => v.file && !as[v.id] && ok.seen!.includes(v.id)) : [];
    if (blank.length) { for (const v of blank) as[v.id] = firstFile(this.cfg, v.file!); ok.seenAs = as; this.keepAdopted(); }
    const other = all.filter((v) => v.file && as[v.id] && isOther(this.cfg, as, v.id, v.file)).flatMap((v) => [v.id, ...(v.also ?? [])]);
    return other.length ? ok.seen!.filter((x) => !other.includes(x)) : ok.seen!;
  }
  /** The version made since the approval that nobody has looked at. An approval without a record of what there was: what is found together with the approved one was looked at (without it, the game folder may be on another branch or away). */
  private newer(o: Decision | undefined, versions: () => Ver[], pick: string | undefined, ids?: () => string[]): { newer?: string } {
    if (o?.state !== "approved" || !o.ok) return {};
    const all = versions();
    if (!o.ok.seen) { if (this.hasGame() && (ids || (pick && all.some((v) => holds(v.id, pick))))) { o.ok.seen = ids?.() ?? all.map((v) => v.id); this.stillSeen(o.ok, all); this.keepAdopted(); } return {}; }
    const newer = newerThan(this.stillSeen(o.ok, all), all, pick); return newer ? { newer } : {};
  }
  /**
   * Record the files, the versions and the pick of every approval that has none, and save it, so later changes are noticed. The server
   * calls it when it opens a project; the CLI only reads and never writes the overlay.
   */
  adoptApprovals() {
    this.keeps = true; const { entities, audio, ui, maps } = this.overlay.data;
    const bare = (o: Decision | undefined) => o?.state === "approved" && !o.ok; const old = (o: Decision | undefined) => o?.state === "approved" && !o.ok?.seen;
    const mapsOv = Object.values(maps ?? {});
    const open = () => mapsOv.some(bare) || Object.values(entities).some((e) => old(e.concept) || Object.values(e.slots ?? {}).some(old)) || Object.values(audio.items).some(old) || Object.values(ui ?? {}).some(old);
    if (!open() || !this.hasGame()) return;
    const was = JSON.stringify(this.overlay.data); this.adopting = "scan";
    try {
      const all = this.rawAll(); for (const r of all) if (entities[r.id]) this.read(r.id, all);
      this.audioBase(); this.ui(); this.maps(); // adopt what they show
      // the game can be read, so what is still without a record has no files: whatever is written there later was never seen
      const none = (o: ({ pick?: unknown } & Decision) | undefined, versions: boolean) => { if (!o || !bare(o)) return; if (versions && !o.pick) o.state = "pending"; else o.ok = { files: {} }; };
      for (const e of Object.values(entities)) { none(e.concept, true); for (const o of Object.values(e.slots ?? {})) none(o, true); }
      for (const o of Object.values(audio.items)) none(o, true);
      for (const o of [...Object.values(ui ?? {}), ...mapsOv]) none(o, false);
      if (JSON.stringify(this.overlay.data) !== was) this.overlay.save();
    } catch (e) { console.error(`[studio] ${this.cfg.id}: the files of older approvals are not recorded yet:`, e); } // a game that cannot be read now must not stop the server
    finally { this.adopting = undefined; }
  }
  /** What the disk holds now, not what the last scan found: an approval is compared with it. */
  /** The catalog file changed: read it again now. */
  catalogChanged() { this.catalogCache = undefined; }
  rescan() { this.adapter.changed?.(""); this.catalogCache = undefined; this.recheck(); }
  /** Seal what is approved, unless it is not what the page showed. Sealed first: a file written in between then has another revision. */
  private sealShown(what: string, b: StatusCall, ship: Ship, now: () => OnScreen, versions: Ver[], ids = versions.map((v) => v.id)): Approved {
    const ok = seal(this.cfg, ship); const no = refuseUnseen(what, b, now()); if (no) throw new HttpError(no.status, no.error);
    const seen = lookedAt(ids, b.seen); return { ...ok, seen, seenAs: Object.fromEntries(versions.filter((v) => v.file && seen.includes(v.id)).map((v) => [v.id, firstFile(this.cfg, v.file!)])) };
  }
  /** A media URL that changes when its file is overwritten, so an open page does not keep the old picture. */
  private fresh(url: string): string;
  private fresh(url: string | undefined): string | undefined;
  private fresh(url: string | undefined) { const v = url && !/[?&]v=/.test(url) && fileRev(this.cfg, this.relOf(url)); return v ? `${url}${url!.includes("?") ? "&" : "?"}v=${v}` : url; }
  private shownVersion(v: VersionInfo): VersionInfo {
    const ship = this.slotShip([v], v.id)!;
    return { ...v, files: ship.paths, rev: shipRev(this.cfg, ship), media: { ...v.media, urls: v.media.urls.map((u) => this.fresh(u)) } };
  }
  /**
   * A request about another version leaves the approval alone. Called before `decide`, which ends it; the result puts it back.
   * An approval that came from the game's own data has no record yet: its files are sealed now.
   */
  private keepApproval(o: Decision, state: unknown, was: { state: ReviewState; note?: string } & RedoInfo, pick: string | undefined, ship: () => Ship | undefined): () => boolean {
    const still = state === "redo" && !!pick && (was.state === "approved" || was.stillApproved === pick);
    const now = still && !o.ok ? ship() : undefined; const ok = still ? o.ok ?? (now && seal(this.cfg, now)) : undefined;
    return () => { if (!ok || o.state !== "redo") return false; if (keepsApproval(o.redoOn, pick)) { const note = setAside(was, o.note); o.ok = ok; if (note !== undefined) o.approvedNote = note; return true; } delete o.ok; return false; };
  }
  /** The approved version under a request for another one, or why it does not count any more. A version that is gone stays, as for any approval: the manifest lists it under `missing`. */
  private still(o: Decision | undefined, pick: string | undefined, ship: () => Ship | undefined, of?: string): { stillApproved?: string; approvedNote?: string; stale?: StaleApproval } {
    if (o?.state !== "redo" || !o.ok || !keepsApproval(o.redoOn, pick)) return {};
    const stale = this.stale(o.ok, ship, of); return stale ? { stale } : { stillApproved: pick, ...(o.approvedNote !== undefined ? { approvedNote: o.approvedNote } : {}) };
  }
  /** What the note beside an approval is about: the new version, with the remark on the approved one set aside. That remark is the note again when the new version is gone. */
  private noteOn(o: Decision | undefined, newer: string | undefined): { note?: string; noteFor?: string; approvedNote?: string } {
    if (o?.state !== "approved" || !o.ok || o.approvedNote === undefined) return {};
    return newer ? { noteFor: o.noteFor, approvedNote: o.approvedNote } : { note: o.approvedNote };
  }
  /** How a stored decision reads now: a redo that was answered, an approval whose files changed and one with a newer version nobody has looked at are all `pending`. No `state`: as stored. */
  private standing(o: Decision | undefined, versions: () => Ver[], ship: () => Ship | undefined, of?: string, pick?: string): RedoInfo & { state?: ReviewState; note?: string } {
    const re = { ...redoAnswer(o, versions), ...this.still(o, pick, ship, of) }; if (re.answeredBy) return { ...re, state: "pending" };
    if (o?.state === "approved" && !o.ok) this.adopt(o, ship());
    const stale = o?.state === "approved" && o.ok ? this.stale(o.ok, ship, of) : undefined;
    const found = this.newer(o, versions, pick); const isNew = { ...found, ...this.noteOn(o, found.newer) }; if (stale) return { ...isNew, stale, state: "pending" };
    return isNew.newer ? { ...isNew, ...(pick ? { stillApproved: pick } : {}), state: "pending" } : { ...re, ...isNew };
  }
  private slotVers(versions: VersionInfo[]): Ver[] { return versions.map((v) => ({ id: v.id, ...(v.media.urls[0] ? { file: this.relOf(v.media.urls[0]) } : {}) })); }
  private slotShip(versions: VersionInfo[], pick: string | undefined): Ship | undefined {
    const m = versions.find((v) => v.id === pick)?.media;
    return m && { paths: [...new Set(m.urls.map((u) => this.relOf(u)))], play: JSON.stringify([m.fps ?? null, m.anchor ?? null, m.clip ?? null, m.loop ?? null]) };
  }
  private conceptShip(rounds: ConceptRound[], p: { round: number; key: string; roundId?: string } | null | undefined): Ship | undefined {
    const o = p && rounds.find((r) => (p.roundId ? r.id === p.roundId : r.round === p.round))?.options.find((x) => x.key === p.key);
    return o ? { paths: [o.path] } : undefined;
  }
  private uiStanding(c: UiComponent, o: Decision | undefined): RedoInfo & { state?: ReviewState; note?: string } {
    // read from the stored pick: with one candidate left the item has no `pick` of its own, and its files are still the approved ones
    const kept = o?.state === "redo" && o.ok ? c.pick ?? this.uiPick(c.id) : undefined; const has = (v: UiComponent["variants"][number]) => (c.candidates ? v.candidate === kept : v.path in o!.ok!.files);
    // without candidates every file ships, so every file is checked: one that was added is not approved
    const left = kept && c.variants.some(has) ? c.variants.filter((v) => !c.candidates || has(v)).map((v) => v.path) : [];
    const still = !kept || !keepsApproval(o!.redoOn, kept) ? {} : left.length ? this.still(o, kept, () => ({ paths: left }), left.join("\n")) : { stale: { why: "gone" as const, files: Object.keys(o!.ok!.files) } };
    const re = { ...redoAnswer(o, () => uiVersions(c)), ...still }; if (re.answeredBy) return { ...re, state: "pending" };
    if (c.state !== "approved") return re;
    const ship = filesToShip(c)?.map((v) => v.path); const pick = this.uiPick(c.id);
    const gone = !!pick && c.pick !== pick && !c.variants.some((v) => v.candidate === pick);
    if (o?.state === "approved" && !o.ok && ship && !gone) this.adopt(o, { paths: ship });
    const stale = o?.ok && ship ? this.stale(o.ok, () => ({ paths: ship }), ship.join("\n")) : undefined;
    const found: { newer?: string } = o?.ok && ship && (!gone || o.ok.seen) ? this.newer(o, () => uiVersions(c), c.pick ?? pick, () => uiSeen(c)) : {}; const isNew = { ...found, ...this.noteOn(o, found.newer) };
    if (o?.ok && ship && !stale) return isNew.newer && c.pick ? { ...isNew, stillApproved: c.pick, state: "pending" } : { ...re, ...isNew };
    if (gone) return { ...isNew, stale: { why: "gone", files: Object.keys(o?.ok?.files ?? {}) }, state: "pending" };
    if (stale) return { ...isNew, stale, state: "pending" };
    if (ship) return re;
    // candidates and no pick: they joined after the approval, or the item never had one of its own (every member was approved)
    return { state: "pending", ...(o ? { stale: { why: "files" as const, files: o.ok ? c.variants.map((v) => v.path).filter((p) => !(p in o.ok!.files)) : [] } } : {}) };
  }

  // ---- project -----------------------------------------------------------
  info(): ProjectInfo {
    const counts: Record<string, number> = {};
    for (const s of this.summaries({ archived: "no" })) counts[s.kind] = (counts[s.kind] ?? 0) + 1;
    for (const a of this.audio().filter((a) => !a.archived)) counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    const mk = this.pageKind("maps"), uk = this.pageKind("ui");
    if (mk) counts[mk] = this.adapter.maps().length;
    if (uk) counts[uk] = this.ui().components.filter((c) => !c.archived).length;
    const { adapterConfig: _a, dataDir: _d, skills: _s, file: _f, kinds, ...rest } = this.cfg;
    return { ...rest, kinds: kinds.map(({ match: _m, ...k }) => k), counts };
  }

  // ---- entities ----------------------------------------------------------
  rawAll(): RawSummary[] {
    const base = this.adapter.entities();
    const ids = new Set(base.map((b) => b.id));
    const added: RawSummary[] = Object.values(this.overlay.data.added).filter((a) => !ids.has(a.id)).map((a) => {
      const k = this.kind(a.kind);
      return { id: a.id, kind: a.kind, names: a.names, group: a.group, level: a.level, upgradeOf: a.upgradeOf, parent: a.parent, path: `~overlay/${a.id}`,
        stages: Object.fromEntries((k?.stages ?? ["concept"]).map((s) => [s, "missing" as ReviewState])),
        slotStates: Object.fromEntries((k?.animSlots ?? []).map((s) => [s.id, "missing" as ReviewState])) };
    });
    return [...base, ...added];
  }

  /** Versions of a slot / rounds of a concept, oldest first: files, then studio edits. Read only for items that were sent back or approved. */
  private slotVersions(id: string, sid: string, detail = () => this.adapter.detail(id)): VersionInfo[] {
    return [...(detail()?.slots.find((s) => s.id === sid)?.versions ?? []), ...this.editVersions(id, sid)];
  }
  private conceptRounds(id: string): ConceptRound[] {
    return [...(this.adapter.detail(id)?.concept.rounds ?? []), ...this.editRounds(id)];
  }
  private edits(id: string, target: string): EditRec[] { return (this.overlay.data.entities[id]?.edits ?? []).filter((e) => e.target === target); }
  private editRounds(id: string): ConceptRound[] {
    return this.edits(id, "concept").map((e) => ({ id: `edit-${e.round}`, round: e.round!, options: [{ key: e.key!, url: this.url(`~overlay/${e.file}`), path: `~overlay/${e.file}`, model: "edit" }],
      model: "edit", note: e.note, time: e.time, path: `~overlay/${e.file}` }));
  }
  private editVersions(id: string, sid: string): VersionInfo[] {
    return this.edits(id, `slot:${sid}`).map((e) => {
      const frames = e.files && e.files.length > 1 ? e.files : undefined;
      return { id: e.key!, model: "edit", note: e.note, time: e.time,
        media: { type: frames ? "frames" : "image", urls: (frames ?? [e.file]).map((f) => this.url(`~overlay/${f}`)), ...(e.fps ? { fps: e.fps } : {}), ...(e.anchor ? { anchor: e.anchor } : {}), ...(typeof e.loop === "boolean" ? { loop: e.loop } : {}) },
        path: `~overlay/${frames ? path.posix.dirname(e.file) : e.file}` };
    });
  }

  /** Slot states with the overlay merged in. `newer` collects the slots where a new version stands beside an approved one. */
  private slotStates(raw: RawSummary, newer: string[] = []): Record<string, ReviewState> {
    const ov = this.overlay.data.entities[raw.id] ?? {};
    const states: Record<string, ReviewState> = { ...raw.slotStates };
    for (const r of ov.removedSlots ?? []) delete states[r];
    for (const c of ov.customSlots ?? []) states[c.id] ??= "missing";
    let d: { it?: EntityDetail } | undefined; const detail = () => (d ??= { it: this.adapter.detail(raw.id) }).it; // read once for all slots
    for (const [sid, o] of Object.entries(ov.slots ?? {})) if (sid in states) { const at = this.standing(o, () => this.slotVers(this.slotVersions(raw.id, sid, detail)), () => this.slotShip(this.slotVersions(raw.id, sid, detail), o.pick), undefined, o.pick); if (at.newer) newer.push(`slot:${sid}`); states[sid] = at.state ?? o.state ?? (o.pick && states[sid] === "missing" ? "pending" : states[sid]); }
    for (const e of ov.edits ?? []) if (e.target.startsWith("slot:") && states[e.target.slice(5)] === "missing") states[e.target.slice(5)] = "pending";
    return states;
  }

  private applyOverlay(raw: RawSummary): EntitySummary {
    const ov = this.overlay.data.entities[raw.id] ?? {};
    const { slotStates: _slots, ...s } = raw;
    const stages = { ...s.stages }; const newer: string[] = [];
    if ("concept" in stages) {
      const c = ov.concept;
      const at = this.standing(c, () => roundVers(this.conceptRounds(raw.id)), () => this.conceptShip(this.conceptRounds(raw.id), c?.pick), undefined, conceptPickRef(c?.pick)); if (at.newer) newer.push("concept");
      stages.concept = at.state ?? c?.state ?? (c && c.pick !== undefined ? (c.pick ? "approved" : "pending") : stages.concept);
      if ((ov.edits ?? []).some((e) => e.target === "concept") && stages.concept === "missing") stages.concept = "pending";
    }
    if ("animation" in stages) stages.animation = worst(Object.values(this.slotStates(raw, newer)), "missing");
    const archived = this.overlay.data.archived.includes(raw.id);
    const org = orgFields(classify(s, raw.id, raw.path, this.layerCtx("entity"), undefined, { kind: raw.kind }));
    // studio edits are generations too: they count for "new" and the date filters
    const times = (ov.edits ?? []).length ? timeFields([...(s.times ?? []), s.time, ...(ov.edits ?? []).map((e) => e.time)]) : {};
    return { ...s, ...org, ...times, thumb: this.fresh(this.thumbOf(raw, ov) ?? s.thumb), stages, ...(newer.length ? { newer: newer.sort() } : {}), ...(archived ? { archived: true } : {}) };
  }

  /** S1: thumbnail follows the pick after the overlay is merged (an edit option, or the adapter's image for the picked round/key). */
  private thumbOf(raw: RawSummary, ov: EntityOv): string | undefined {
    const pick = ov.concept?.pick;
    if (pick === undefined) return undefined;
    if (pick) {
      const e = (ov.edits ?? []).find((x) => x.target === "concept" && x.round === pick.round && x.key === pick.key);
      if (e) return this.url(`~overlay/${e.file}`);
    }
    return this.adapter.conceptThumb?.(raw.id, pick);
  }

  /** `state` matches a stage or any single slot; each entity then lists the matching parts in `matches`. */
  summaries(q: { kind?: string; state?: string; archived?: string } = {}): EntitySummary[] {
    const all = this.rawAll();
    const list = all.map((r) => ({ r, s: this.applyOverlay(r) })).filter(({ r, s }) => {
      if (q.kind && s.kind !== q.kind) return false;
      if (q.state && ![...Object.values(s.stages), ...Object.values(this.slotStates(r))].includes(q.state as ReviewState)) return false;
      if (q.archived === "all") return true;
      return q.archived === "true" || q.archived === "yes" ? !!s.archived : !s.archived;
    }).map((x) => x.s);
    return q.state ? list.map((s) => ({ ...s, matches: reviewTargets(this.read(s.id, all)).filter((t) => t.state === q.state) })) : list;
  }

  /**
   * Everything the person sent back, of every type, with the notes: what an agent reads first (`assetcrew redo`). Archived items are left out.
   * An item answered by a newer version waits for the person, not for an agent: `answered` lists those instead.
   */
  redo(answered = false): RedoItem[] {
    const out: RedoItem[] = []; const state = answered ? "pending" : "redo";
    const wanted = (x: { state: ReviewState; answeredBy?: string; archived?: boolean }) => x.state === state && !!x.answeredBy === answered && !x.archived;
    const add = (it: RedoItem) => out.push(JSON.parse(JSON.stringify({ ...it, note: it.note || undefined, path: it.path || undefined }))); // no undefined keys
    for (const e of this.summaries({ state })) for (const m of e.matches ?? []) if (wanted(m)) {
      const [t, sub] = m.target.split(/:(.*)/);
      add({ type: t === "slot" ? "anim" : t === "stage" ? "stage" : "concept", id: e.id, kind: e.kind, slot: sub, version: answered ? m.redoOn : m.version, answeredBy: m.answeredBy, note: m.note, path: m.path });
    }
    for (const a of this.audio()) if (wanted(a)) {
      const version = a.redoOn ?? a.pick ?? audioPickIds(a).at(-1); const show = a.answeredBy ?? version;
      add({ type: "audio", id: a.id, kind: a.kind, version, answeredBy: a.answeredBy, note: a.note, path: (show && audioPath(a, show)) ?? a.path });
    }
    for (const m of this.maps()) if (wanted(m)) add({ type: "map", id: m.id, kind: "map", answeredBy: m.answeredBy, note: m.note, path: m.path });
    const kit = this.ui();
    for (const c of kit.components) if (wanted(c)) {
      const version = c.redoOn ?? c.pick; const show = c.answeredBy ?? version;
      add({ type: "ui", id: c.id, kind: "ui", version, answeredBy: c.answeredBy, note: c.note, path: (show && candidatePath(c, show)) ?? c.path });
    }
    if (!answered) for (const s of kit.design.sections) if (s.state === "redo") add({ type: "design", id: s.id, kind: "design", note: s.note });
    return out;
  }

  /** One entity as a page shows it: every version with its files and revision, which an approval sends back. */
  detail(id: string): EntityDetail {
    this.onOpen?.(id); const d = this.read(id);
    return { ...d, concept: { ...d.concept, rounds: d.concept.rounds.map((r) => ({ ...r, options: r.options.map((o) => ({ ...o, url: this.fresh(o.url), rev: fileRev(this.cfg, o.path) })) })) },
      slots: d.slots.map((s) => ({ ...s, versions: s.versions.map((v) => this.shownVersion(v)) })) };
  }
  /** `detail` without the revisions and without telling the file watcher that the entity is open (for scans over many entities). */
  read(id: string, all = this.rawAll()): EntityDetail {
    const raw = all.find((r) => r.id === id);
    if (!raw) { const child = this.adapter.childDetail?.(id); if (child) return child; throw notFound(`entity ${id}`); } // bullets / skins: read-only detail
    const sum = this.applyOverlay(raw);
    const ov = this.overlay.data.entities[id] ?? {};
    let d = this.adapter.detail(id);
    const kind = this.kind(raw.kind);
    if (!d) { // entity added in the overlay
      d = { ...sum, fields: {}, concept: { state: "missing", rounds: [] }, children: [], family: [],
        slots: (kind?.animSlots ?? []).map((s) => ({ ...s, state: "missing" as ReviewState, versions: [] })) };
    }
    // concept
    const concept = { ...d.concept, rounds: [...d.concept.rounds] };
    if (ov.concept) {
      const c = ov.concept; if (c.state === "approved" && !c.ok && c.pick === undefined && concept.pick) c.pick = { ...concept.pick }; // approved without a pick: what was picked then
      if (ov.concept.pick !== undefined) concept.pick = ov.concept.pick ?? undefined;
      if (ov.concept.note !== undefined) concept.note = ov.concept.note;
    }
    concept.state = sum.stages.concept ?? concept.state;
    concept.rounds.push(...this.editRounds(id));
    const { state: _s, ...info } = this.standing(ov.concept, () => roundVers(concept.rounds), () => this.conceptShip(concept.rounds, ov.concept?.pick), undefined, conceptPickRef(ov.concept?.pick)); // the state is in `sum`
    Object.assign(concept, info);
    // slots
    let slots: AnimSlot[] = d.slots.filter((s) => !(ov.removedSlots ?? []).includes(s.id)).map((s) => ({ ...s }));
    for (const c of ov.customSlots ?? []) if (!slots.some((s) => s.id === c.id)) slots.push({ ...c, custom: true, state: "missing", versions: [] });
    slots = slots.map((s) => {
      const o = ov.slots?.[s.id]; const out = { ...s, versions: [...s.versions, ...this.editVersions(id, s.id)] };
      if (out.versions.length && out.state === "missing") out.state = "pending";
      if (o?.state === "approved" && !o.ok && !o.pick && out.versions.some((v) => v.id === out.pick)) o.pick = out.pick; // approved without a pick: what shipped then
      if (o?.pick) out.pick = o.pick; else if (out.pick) out.defaultPick = true;
      if (o?.state) out.state = o.state; else if (o?.pick && out.state === "missing") out.state = "pending";
      if (o?.note !== undefined) out.note = o.note;
      return Object.assign(out, this.standing(o, () => this.slotVers(out.versions), () => this.slotShip(out.versions, o?.pick), undefined, o?.pick));
    });
    const sumOf = (sid: string) => { const r = all.find((x) => x.id === sid); return r ? this.applyOverlay(r) : undefined; };
    // S4: base members ∪ every entity (base or overlay-added) of the same group, one ordering for all viewpoints. Archived members stay, flagged `archived`.
    const familyIds = new Set([...d.family.map((f) => f.id), ...(sum.group ? all.filter((r) => r.group === sum.group).map((r) => r.id) : [])]);
    const family = ([...familyIds].map(sumOf).filter(Boolean) as EntitySummary[]).sort(byLevel);
    const children = [...d.children, ...all.filter((r) => r.parent === id && !d!.children.some((c) => c.id === r.id)).map((r) => this.applyOverlay(r))];
    return { ...d, ...sum, concept, slots, family, children };
  }

  // ---- writes ------------------------------------------------------------
  addEntity(b: any): EntitySummary {
    if (!b || typeof b.id !== "string" || !ID_RE.test(b.id)) throw bad("invalid id");
    if (!this.kind(b.kind)) throw bad(`unknown kind ${b.kind}`);
    if (this.rawAll().some((r) => r.id === b.id)) throw new HttpError(409, `entity ${b.id} exists`);
    const en = b.names?.en ?? (typeof b.names === "string" ? b.names : b.id);
    this.overlay.data.added[b.id] = { id: b.id, kind: b.kind, names: { en, vi: b.names?.vi }, group: b.group, level: b.level, upgradeOf: b.upgradeOf, parent: b.parent, created: now() };
    const old = this.overlay.data.entities[b.id]; if (old) { delete old.concept; delete old.slots; } // decisions about an entity that is gone are not about this one
    this.overlay.commit("entity.add", "user", b.id, { kind: b.kind });
    return this.summaries({ archived: "all" }).find((s) => s.id === b.id)!;
  }
  mustExist(id: string) { if (!this.rawAll().some((r) => r.id === id)) throw notFound(`entity ${id}`); }
  archive(id: string) {
    this.mustExist(id);
    if (!this.overlay.data.archived.includes(id)) this.overlay.data.archived.push(id);
    this.overlay.commit("entity.archive", "user", id);
  }
  restore(id: string) {
    this.mustExist(id);
    this.overlay.data.archived = this.overlay.data.archived.filter((x) => x !== id);
    this.overlay.commit("entity.restore", "user", id);
  }
  /** Picking is not approving: a new pick sets the concept to `pending`; only `status` approves (web #5). Picks read from game data keep their meaning (approved). */
  pickConcept(id: string, b: any): EntityDetail {
    const d = this.detail(id);
    const ov = this.overlay.ent(id);
    ov.concept ??= {};
    if (b?.clear) { ov.concept.pick = null; delete ov.concept.state; delete ov.concept.redoOn; delete ov.concept.redoSeen; delete ov.concept.ok; }
    else {
      // roundId addresses one round exactly; `round` alone only when it matches a single round
      const hits = b?.roundId !== undefined ? d.concept.rounds.filter((r) => r.id === String(b.roundId)) : d.concept.rounds.filter((r) => r.round === Number(b?.round));
      if (hits.length > 1) throw bad(`round ${b.round} is ambiguous: send roundId (one of ${hits.map((r) => r.id).join(", ")})`);
      const r = hits[0];
      if (!r || !r.options.some((o) => o.key === b.key)) throw bad("unknown round/key");
      if (`${r.id}/${b.key}` !== conceptPickRef(ov.concept.pick)) delete ov.concept.ok; // another option was not approved
      ov.concept.pick = { round: r.round, key: String(b.key), roundId: r.id };
      if (!d.concept.answeredBy && d.concept.stillApproved !== `${r.id}/${b.key}`) decide(ov.concept, "pending", undefined, d.concept); // answered already reads as pending and keeps what it answers
    }
    this.overlay.commit(b?.clear ? "concept.clear" : "concept.pick", "user", id, b?.clear ? undefined : { round: b.round, roundId: b.roundId, key: b.key });
    return this.detail(id);
  }
  setStatus(id: string, b: any): EntityDetail {
    this.mustExist(id);
    if (!noteOnly(b) && !STATES.includes(b?.state)) throw bad("invalid state");
    const t = String(b?.target ?? ""); if (b.state === "approved") this.rescan();
    const d = this.detail(id); const ov = this.overlay.ent(id); let ev: ReturnType<typeof decide>;
    if (t === "concept") {
      const { rounds, pick: p } = d.concept; const at = p && rounds.find((r) => (p.roundId ? r.id === p.roundId : r.round === p.round));
      const o = ov.concept ?? {}; const cur = at && `${at.id}/${p!.key}`;
      b = withAddedNote(b, d.concept);
      if (keepsState(b, d.concept.state)) ev = saveNote(o, b, d.concept);
      else if (b.state === "approved") {
        const ref = named(b.version) ? String(b.version) : standsFor(`the concept of ${id}`, d.concept, cur && conceptRef(rounds, cur) ? cur : undefined, b.note);
        const hit = conceptRef(rounds, ref); if (!hit) throw bad(`unknown version ${ref}`);
        if (!hit.option) throw bad(`${ref} is a whole round: name the option to approve (${hit.round.options.map((x) => `${hit.round.id}/${x.key}`).join(", ")})`);
        const file = hit.option.path; const ok = this.sealShown(`${id} ${hit.ref}`, b, { paths: [file] }, () => ({ files: [file], rev: fileRev(this.cfg, file) }), roundVers(rounds));
        ev = { ...decide(o, b.state, b.note, d.concept, hit.ref), version: hit.ref };
        o.pick = { round: hit.round.round, key: hit.option.key, roundId: hit.round.id }; o.ok = ok;
      } else {
        const keep = this.keepApproval(o, b.state, d.concept, cur, () => this.conceptShip(rounds, p));
        ev = decide(o, b.state, b.note, d.concept, () => sentBack(b.version, (v) => conceptRef(rounds, v)?.ref, d.concept.answeredBy ?? d.concept.newer ?? cur, rounds.map((r) => r.id), rounds.at(-1)?.id));
        if (keep()) o.pick = { round: at!.round, key: p!.key, roundId: at!.id };
      }
      ov.concept = o;
    }
    else if (t.startsWith("slot:")) {
      const sid = t.slice(5);
      const was = d.slots.find((s) => s.id === sid); if (!was) throw notFound(`slot ${sid}`);
      const ids = was.versions.map((v) => v.id); const o = ov.slots?.[sid] ?? {};
      b = withAddedNote(b, was);
      if (keepsState(b, was.state)) ev = saveNote(o, b, was);
      else if (b.state === "approved") {
        // only a pick made in the studio counts: the adapter's own is "the newest", which may have changed since the page was loaded
        const ref = named(b.version) ? String(b.version) : standsFor(`${id}/${sid}`, was, o.pick && ids.includes(o.pick) ? o.pick : undefined, b.note);
        if (!ids.includes(ref)) throw bad(`unknown version ${ref}`);
        const ship = this.slotShip(was.versions, ref)!; const ok = this.sealShown(`${id}/${sid} ${ref}`, b, ship, () => ({ files: ship.paths, rev: shipRev(this.cfg, ship) }), this.slotVers(was.versions));
        ev = { ...decide(o, b.state, b.note, was, ref), version: ref }; o.pick = ref; o.ok = ok;
      } else {
        const keep = this.keepApproval(o, b.state, was, was.pick, () => this.slotShip(was.versions, was.pick));
        ev = decide(o, b.state, b.note, was, () => sentBack(b.version, (v) => ids.find((x) => x === v), was.answeredBy ?? was.newer ?? was.pick, ids, ids.at(-1)));
        if (keep()) o.pick = was.pick;
      }
      (ov.slots ??= {})[sid] = o;
    } else throw bad("target must be concept or slot:<id>");
    this.overlay.commit(t === "concept" ? "concept.status" : "slot.status", "user", id, { target: t, state: b.state, ...ev });
    return this.detail(id);
  }
  addSlot(id: string, b: AnimSlotDef): EntityDetail {
    this.mustExist(id);
    if (!b || typeof b.id !== "string" || !/^[a-zA-Z0-9_]{1,40}$/.test(b.id)) throw bad("invalid slot id");
    if (this.detail(id).slots.some((s) => s.id === b.id)) throw new HttpError(409, "slot exists");
    const ov = this.overlay.ent(id);
    ov.removedSlots = (ov.removedSlots ?? []).filter((x) => x !== b.id);
    (ov.customSlots ??= []).push({ id: b.id, names: b.names ?? { en: b.id }, directions: b.directions, loop: b.loop, required: b.required });
    this.overlay.commit("slot.add", "user", id, { slot: b.id });
    return this.detail(id);
  }
  removeSlot(id: string, sid: string): EntityDetail {
    const d = this.detail(id);
    if (!d.slots.some((s) => s.id === sid)) throw notFound(`slot ${sid}`);
    const ov = this.overlay.ent(id);
    if (ov.customSlots?.some((c) => c.id === sid)) ov.customSlots = ov.customSlots.filter((c) => c.id !== sid);
    else (ov.removedSlots ??= []).push(sid);
    if (ov.slots) delete ov.slots[sid]; // a slot added again under this id starts without the old approval
    this.overlay.commit("slot.remove", "user", id, { slot: sid });
    return this.detail(id);
  }
  /** As for a concept: another version of an approved slot has not been approved, so the slot goes back to `pending`. */
  pickSlot(id: string, sid: string, b: any): EntityDetail {
    const s = this.detail(id).slots.find((s) => s.id === sid);
    if (!s) throw notFound(`slot ${sid}`);
    if (!s.versions.some((v) => v.id === b?.version)) throw bad("unknown version");
    const o = ((this.overlay.ent(id).slots ??= {})[sid] ??= {}); o.pick = b.version;
    if (s.pick !== b.version) delete o.ok; // also the approval that stood beside a request for a newer version
    if ((s.state === "approved" || o.state === "approved") && s.pick !== b.version) { o.state = "pending"; delete o.ok; }
    this.overlay.commit("slot.pick", "user", id, { slot: sid, version: b.version });
    return this.detail(id);
  }
  addEdit(id: string, b: any): EntityDetail {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b?.png ?? ""));
    if (!m) { this.editTarget(id, String(b?.target ?? "")); throw bad("png must be a data:image/png;base64 URL"); }
    const buf = Buffer.from(m[1], "base64");
    if (buf.length > 25 * 1024 * 1024) throw bad("png too large");
    return this.addEditFile(id, String(b?.target ?? ""), buf, { base: b.base, note: b.note });
  }
  /** Check an edit target ("concept" | "slot:<id>") of an entity; returns its detail. */
  editTarget(id: string, target: string): EntityDetail {
    const d = this.detail(id);
    if (target !== "concept" && !(target.startsWith("slot:") && d.slots.some((s) => s.id === target.slice(5)))) throw bad("invalid target");
    return d;
  }
  /**
   * Add a PNG as a new studio-made version: a concept option (new round) or a slot version. Used by the image editor and by tools (`saveAs`).
   * Several PNGs (slot targets only) make one frames version, in order, with the given fps / anchor.
   */
  addEditFile(id: string, target: string, png: Buffer | Buffer[], o: { base?: unknown; note?: unknown; by?: string; detail?: Record<string, unknown>; fps?: number; anchor?: [number, number]; loop?: boolean } = {}): EntityDetail {
    const d = this.editTarget(id, target);
    const pngs = Array.isArray(png) ? png : [png];
    if (!pngs.length) throw bad("no image to save");
    if (pngs.length > 1 && target === "concept") throw bad("a concept option is one image");
    const ov = this.overlay.ent(id); const edits = (ov.edits ??= []);
    const n = edits.filter((e) => e.target === target).length + 1;
    const key = target === "concept" ? `E${n}` : `e${String(n).padStart(2, "0")}`;
    const dir = `edits/${id}/${target.replace(":", "_")}`;
    const rels = pngs.length === 1 ? [`${dir}/${key}.png`] : pngs.map((_, i) => `${dir}/${key}/${String(i + 1).padStart(4, "0")}.png`);
    rels.forEach((rel, i) => { const file = path.join(this.cfg.dataDir, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, pngs[i]); });
    const round = target === "concept" ? Math.max(0, ...d.concept.rounds.map((r) => r.round)) + 1 : undefined;
    const note = typeof o.note === "string" ? o.note : undefined;
    const frames = { ...(rels.length > 1 ? { files: rels } : {}), ...(o.fps ? { fps: o.fps } : {}), ...(o.anchor ? { anchor: o.anchor } : {}), ...(typeof o.loop === "boolean" ? { loop: o.loop } : {}) };
    edits.push({ id: `${target}#${n}`, target, base: String(o.base ?? ""), file: rels[0], ...frames, note, time: now(), round, key });
    this.overlay.commit("edit.add", o.by ?? "user", id, { target, key, base: o.base, ...(rels.length > 1 ? { frames: rels.length } : {}), ...o.detail });
    return this.detail(id);
  }

  // ---- audio -------------------------------------------------------------
  audio(): AudioItem[] {
    let thumbs: Map<string, string | undefined> | undefined; // entity id → picked concept thumb, built once when an item names an entity
    const thumb = (id: string) => (thumbs ??= new Map(this.rawAll().map((r) => [r.id, this.applyOverlay(r).thumb]))).get(id);
    const all = this.audioBase(); const users = new Map<string, number>(); // folder → how many sounds have it
    const folders = (a: AudioItem) => [...new Set([a.path, ...a.takes.map((t) => path.posix.dirname(t.path))])].filter((d) => d && !d.startsWith("~"));
    for (const a of all) for (const d of folders(a)) users.set(d, (users.get(d) ?? 0) + 1);
    // the sound's own folder: no other sound is in it and it is named after the sound (`hit/v01/A.ogg`, `hit/A.ogg`; not `sfx/hit.ogg`)
    const own = (a: AudioItem) => folders(a).find((d) => users.get(d) === 1 && path.posix.basename(d).includes(a.id.split("/").pop()!));
    return all.map((a) => ({ ...a, ...this.audioInfo(a, own(a), thumb) }));
  }
  /**
   * What an audio item is for: `names`, `description` (when it plays, what it should sound like), `image` (a picture of
   * that moment, repo-relative) and `entity` (the character / enemy it belongs to; its picked concept is the picture when
   * `image` is absent). Read from the `meta.json` in the sound's own folder (next to the version folders or the takes), then, for
   * each field it leaves out, from the item's entry in the catalog, which works for every layout and storage adapter.
   * Two kinds that share an id need their own catalog keys (`sound/boss`): one text cannot be about both.
   * A folder several sounds share (`sfx/<id>.ogg`) is no item's own, so a `meta.json` there describes none of them.
   * Unknown keys and wrong types are dropped; an image outside the project root is ignored.
   */
  private audioInfo(a: AudioItem, folder: string | undefined, thumb: (id: string) => string | undefined): Partial<AudioItem> {
    const read = (m: any) => {
      if (!m || typeof m !== "object") return {};
      const names = asNames(m.names); const description = typeof m.description === "string" ? m.description.trim() || undefined : asNames(m.description);
      const entity = typeof m.entity === "string" && ID_RE.test(m.entity) ? m.entity : undefined;
      const image = typeof m.image === "string" && m.image && !("status" in resolveProjectFile(this.cfg, m.image)) ? this.url(m.image) : undefined;
      return { ...(names ? { names } : {}), ...(description ? { description } : {}), ...(image ? { image } : {}), ...(entity ? { entity } : {}) };
    };
    let own: unknown;
    if (folder) {
      const r = resolveProjectFile(this.cfg, `${folder}/meta.json`);
      if (!("status" in r)) try { own = JSON.parse(fs.readFileSync(r.file, "utf8")); } catch { /* not readable: the catalog still counts */ }
    }
    const x: Partial<AudioItem> = { ...read(this.layerCtx("audio").catalog.about[a.id]), ...read(own) };
    const image = x.image ?? a.image ?? (x.entity ? thumb(x.entity) : undefined);
    return { ...x, ...(x.names ? { names: { ...a.names, ...x.names } } : {}), ...(image ? { image } : {}) };
  }
  /**
   * The game's sounds and those added in the studio. Two of different kinds may share an id (`audio/music/boss` and
   * `audio/sound/boss`): both are then addressed as `<kind>/<id>`, so each has its own review. `plain`: the shared id.
   */
  private sounds(): (AudioItem & { plain?: string })[] {
    const base = this.adapter.audio(); const n = new Map<string, number>(); for (const a of base) n.set(a.id, (n.get(a.id) ?? 0) + 1);
    return [...base.map((a) => (n.get(a.id)! > 1 ? { ...a, id: `${a.kind}/${a.id}`, plain: a.id } : a)), ...Object.values(this.overlay.data.audio.added).filter((a) => !n.has(a.id))];
  }
  /** Where the review of a sound is stored: under its id, or under the one it had before another kind took the same id (or gave it back). */
  private soundEntry(a: AudioItem & { plain?: string }): { key: string; o?: OverlayData["audio"]["items"][string] } {
    const { items } = this.overlay.data.audio; const other = a.plain ?? `${a.kind}/${a.id}`;
    if (!a.plain) return items[other] ? { key: other, o: items[other] } : { key: a.id, o: items[a.id] }; // written while the id was shared: the later one
    const was = items[other]; if (items[a.id] || !was) return { key: a.id, o: items[a.id] };
    // an approval under the shared id is for the sound whose files it recorded; a note or a request does not say which one, so it stays on both
    const its = Object.keys(was.ok?.files ?? {}).some((f) => a.takes.some((t) => t.path === f));
    if (was.state !== "approved") { const o = structuredClone(was); if (!its) delete o.ok; return { key: a.id, o }; }
    return its ? { key: other, o: was } : { key: a.id };
  }
  private audioBase(): AudioItem[] {
    const ov = this.overlay.data.audio;
    const base = this.layerCtx("audio");
    return this.sounds().map((s) => {
      const { plain, ...a } = s; const o = this.soundEntry(s).o ?? {};
      const own = <T>(m: Record<string, T>) => (plain && m[plain] && !m[a.id] ? { ...m, [a.id]: m[plain] } : m); // classified before the id was shared
      const ctx = plain ? { ...base, studio: own(base.studio), catalog: { ...base.catalog, audio: own(base.catalog.audio) } } : base;
      const { pick: basePick, ...rest } = a; rest.takes = a.takes.map((t) => ({ ...t, url: this.fresh(t.url), rev: fileRev(this.cfg, t.path) }));
      if (o.state === "approved" && !o.ok && o.pick === undefined && basePick) o.pick = basePick; // approved without a pick: what shipped then
      const pick = o.pick === undefined ? basePick : o.pick ?? undefined; // undefined = no override, null = cleared by the user
      const take = audioTake(a, pick);
      const org = orgFields(classify(rest, a.id, a.path, ctx, a.path ? readMeta(this.cfg, `${a.path}/meta.json`) : undefined, { kind: a.kind }));
      const times = timeFields(genTimes(this.cfg, a.takes.map((t) => t.path)));
      return { ...rest, ...org, ...times, ...(pick ? { pick } : {}), ...(o.state ? { state: o.state } : {}), ...(o.note !== undefined ? { note: o.note } : {}),
        ...this.standing(o, () => audioVers(a), () => take && { paths: [take.path] }, take?.path, pick),
        ...(ov.archived.includes(a.id) || (plain && ov.archived.includes(plain)) ? { archived: true } : {}) };
    });
  }
  audioItem(id: string) { const a = this.audio().find((x) => x.id === id); if (!a) throw notFound(`audio ${id}`); return a; }
  addAudio(b: any): AudioItem {
    if (!b || typeof b.id !== "string" || !ID_RE.test(b.id)) throw bad("invalid id");
    if (this.sounds().some((a) => a.id === b.id || a.plain === b.id)) throw new HttpError(409, "audio exists");
    if (!["sound", "music", "voice"].includes(b.kind)) throw bad("kind must be sound|music|voice");
    const en = b.names?.en ?? (typeof b.names === "string" ? b.names : b.id);
    this.overlay.data.audio.added[b.id] = { id: b.id, kind: b.kind, category: b.category, names: { en, vi: b.names?.vi }, state: "missing", takes: [], path: `~overlay/audio/${b.id}` };
    delete this.overlay.data.audio.items[b.id]; // decisions about a sound that is gone are not about this one
    this.overlay.commit("audio.add", "user", b.id, { kind: b.kind });
    return this.audioItem(b.id);
  }
  setAudioArchived(id: string, on: boolean) {
    this.audioItem(id); const all = this.sounds(); const plain = all.find((a) => a.id === id)?.plain; const a = this.overlay.data.audio;
    const now = new Set(a.archived.flatMap((x) => (x === plain ? all.filter((s) => s.plain === plain).map((s) => s.id) : [x]))); // archived under the shared id: both were
    if (on) now.add(id); else now.delete(id);
    a.archived = [...now];
  }
  archiveAudio(id: string) { this.setAudioArchived(id, true); this.overlay.commit("audio.archive", "user", id); }
  restoreAudio(id: string) { this.setAudioArchived(id, false); this.overlay.commit("audio.restore", "user", id); }
  audioStatus(id: string, b: any, commit = true): AudioItem {
    if (commit && b?.state === "approved") this.rescan();
    const a = this.audioItem(id);
    if (!noteOnly(b) && !STATES.includes(b?.state)) throw bad("invalid state");
    // pick: absent = unchanged, null (or "") = clear, string = must be a real take "<version>:<take>" of this item
    if (b.pick !== undefined && b.pick !== null && b.pick !== "" && !audioPickIds(a).includes(String(b.pick))) throw bad("unknown take");
    const at = this.soundEntry(this.sounds().find((x) => x.id === id)!); const o = at.o ?? {}; const ids = audioPickIds(a); const vs = audioVersions(a).map((v) => v.id);
    let ev: ReturnType<typeof decide>;
    b = withAddedNote(b, a);
    if (keepsState(b, a.state)) ev = saveNote(o, b, a);
    else if (b.state === "approved") {
      const ref = named(b.pick) ? String(b.pick) : named(b.version) ? String(b.version) : standsFor(id, a, b.pick === undefined && a.pick && ids.includes(a.pick) ? a.pick : undefined, b.note);
      const take = audioTake(a, ref); if (!take) throw bad(`unknown take ${ref}`);
      const ok = this.sealShown(`${id} ${ref}`, b, { paths: [take.path] }, () => ({ files: [take.path], rev: fileRev(this.cfg, take.path) }), audioVers(a));
      ev = { ...decide(o, b.state, b.note, a, ref), version: ref }; o.pick = ref; o.ok = ok;
    } else {
      const keep = this.keepApproval(o, b.state, a, b.pick === undefined || b.pick === a.pick ? a.pick : undefined, () => { const t = a.pick ? audioTake(a, a.pick) : undefined; return t && { paths: [t.path] }; });
      ev = decide(o, b.state, b.note, a, () => sentBack(b.version, (v) => [...ids, ...vs].find((x) => x === v), (b.pick === undefined ? a.answeredBy ?? a.newer ?? a.pick : b.pick) || undefined, vs, ids.at(-1)));
      if (keep()) o.pick = a.pick; else if (b.pick !== undefined) o.pick = b.pick === "" ? null : b.pick;
      if (b.pick !== undefined && (b.pick || undefined) !== a.pick) delete o.ok;
    }
    const { items } = this.overlay.data.audio; if (at.key !== id) delete items[at.key]; items[id] = o;
    if (commit) this.overlay.commit("audio.status", "user", id, { state: b.state, pick: b.pick, ...ev });
    return this.audioItem(id);
  }

  // ---- maps --------------------------------------------------------------
  /** The game's maps with the review decisions of the studio; a map without one keeps the state (and note) its adapter gives. */
  maps(): MapItem[] {
    return this.adapter.maps().map((m) => {
      const o = this.overlay.data.maps?.[m.id]; const files = this.mapFiles(m); const ship = files.length ? { paths: files } : undefined;
      const url = <T extends { url: string }>(xs: T[] | undefined) => xs?.map((x) => ({ ...x, url: this.fresh(x.url) }));
      return { ...m, ...(m.image ? { image: this.fresh(m.image) } : {}), ...(m.thumb ? { thumb: this.fresh(m.thumb) } : {}), ...(m.layers ? { layers: url(m.layers) } : {}), ...(m.tiles ? { tiles: url(m.tiles) } : {}),
        files, rev: shipRev(this.cfg, { paths: files }), ...(o?.state ? { state: o.state } : {}), ...(o?.note !== undefined ? { note: o.note } : {}),
        ...this.standing(o, () => (o?.state === "redo" ? this.mapVers(files) : []), () => ship, files.join("\n")) };
    });
  }
  /** Studio paths of what a map shows: its image (or tiles) and layers; the map's own file when it names no picture in the game. None = nothing there to look at. */
  private mapFiles(m: MapItem): string[] {
    const own = [m.image, ...(m.tiles ?? []).map((x) => x.url), ...(m.layers ?? []).map((x) => x.url)].flatMap((u) => (u && this.relOf(u) !== u ? [this.relOf(u)] : []));
    const files = [...new Set(own.length ? own : [m.path])]; return files.some((p) => fileRev(this.cfg, p)) ? files : [];
  }
  /** A map has one set of files and no version ids. Its content stands for the version, so files written after it was sent back answer the request. */
  private mapVers(files: string[]): Ver[] { return files.length ? [{ id: `file-${revision(seal(this.cfg, { paths: files }))}` }] : []; }
  mapStatus(id: string, b: any): MapItem {
    if (b?.state === "approved") this.rescan();
    const find = () => { const m = this.maps().find((x) => x.id === id); if (!m) throw notFound(`map ${id}`); return m; };
    const m = find(); if (!noteOnly(b) && !STATES.includes(b?.state)) throw bad("invalid state");
    if (named(b.version)) throw bad(`unknown version ${b.version}: a map has one set of files`);
    if (id === "__proto__") throw bad("a map cannot have this id");
    const all = (this.overlay.data.maps ??= {}); const o = Object.hasOwn(all, id) ? all[id]! : {}; const files = m.files!;
    b = withAddedNote(b, m); const note = b.note === undefined ? undefined : String(b.note); let ev: ReturnType<typeof decide>;
    if (keepsState(b, m.state)) ev = saveNote(o, b, m);
    else if (b.state === "approved") {
      if (!files.length) throw bad(`map ${id} has no files to approve`);
      const ok = this.sealShown(`map ${id}`, b, { paths: files }, () => ({ files, rev: shipRev(this.cfg, { paths: files }) }), []);
      ev = decide(o, b.state, note, m); o.ok = ok;
    } else {
      if (b.state === "redo" && b.rev !== undefined && b.rev !== m.rev) throw new HttpError(409, `the files of map ${id} were changed after you opened them: look at them again`);
      ev = decide(o, b.state, note, m, () => ({ on: "", explicit: false, seen: this.mapVers(files).map((v) => v.id) }));
    }
    all[id] = o;
    this.overlay.commit("map.status", "user", id, { state: b.state, ...ev });
    return find();
  }

  /** Game kit + design system (template ← game design file ← studio design file) + studio-made components. */
  private designResult(): DesignResult {
    const kit = this.adapter.ui();
    const gameFile = this.adapter.designFile?.() ?? (typeof this.cfg.adapterConfig?.design === "string" ? this.cfg.adapterConfig.design : undefined);
    return buildDesign(this.cfg, { gameFile, tokens: kit.tokens, components: kit.components, review: this.overlay.data.design });
  }
  ui(): UiKit {
    const r = this.designResult(); const ov = this.overlay.data.ui ?? {};
    const comps = r.components.map((c) => { const o = ov[c.id]; return o ? { ...c, ...(o.state ? { state: o.state } : {}), ...(o.note !== undefined ? { note: o.note } : {}) } : c; });
    // candidates and picks exist only after merging, so answers and approvals are checked on the finished items
    const components = this.organizeUi(comps).map((c) => ({ ...c, variants: c.variants.map((v) => ({ ...v, url: this.fresh(v.url), rev: fileRev(this.cfg, v.path) })), ...this.uiStanding(c, ov[c.id]) }));
    return { tokens: r.tokens, design: r.design, components };
  }

  // ---- organisation (docs/organize.md) -------------------------------------
  private catalogCache?: { at: number; cat: ReturnType<typeof readCatalog> };
  layerCtx(domain: OrgDomain): LayerCtx {
    if (!this.catalogCache || Date.now() - this.catalogCache.at > 1000) this.catalogCache = { at: Date.now(), cat: readCatalog(this.cfg) };
    return { domain, rules: orgConfig(this.cfg).rules ?? [], catalog: this.catalogCache.cat, studio: this.overlay.data.org?.[domain] ?? {} };
  }
  /** Classify every component (path → rules → game → studio), then fold merged members into their item (candidates / states). */
  private organizeUi(comps: UiComponent[]): UiComponent[] {
    const ctx = this.layerCtx("ui");
    const layered = new Map<string, Layered>();
    const ins: UiIn[] = comps.map((c) => {
      const first = c.variants[0]?.path;
      const L = classify(c, c.id, first ?? c.path, ctx, first ? readSidecar(this.cfg, c.variants.map((v) => v.path), c.id.split("/").pop()!) : undefined);
      layered.set(c.id, L);
      const times = timeFields(genTimes(this.cfg, c.variants.map((v) => v.path), c.id.split("/").pop()!));
      // merged into an item: its own approval counts for that item only while it still covers its files
      const own = L.item && c.state === "approved" ? this.standing(this.overlay.data.ui?.[c.id], () => [], () => ({ paths: c.variants.map((v) => v.path) })).state : undefined;
      return { ...c, ...(own ? { state: own } : {}), ...orgFields(L), ...times, ...(L.archived ? { archived: true } : {}), _item: L.item, _candidate: L.candidate, _state: L.state };
    });
    return mergeUi(ins, this.overlay.data.ui ?? {}, orgConfig(this.cfg).models).map((c) => {
      // an item created by a merge has no layers of its own yet: classify it under its own id (rules, catalog, studio)
      const L = layered.get(c.id) ?? classify(c, c.id, c.path, ctx);
      const pick = ctx.studio[c.id]?.pick ?? ctx.catalog.ui[c.id]?.pick;
      const out: UiComponent = layered.has(c.id) ? c : { ...c, ...orgFields(L), ...(L.archived ? { archived: true } : {}) };
      if (c.candidates) out.candidates = c.candidates.map((k) => { const time = timeFields(genTimes(this.cfg, c.variants.filter((v) => v.candidate === k.id).map((v) => v.path), (k.from ?? c.id).split("/").pop()!)).time; return { ...k, ...(time ? { time } : {}) }; });
      if (c.candidates && pick && c.candidates.some((x) => x.id === pick)) out.pick = pick; else delete out.pick;
      return out;
    });
  }
  /** The candidate picked for a UI item, whether or not its files still exist. */
  uiPick(id: string): string | undefined { const ctx = this.layerCtx("ui"); return ctx.studio[id]?.pick ?? ctx.catalog.ui[id]?.pick ?? undefined; }
  /** A UI item by its id, or by the id of a component merged into it. */
  uiItem(id: string): UiComponent | undefined {
    const all = this.ui().components;
    return all.find((x) => x.id === id) ?? all.find((x) => x.members?.includes(id));
  }
  design(): DesignSystem { return this.designResult().design; }
  designStatus(id: string, b: any): DesignSystem {
    const was = this.design().sections.find((s) => s.id === id); if (!was) throw notFound(`design section ${id}`);
    if (!noteOnly(b) && !STATES.includes(b?.state)) throw bad("invalid state");
    const o = ((this.overlay.data.design ??= {})[id] ??= {});
    const ev = noteOnly(b) ? saveNote(o, b) : decide(o, b.state, b.note === undefined ? undefined : String(b.note), was);
    this.overlay.commit("design.status", "user", id, { state: b.state, ...ev });
    return this.design();
  }
  uiStatus(id: string, b: any, commit = true): UiComponent {
    if (commit && b?.state === "approved") this.rescan();
    const c = this.uiItem(id); if (!c) throw notFound(`ui component ${id}`);
    if (!noteOnly(b) && !STATES.includes(b?.state)) throw bad("invalid state");
    const all = (this.overlay.data.ui ??= {});
    const o = all[c.id] ?? {}; b = withAddedNote(b, c); const note = b.note === undefined ? undefined : String(b.note); let ev: ReturnType<typeof decide>;
    if (keepsState(b, c.state)) ev = saveNote(o, b, c);
    else if (b.state === "approved") {
      const several = (c.candidates?.length ?? 0) > 1;
      if (named(b.version) && !c.variants.some((v) => v.candidate === b.version)) throw bad(`unknown version ${b.version}`);
      if (several && !named(b.version) && !c.pick) throw bad(`pick one of the ${c.candidates!.length} candidates of ${c.id} before approving it`);
      const cand = named(b.version) ? String(b.version) : several ? standsFor(c.id, c, c.pick, undefined) : undefined;
      const paths = uiOnScreen(c, cand).files;
      if (!paths.length) throw bad(`${c.id} has no files to approve`);
      const ok = this.sealShown(c.id, b, { paths }, () => uiOnScreen({ ...c, variants: c.variants.map((v) => ({ ...v, rev: fileRev(this.cfg, v.path) })) }, cand), uiVersions(c), uiSeen(c));
      ev = { ...decide(o, b.state, note, c, cand), ...(cand ? { version: cand } : {}) };
      if (several && c.pick !== cand) (((this.overlay.data.org ??= {}).ui ??= {})[c.id] ??= {}).pick = cand;
      o.ok = ok;
    } else {
      const several = (c.candidates?.length ?? 0) > 1; const keep = this.keepApproval(o, b.state, c, several ? c.pick : undefined, () => ({ paths: uiOnScreen(c, c.pick).files }));
      ev = decide(o, b.state, note, c,
        () => { const ids = uiVersions(c).map((v) => v.id); return sentBack(b.version, (v) => ids.find((x) => x === v), c.answeredBy ?? c.newer ?? c.pick, uiSeen(c), ids.at(-1)); });
      keep();
      for (const m of c.members ?? []) this.unapproveMember(m); // on its own again later, a member must not bring back what this decision ended
    }
    all[c.id] = o;
    if (commit) this.overlay.commit("ui.status", "user", c.id, { state: b.state, ...ev });
    return this.uiItem(c.id)!;
  }

  /** An approval a component got before it was merged ends with the item it is part of. */
  unapproveMember(id: string) { const o = this.overlay.data.ui?.[id]; if (o?.state === "approved") o.state = "pending"; delete o?.ok; }

  // ---- overview ----------------------------------------------------------
  overview(): Overview {
    const rows = new Map<string, Overview["rows"][number]>();
    const bump = (kind: string, stage: string, st: ReviewState) => {
      const r = rows.get(kind) ?? { kind, total: 0, byStage: {} }; rows.set(kind, r);
      const m = (r.byStage[stage] ??= { missing: 0, pending: 0, approved: 0, redo: 0 }); m[st]++;
    };
    const missing: Overview["missing"] = [];
    for (const k of this.cfg.kinds) rows.set(k.id, { kind: k.id, total: 0, byStage: {} });
    for (const s of this.summaries()) {
      rows.get(s.kind)!.total++;
      for (const [st, v] of Object.entries(s.stages)) { bump(s.kind, st, v); if (v === "missing" && missing.length < 2000) missing.push({ entity: s.id, stage: st }); }
    }
    for (const a of this.audio().filter((x) => !x.archived)) {
      rows.get(a.kind) && (rows.get(a.kind)!.total++); bump(a.kind, "audio", a.state);
      if (a.state === "missing" && missing.length < 2000) missing.push({ entity: a.id, stage: "audio" });
    }
    const mk = this.pageKind("maps"), uk = this.pageKind("ui");
    if (mk) for (const m of this.maps()) { rows.get(mk)!.total++; bump(mk, "concept", m.state); }
    if (uk) for (const c of this.ui().components) { rows.get(uk)!.total++; bump(uk, "concept", c.state); }
    const budget = cachedBudget(this.cfg.root);
    return { rows: [...rows.values()].filter((r) => r.total || Object.keys(r.byStage).length), missing, ...(budget ? { budget } : {}) };
  }

  history(entity?: string): StudioEvent[] { return this.overlay.history(entity); }
}

/** The take a pick id names. Build outputs are not picks. */
export const audioTake = (a: AudioItem, pick: string | undefined) => (pick ? a.takes.filter((t) => !t.id.startsWith("build:"))[audioPickIds(a).indexOf(pick)] : undefined);

/** The reviewable parts of an entity: concept, other stages (model…), every animation slot. A redo names the version sent back, an answered one the version that answers, an approved one the new version beside it. */
function reviewTargets(d: EntityDetail): ReviewTarget[] {
  const out: ReviewTarget[] = []; const c = d.concept;
  const part = (target: string, x: { state: ReviewState; note?: string } & RedoInfo, version?: string, path?: string) =>
    out.push({ target, state: x.state, ...(version ? { version } : {}), ...(x.note ? { note: x.note } : {}), ...(path ? { path } : {}),
      ...(x.redoOn ? { redoOn: x.redoOn } : {}), ...(x.answeredBy ? { answeredBy: x.answeredBy } : {}), ...(x.newer ? { newer: x.newer } : {}), ...(x.stillApproved ? { stillApproved: x.stillApproved } : {}), ...(x.stale ? { stale: x.stale } : {}) });
  for (const [stage, state] of Object.entries(d.stages)) {
    if (stage === "animation") continue; // the roll-up of the slots below
    if (stage !== "concept") { part(`stage:${stage}`, { state }, undefined, stage === "model" ? d.model?.path : undefined); continue; }
    const p = c.pick; const at = p ? c.rounds.find((x) => (p.roundId ? x.id === p.roundId : x.round === p.round)) : c.rounds.at(-1);
    const want = c.answeredBy ?? c.newer ?? c.redoOn ?? (at && (p ? `${at.id}/${p.key}` : at.id)); const hit = want ? conceptRef(c.rounds, want) : undefined;
    part("concept", { ...c, state }, want, hit && (hit.option?.path ?? hit.round.path));
  }
  for (const s of d.slots) { const want = s.answeredBy ?? s.newer ?? s.redoOn; const v = want ? s.versions.find((x) => x.id === want) : s.versions.find((x) => x.id === s.pick) ?? s.versions.at(-1); part(`slot:${s.id}`, s, want ?? v?.id, v?.path); }
  return out;
}

/** Only the classification fields of a layered result (drops merge / pick internals). */
function orgFields(L: Layered): OrgFields {
  // undefined keys clear what the adapter set when a higher layer removed it (JSON drops them)
  const out: OrgFields = { category: undefined, feature: undefined, tags: undefined, orgFrom: undefined };
  if (L.category) out.category = L.category;
  if (L.feature) out.feature = L.feature;
  if (L.tags?.length) out.tags = L.tags;
  if (L.orgFrom && Object.keys(L.orgFrom).length) out.orgFrom = L.orgFrom;
  return out;
}
