import path from "node:path";
import type { StaleApproval } from "../../../packages/schema/src/index.ts";
import type { Decision } from "../../../packages/schema/src/redo.ts";
import { resolveProjectFile } from "./files.ts";
import { filesToShip } from "./organize.ts";
import { revision } from "./seal.ts";
import { audioTake, type Studio } from "./studio.ts";

/** One approved pick, with absolute file paths a game can copy from. */
export interface ApprovedItem {
  type: "concept" | "anim" | "audio" | "ui" | "map";
  /** entity id, audio id, ui component id or map id */
  id: string;
  kind: string;
  names?: { en: string; vi?: string };
  /** anim: slot id */ slot?: string;
  /** concept: "<roundId>/<key>" · anim: version id · audio: "<version>:<take>" · ui: "all variants", or the picked candidate id when the item has candidates · map: "current" */
  pick: string;
  /** anim: frames | image | video | glb */ media?: string;
  fps?: number; anchor?: [number, number]; clip?: string;
  /** anim: whether it loops (the version's meta.json `loop`, else the slot's `loop` from the kind); absent when neither says */
  loop?: boolean;
  note?: string;
  /** id of the approved content: another one under the same pick means the version was approved again with other files. Absent while the studio has not seen its files */
  rev?: string;
  /** studio paths (repo-relative, `~overlay/…` or `~design/…`), in order */
  paths: string[];
  /** same files, absolute; a path the studio can no longer find is left out and listed in `missing` */
  files: string[];
  /** paths that are gone. When the picked version itself is gone, `files` is empty and this is where it is expected, next to the versions that are left */
  missing?: string[];
}
export interface ApprovedManifest {
  project: string; adapter: string; root: string; at: string;
  items: ApprovedItem[];
  /** how many reviewed things are not approved yet, per type (what the game must not import) */
  notApproved: Record<string, number>;
  /** approved before, but the files are not the approved ones any more: not in `items` until the person approves again. Absent when there are none */
  changed?: { type: ApprovedItem["type"]; id: string; slot?: string; pick?: string; why: StaleApproval["why"]; files: string[] }[];
}

/**
 * What a game may import: only picks the person approved in the studio (overlay merged over the adapter's state).
 * Read-only. Candidates, pending and redo items are counted, never listed with files. An approved version stays listed while a
 * newer one waits for the person or is sent back (`stillApproved`).
 */
export function approvedManifest(s: Studio): ApprovedManifest {
  s.recheck(); // what ships is read from the disk now
  const decided = s.overlay.data; const rev = (o: Decision | undefined) => (o?.ok ? { rev: revision(o.ok) } : {});
  const changed: NonNullable<ApprovedManifest["changed"]> = [];
  const note = (type: ApprovedItem["type"], x: { stale?: StaleApproval }, id: string, pick: string | undefined, slot?: string) => { if (x.stale) changed.push({ type, id, ...(slot ? { slot } : {}), ...(pick ? { pick } : {}), ...x.stale }); };
  const items: ApprovedItem[] = []; const notApproved: Record<string, number> = {};
  /** The note on the approved version. One that asks for another version, or was written about a new one, is not about it. */
  const remark = (x: { note?: string; stillApproved?: string; newer?: string; approvedNote?: string }) => { const note = x.approvedNote ?? (!x.stillApproved || x.newer ? x.note : undefined); return note ? { note } : {}; };
  const skip = (t: string) => { notApproved[t] = (notApproved[t] ?? 0) + 1; };
  const add = (it: Omit<ApprovedItem, "files" | "paths">, paths: string[]) => {
    const files: string[] = []; const missing: string[] = [];
    for (const p of paths) { const r = resolveProjectFile(s.cfg, p.split("/").map(encodeURIComponent).join("/")); if ("file" in r) files.push(r.file); else missing.push(p); }
    items.push({ ...it, paths, files, ...(missing.length ? { missing } : {}) });
  };

  /** An approved pick that no longer resolves: listed, never dropped, so the game does not take it for "not approved". `sibling`: path of another version. */
  const gone = (it: Omit<ApprovedItem, "files" | "paths">, sibling: string | undefined, base: string, name = it.pick) => {
    const at = `${sibling ? path.posix.dirname(sibling) : base}/${name}`;
    items.push({ ...it, paths: [at], files: [], missing: [at] });
  };

  for (const sum of s.summaries()) {
    const d = s.read(sum.id); // not detail(): a full scan must not churn the watch list of open entities
    const c = d.concept; const ov = decided.entities[d.id];
    if (sum.stages.concept !== undefined) note("concept", c, d.id, c.pick && `${c.pick.roundId ?? `r${c.pick.round}`}/${c.pick.key}`);
    if ((c.state === "approved" || c.stillApproved) && c.pick) {
      const r = c.rounds.find((x) => (c.pick!.roundId ? x.id === c.pick!.roundId : x.round === c.pick!.round));
      const o = r?.options.find((x) => x.key === c.pick!.key);
      if (o) add({ type: "concept", id: d.id, kind: d.kind, names: d.names, pick: `${r!.id}/${o.key}`, ...rev(ov?.concept), ...remark(c) }, [o.path]);
      else gone({ type: "concept", id: d.id, kind: d.kind, names: d.names, pick: `${c.pick.roundId ?? `r${c.pick.round}`}/${c.pick.key}`, ...remark(c) }, c.rounds.find((x) => x.model !== "edit")?.path, `${d.path}/concept`);
    } else if (c.rounds.length) skip("concept");
    for (const sl of d.slots) {
      note("anim", sl, d.id, sl.pick, sl.id);
      const v = sl.state === "approved" || sl.stillApproved ? sl.versions.find((x) => x.id === sl.pick) : undefined;
      if (!v && (sl.state === "approved" || sl.stillApproved) && sl.pick) {
        gone({ type: "anim", id: d.id, kind: d.kind, names: d.names, slot: sl.id, pick: sl.pick, ...remark(sl) }, sl.versions.find((x) => x.model !== "edit")?.path, `${d.path}/anim/${sl.id}`);
        continue;
      }
      if (!sl.versions.length) continue;
      if (!v) { skip("anim"); continue; }
      const m = v.media; const loop = m.loop ?? sl.loop;
      add({ type: "anim", id: d.id, kind: d.kind, names: d.names, slot: sl.id, pick: v.id, ...rev(ov?.slots?.[sl.id]), media: m.type,
        ...(m.fps ? { fps: m.fps } : {}), ...(m.anchor ? { anchor: m.anchor as [number, number] } : {}), ...(m.clip ? { clip: m.clip } : {}),
        ...(typeof loop === "boolean" ? { loop } : {}),
        ...remark(sl) }, [...new Set(m.urls.map((u) => s.relOf(u)))]);
    }
  }
  for (const a of s.audio()) {
    if (a.archived || !a.takes.length) continue;
    note("audio", a, a.id, a.pick);
    if ((a.state !== "approved" && !a.stillApproved) || !a.pick) { skip("audio"); continue; }
    const t = audioTake(a, a.pick);
    if (!t) { gone({ type: "audio", id: a.id, kind: a.kind, names: a.names, pick: a.pick, ...remark(a) }, undefined, a.path, a.pick.replace(":", "/")); continue; }
    add({ type: "audio", id: a.id, kind: a.kind, names: a.names, pick: a.pick, ...rev(decided.audio.items[a.id]), ...remark(a) }, [t.path]);
  }
  for (const u of s.ui().components) {
    if (!u.variants.length || u.archived) continue;
    // an item with candidates ships only its picked candidate's files; approved without a pick is not importable yet
    const ship = filesToShip(u);
    // the picked candidate's files are gone: what is left was not approved, even when it is the only candidate now
    const pick = s.uiPick(u.id);
    const folder = u.variants.find((v) => v.candidate && v.path.split("/").at(-2) === v.candidate)?.path;
    if (u.stale?.why === "gone" && pick) { gone({ type: "ui", id: u.id, kind: "ui", names: u.names, pick, ...remark(u) }, folder && path.posix.dirname(folder), u.path.replace(/\.[^./]+$/, "")); continue; }
    note("ui", u, u.id, u.pick);
    if ((u.state !== "approved" && !u.stillApproved) || !ship) { skip("ui"); continue; }
    add({ type: "ui", id: u.id, kind: "ui", names: u.names, pick: u.pick ?? "all variants", ...rev(decided.ui?.[u.id]), ...remark(u) }, ship.map((x) => x.path));
  }
  for (const m of s.maps()) {
    note("map", m, m.id, undefined);
    const o = decided.maps?.[m.id]; const files = m.files!;
    if (m.state !== "approved") { if (files.length) skip("map"); continue; }
    if (!files.length && o?.state !== "approved") continue; // the game's own state, and it names no file there is
    const lost = Object.keys(o?.ok?.files ?? {}); // approved, and no file is left: where they were
    const it = { type: "map" as const, id: m.id, kind: "map", names: m.names, pick: "current", ...rev(o), ...remark(m) };
    if (files.length) add(it, files);
    else { const at = lost.length ? lost : [m.path]; items.push({ ...it, paths: at, files: [], missing: at }); } // a file still there is not the map any more
  }
  return { project: s.cfg.id, adapter: s.cfg.adapter, root: s.cfg.root, at: new Date().toISOString(), items, notApproved, ...(changed.length ? { changed } : {}) };
}
