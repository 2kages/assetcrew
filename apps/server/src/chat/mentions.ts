import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { AnimSlot, EntityDetail, MentionRef } from "../../../../packages/schema/src/index.ts";
import { designDir } from "../design.ts";
import { designPointer } from "../designBrief.ts";
import { resolveProjectFile } from "../files.ts";
import { conceptRef, reviewNote } from "../../../../packages/schema/src/redo.ts";
import type { Studio } from "../studio.ts";

export class MentionError extends Error {}

export interface Resolved { text: string; images: string[]; imageFiles: string[]; blocks: string[] }

const absPath = (st: Studio, rel: string) => rel.startsWith("~overlay/") ? path.join(st.cfg.dataDir, rel.slice(9))
  : rel.startsWith("~design/") ? path.join(designDir(st.cfg), rel.slice(8)) : path.join(st.cfg.root, rel);

/** Repo-relative paths + facts for one mention. */
function facts(st: Studio, m: MentionRef): { kind?: string; id: string; slot?: string; version?: string; state: string; pick: string; paths: string[]; thumbUrl?: string; review?: string[]; notes?: string[] } {
  const pid = st.cfg.id;
  const entity = (): EntityDetail => { try { return st.detail(m.id); } catch { throw new MentionError(`unknown entity ${m.id}`); } };
  const slotOf = (d: EntityDetail): AnimSlot => { const s = d.slots.find((x) => x.id === m.slot); if (!s) throw new MentionError(`unknown slot ${m.slot} on ${m.id}`); return s; };
  const conceptPick = (d: EntityDetail) => { const p = d.concept.pick; return p ? `${p.roundId ?? `r${p.round}`}/${p.key}` : "none"; };
  const conceptPath = (d: EntityDetail) => conceptRef(d.concept.rounds, conceptPick(d))?.option?.path;
  switch (m.type) {
    case "entity": {
      const d = entity();
      return { kind: d.kind, id: d.id, state: Object.entries(d.stages).map(([k, v]) => `${k}=${v}`).join(", "), pick: `concept ${conceptPick(d)}`, review: [...reviewNote(d.concept, "concept"), ...d.slots.flatMap((s) => reviewNote(s, s.id))],
        paths: [d.path, conceptPath(d)].filter(Boolean) as string[], thumbUrl: d.thumb };
    }
    case "concept": {
      const d = entity();
      if (m.version) { // the option the person was looking at, not the pick
        const at = conceptRef(d.concept.rounds, m.version); if (!at) throw new MentionError(`unknown concept version ${m.version} for ${m.id}`);
        const o = at.option ?? at.round.options[0];
        return { kind: d.kind, id: d.id, version: at.ref, state: `concept=${d.concept.state}`, pick: conceptPick(d), review: reviewNote(d.concept), paths: [at.option?.path ?? at.round.path], thumbUrl: o?.url ?? d.thumb };
      }
      const p = conceptPath(d);
      return { kind: d.kind, id: d.id, state: `concept=${d.concept.state}`, pick: conceptPick(d), review: reviewNote(d.concept),
        paths: [p, d.concept.rounds.at(-1)?.path].filter(Boolean) as string[], thumbUrl: p ? `/files/${pid}/${p}` : d.thumb };
    }
    case "slot": case "version": {
      const d = entity(); const s = slotOf(d);
      // a slot chip carries the version the person was looking at; without one it means the pick
      const vid = m.type === "version" ? m.version : m.version || s.pick;
      const v = s.versions.find((x) => x.id === vid);
      if ((m.type === "version" || m.version) && !v) throw new MentionError(`unknown version ${m.version} for ${m.id}/${m.slot}`);
      const frames = v?.media.urls ?? [];
      const thumb = frames.length ? frames[Math.floor(frames.length / 2)] : undefined;
      return { kind: d.kind, id: d.id, slot: s.id, version: vid ?? "none", state: `slot ${s.id}=${s.state}`, pick: s.pick ?? "none", review: reviewNote(s),
        paths: [v?.path ?? d.path], thumbUrl: thumb ?? d.thumb };
    }
    case "audio": {
      const a = st.audio().find((x) => x.id === m.id); if (!a) throw new MentionError(`unknown audio ${m.id}`);
      const wave = a.takes[0] ? a.takes[0].path.replace(/\.(wav|ogg|mp3)$/i, ".png") : undefined;
      return { kind: a.kind, id: a.id, state: a.state, pick: a.pick ?? "none", review: reviewNote(a), paths: a.takes.map((t) => t.path).concat(a.takes.length ? [] : [a.path]),
        thumbUrl: wave && fs.existsSync(absPath(st, wave)) ? `/files/${pid}/${wave}` : undefined };
    }
    case "map": {
      const mp = st.maps().find((x) => x.id === m.id); if (!mp) throw new MentionError(`unknown map ${m.id}`);
      return { kind: "map", id: mp.id, state: mp.state, pick: "current", review: reviewNote(mp), paths: [mp.path, ...(mp.image ? [st.relOf(mp.image)] : [])], thumbUrl: mp.image ?? mp.thumb };
    }
    case "ui": {
      const kit = st.ui(); const c = kit.components.find((x) => x.id === m.id) ?? kit.components.find((x) => x.members?.includes(m.id)); if (!c) throw new MentionError(`unknown ui component ${m.id}`);
      const spec = c.spec ? [`spec: ${c.spec.title}${c.spec.text ? ` — ${c.spec.text}` : ""}${c.spec.states?.length ? ` (states: ${c.spec.states.join(", ")})` : ""}`] : [];
      return { kind: "ui", id: c.id, state: c.state, pick: c.pick ?? "default", review: reviewNote(c), paths: c.variants.length ? c.variants.map((v) => v.path) : [c.path], thumbUrl: c.variants[0]?.url,
        notes: [...spec, ...designPointer(kit.design)] };
    }
    default: throw new MentionError(`unknown mention type ${(m as any).type}`);
  }
}

async function thumbnail(st: Studio, url: string | undefined): Promise<{ file: string; url: string } | undefined> {
  if (!url) return undefined;
  const r = resolveProjectFile(st.cfg, url.replace(new RegExp(`^/files/${st.cfg.id}/`), "").split("?")[0]);
  if ("status" in r) return undefined;
  const key = crypto.createHash("sha1").update(`${r.file}|${fs.statSync(r.file).mtimeMs}`).digest("hex").slice(0, 16);
  const rel = `chat-tmp/${key}.jpg`; const out = path.join(st.cfg.dataDir, rel);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try { await sharp(r.file).resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).flatten({ background: "#808080" }).jpeg({ quality: 85 }).toFile(out); }
    catch { return undefined; } // audio / unreadable: no image for this mention
  }
  return { file: out, url: `/files/${st.cfg.id}/~overlay/${rel}` };
}

export async function resolveMentions(studios: Map<string, Studio>, userText: string, mentions: MentionRef[]): Promise<Resolved> {
  const blocks: string[] = []; const images: string[] = []; const imageFiles: string[] = [];
  for (const m of mentions) {
    const st = studios.get(m.project); if (!st) throw new MentionError(`unknown project ${m.project}`);
    const f = facts(st, m);
    blocks.push([
      `[@${m.label}]`,
      `project: ${st.cfg.id} (${st.cfg.root})`,
      `kind: ${f.kind ?? "-"} · id: ${f.id} · slot: ${f.slot ?? "-"} · version: ${f.version ?? "-"}`,
      `state: ${f.state} · pick: ${f.pick}`,
      ...(f.review ?? []),
      `paths: ${f.paths.length ? "" : "-"}`.trimEnd(),
      ...new Set(f.paths.map((p) => absPath(st, p))), // an item can be its own image (a map), or its folder its newest round
      ...(f.notes ?? []),
    ].join("\n").replace(/paths: \n/, "paths:\n"));
    const t = await thumbnail(st, f.thumbUrl);
    if (t) { imageFiles.push(t.file); images.push(t.url); }
  }
  return { text: blocks.length ? [userText, blocks.join("\n\n")].filter(Boolean).join("\n\n") : userText, images, imageFiles, blocks };
}
