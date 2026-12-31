import fs from "node:fs";
import path from "node:path";
import type { AnimSlotDef, AudioItem, ReviewState, StudioEvent } from "../../../packages/schema/src/index.ts";
import type { OrgEntry } from "./organize.ts";
import type { Decision } from "../../../packages/schema/src/redo.ts";
import { now, readJson, writeJsonAtomic } from "./util.ts";

/** A studio-made version. `file` = the image (the first frame of a frames version); `files` = every frame, in order, when there are several. */
export interface EditRec { id: string; target: string; base: string; file: string; files?: string[]; fps?: number; anchor?: [number, number]; loop?: boolean; note?: string; time: string; round?: number; key?: string }
export interface EntityOv {
  concept?: { pick?: { round: number; key: string; roundId?: string } | null } & Decision;
  slots?: Record<string, { pick?: string } & Decision>;
  customSlots?: AnimSlotDef[];
  removedSlots?: string[];
  edits?: EditRec[];
}
export interface AddedEntity {
  id: string; kind: string; names: { en: string; vi?: string }; group?: string; level?: number | string; upgradeOf?: string; parent?: string; created: string;
}
export interface OverlayData {
  v: 1;
  added: Record<string, AddedEntity>;
  archived: string[];
  entities: Record<string, EntityOv>;
  ui?: Record<string, Decision>;
  /** review of maps, by map id */
  maps?: Record<string, Decision>;
  /** organisation set in the studio (docs/organize.md): classification, merges, picks, archived UI items, dismissed suggestions */
  org?: { ui?: Record<string, OrgEntry>; entity?: Record<string, OrgEntry>; audio?: Record<string, OrgEntry>; dismissed?: string[] };
  /** review of design-system sections, by section id */
  design?: Record<string, { state?: ReviewState; note?: string }>;
  audio: { added: Record<string, AudioItem>; archived: string[]; items: Record<string, { pick?: string | null } & Decision> };
}
const empty = (): OverlayData => ({ v: 1, added: {}, archived: [], entities: {}, audio: { added: {}, archived: [], items: {} } });

/** Per-project write store. Everything the studio changes lives here; game repos are never written. */
export class Overlay {
  data: OverlayData;
  /** `seed`: review state to start from when this project has no overlay yet (the demo ships one next to its project.yaml). */
  constructor(public dir: string, private listeners: Array<(e: StudioEvent) => void> = [], seed?: string) {
    const own = readJson<OverlayData>(path.join(dir, "overlay.json"));
    this.data = { ...empty(), ...(own ?? (seed ? readJson<OverlayData>(seed) : undefined) ?? {}) };
    // readJson caches by mtime and returns the same object: clone so we own it
    this.data = structuredClone(this.data);
    this.data.audio = { ...empty().audio, ...this.data.audio };
  }
  private file() { return path.join(this.dir, "overlay.json"); }
  onEvent(fn: (e: StudioEvent) => void) { this.listeners.push(fn); }
  ent(id: string): EntityOv { return (this.data.entities[id] ??= {}); }
  save() { writeJsonAtomic(this.file(), this.data); }
  /** Persist the overlay and append one event line (atomic overlay write, append-only log). */
  commit(action: string, by = "user", entity?: string, detail?: Record<string, unknown>): StudioEvent {
    this.save();
    const ev: StudioEvent = { at: now(), by, action, ...(entity ? { entity } : {}), ...(detail ? { detail } : {}) };
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(path.join(this.dir, "events.jsonl"), JSON.stringify(ev) + "\n");
    for (const l of this.listeners) l(ev);
    return ev;
  }
  history(entity?: string, limit = 200): StudioEvent[] {
    let text = ""; try { text = fs.readFileSync(path.join(this.dir, "events.jsonl"), "utf8"); } catch { return []; }
    const evs = text.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as StudioEvent]; } catch { return []; } });
    return evs.filter((e) => !entity || e.entity === entity).reverse().slice(0, limit);
  }
}
