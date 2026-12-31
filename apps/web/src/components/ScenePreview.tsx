import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { conceptRef, holds } from "../../../../packages/schema/src/redo";
import { useApi } from "../api/hooks";
import { useT } from "../i18n";
import { pickName, seg, type EntityDetail, type EntitySummary, type MapItem, type RedoInfo, type ReviewState, type VersionInfo } from "../types";
import { Modal, StateBadge } from "./common";
import { clip, onClock, subjectOf } from "./CompareVersions";
import { drawFrame, frameAt, loops as looping, PAUSE } from "./player";
import type { Box } from "./overlay";

/** Maps with something to draw: one picture, or tiles with the size they add up to. */
export const sceneMaps = (maps: MapItem[] | undefined) => (maps ?? []).filter((m) => m.image || (m.tiles?.length && m.size));
/** Frames and still images can stand on a map. A 2D rig is an atlas of parts, not a figure. */
export const canStand = (v: VersionInfo | undefined): v is VersionInfo => !!v && onClock(v) && v.media.urls.length > 0 && !v.media.rig;

export const sceneFrame = (t: number, fps: number, frames: number, loop: boolean): number => frameAt(loop ? t : t % (frames / fps + PAUSE), fps, frames, loop);

/** The point of the picture that stands on the ground, as fractions of its size: the version's anchor, else the bottom centre of the subject. */
export const footOf = (anchor: [number, number] | undefined, box: Box): [number, number] =>
  anchor?.length === 2 && anchor.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ? anchor : [box.x + box.w / 2, box.y + box.h];

/** Where the feet are, as fractions of the map, and how tall the subject is in % of the map's height. */
export interface Spot { x: number; y: number; size: number; mirror: boolean }
/** The figure a press at `p` takes: the nearest one whose body is there, else the one already chosen. `ratio` = map width / height. */
export function grabbed(spots: Spot[], p: { x: number; y: number }, ratio: number, chosen: number): number {
  let best = chosen, near = Infinity;
  spots.forEach((s, i) => {
    const h = s.size / 100, d = Math.hypot((p.x - s.x) * ratio, p.y - (s.y - h / 2));
    if (d <= h * 0.6 && d < near) { near = d; best = i; }
  });
  return best;
}

const SIZE = 20;
const sizeKey = (pid: string, id: string) => `assetcrew:scene:${pid}/${id}`;
export function sizeOf(pid: string, id: string): number {
  try { const n = Number(localStorage.getItem(sizeKey(pid, id))); return n >= 1 && n <= 100 ? n : SIZE; } catch { return SIZE; }
}
export function keepSize(pid: string, id: string, size: number) {
  try { localStorage.setItem(sizeKey(pid, id), String(size)); } catch { /* blocked: the size lasts until the dialog closes */ }
}

/** The review state of one version. An item's own state can be about another one: a new version waits, or was sent back, beside the approved one. */
function stateOf(x: { state: ReviewState } & RedoInfo, pick: string | undefined, id: string): ReviewState {
  if (id === x.stillApproved || (x.state === "approved" && id === pick)) return "approved";
  if (x.redoOn) return holds(x.redoOn, id) ? "redo" : "pending";
  return x.state === "approved" ? "pending" : x.state;
}
/** What an entity looks like beside another one: an approved animation, else any animation, else the chosen or newest concept. */
export function standIn(d: EntityDetail): { version: VersionInfo; loop?: boolean; state: ReviewState } | undefined {
  const clips = d.slots.flatMap((s) => { const v = s.versions.find((x) => x.id === s.pick) ?? s.versions.at(-1); return canStand(v) ? [{ version: v, loop: s.loop, state: stateOf(s, s.pick, v.id) }] : []; });
  const hit = clips.find((c) => c.state === "approved") ?? clips[0]; if (hit) return hit;
  const { pick, rounds } = d.concept;
  const at = pick && conceptRef(rounds, `${pick.roundId ?? `r${pick.round}`}/${pick.key}`), last = rounds.at(-1);
  const [round, option] = at?.option ? [at.round, at.option] : [last, last?.options[0]]; if (!round || !option) return undefined;
  const id = `${round.id}/${option.key}`;
  return { version: { id: option.key, path: option.path, media: { type: "image", urls: [option.url] } }, state: stateOf(d.concept, at?.option && id, id) };
}

/** One version standing on one of the project's maps. A look only: nothing is saved but the size, in this browser. */
export function ScenePreview({ pid, id, name, version, loop, maps, title, onClose }: { pid: string; id: string; name: string; version: VersionInfo; loop?: boolean; maps: MapItem[]; title: string; onClose: () => void }) {
  const { t, lang } = useT();
  const [mapId, setMapId] = useState(maps[0]?.id);
  const map = maps.find((m) => m.id === mapId) ?? maps[0];
  const [shape, setShape] = useState<{ url: string; w: number; h: number }>(); // of the map picture, once it is loaded
  const [broken, setBroken] = useState<string>();
  const [playing, setPlaying] = useState(true);
  const [chosen, setChosen] = useState(0);
  const [spots, setSpots] = useState<[Spot, Spot]>(() => [{ x: 0.5, y: 0.7, size: sizeOf(pid, id), mirror: false }, { x: 0.65, y: 0.7, size: SIZE, mirror: false }]);
  const [mateId, setMateId] = useState("");
  const others = useApi<EntitySummary[]>(`/api/p/${seg(pid)}/entities`);
  const detail = useApi<EntityDetail>(mateId ? `/api/p/${seg(pid)}/entities/${seg(mateId)}` : null);
  const loaded = detail.data?.id === mateId ? detail.data : undefined;
  const mate = loaded && standIn(loaded);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => stage.current?.focus({ preventScroll: true }), []); // the arrow keys work at once

  const on = mate ? chosen : 0, spot = spots[on];
  const names = [name, loaded ? pickName(loaded.names, lang, loaded.id) : ""];
  const change = (i: number, to: (s: Spot) => Partial<Spot>) => setSpots((all) => all.map((s, k) => (k === i ? { ...s, ...to(s) } : s)) as [Spot, Spot]);
  const walk = (i: number, dx: number, dy: number) => change(i, (s) => ({ x: Math.min(1, Math.max(0, s.x + dx)), y: Math.min(1, Math.max(0, s.y + dy)) }));
  const [w, h] = map?.image ? (shape?.url === map.image ? [shape.w, shape.h] : []) : map?.size ?? [];
  const at = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (!w || !h || !e.isPrimary) return;
    const p = at(e); drag.current = p; e.currentTarget.setPointerCapture(e.pointerId);
    if (mate) setChosen(grabbed(spots, p, w / h, on));
  };
  const pull = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current; if (!from || !e.isPrimary) return;
    const p = at(e); drag.current = p; walk(on, p.x - from.x, p.y - from.y);
  };
  const drop = () => { drag.current = null; };
  const nudge = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!to) return;
    e.preventDefault(); const k = e.shiftKey ? 0.04 : 0.005; walk(on, to[0] * k, to[1] * k);
  };
  const pct = (v: number, of: number) => (v / of) * 100 + "%";
  if (!map) return null;
  return (
    <Modal wide title={title} onClose={onClose}>
      <div className="viewer">
        <div className="row gap wrap">
          <label className="scene-pick"><span className="small">{t("scene.map")}</span>
            <select value={map.id} onChange={(e) => setMapId(e.target.value)}>{maps.map((m) => <option key={m.id} value={m.id}>{pickName(m.names, lang, m.id)}</option>)}</select></label>
          <label className="scene-pick"><span className="small">{t("scene.beside")}</span>
            <select value={mateId} onChange={(e) => { const next = e.target.value; setMateId(next); setChosen(0); if (next) change(1, () => ({ size: sizeOf(pid, next), mirror: false })); }}>
              <option value="">{t("scene.nobody")}</option>
              {others.data?.filter((x) => x.id !== id).map((x) => <option key={x.id} value={x.id}>{pickName(x.names, lang, x.id)}</option>)}</select></label>
          {mate && <StateBadge state={mate.state} />}
          {loaded && !mate && <span className="muted small">{t("scene.noPicture")}</span>}
        </div>
        <div className="mapstage stage-dark" data-no-lightbox>
          <div ref={stage} className="scene" role="group" tabIndex={0} aria-label={`${names[on]}. ${t("scene.drag")}`} aria-busy={!w && broken !== map.image}
            style={w && h ? { aspectRatio: `${w} / ${h}`, width: `min(100%, calc(60vh * ${w / h}))` } : undefined}
            onKeyDown={nudge} onPointerDown={press} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop}>
            {map.image
              ? <img key={map.image} src={map.image} alt="" draggable={false} onError={() => setBroken(map.image)} onLoad={(e) => setShape({ url: map.image!, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
              : w && h && map.tiles?.map((tl) => <img key={tl.url} src={tl.url} alt="" draggable={false} style={{ left: pct(tl.x, w), top: pct(tl.y, h), width: pct(tl.w, w), height: pct(tl.h, h) }} />)}
            {broken && broken === map.image && <span className="muted small">{t("lightbox.failed")}</span>}
            {!!w && <Figure key={version.media.urls.join()} version={version} loop={loop} spot={spots[0]} playing={playing} />}
            {!!w && mate && <Figure key={mate.version.media.urls.join()} version={mate.version} loop={mate.loop} spot={spots[1]} playing={playing} />}
          </div>
        </div>
        <div className="row gap wrap">
          <button className="btn btn-ghost" onClick={() => setPlaying(!playing)} aria-label={playing ? t("action.pause") : t("action.play")}>{playing ? "⏸" : "▶"}</button>
          {mate && <div className="seg" role="group" aria-label={t("scene.move")}>{names.map((n, i) => <button key={i} className={on === i ? "on" : ""} aria-pressed={on === i} onClick={() => setChosen(i)}>{n}</button>)}</div>}
          <label className="cmp-mix"><span className="small">{t("compare.size", { name: names[on] })}</span>
            <input type="range" min={1} max={100} value={spot.size} onChange={(e) => { const size = +e.target.value; change(on, () => ({ size })); keepSize(pid, on ? mateId : id, size); }} />
            <span className="muted small">{spot.size}%</span></label>
          <button className={`btn ${spot.mirror ? "btn-primary" : ""}`} aria-pressed={spot.mirror} onClick={() => change(on, (s) => ({ mirror: !s.mirror }))}>⇋ {t("compare.mirror", { name: names[on] })}</button>
        </div>
        <span className="muted small">{t("scene.drag")} {t("scene.sizeHint")}</span>
      </div>
    </Modal>
  );
}

/** One version on its feet at `spot`. It starts when all its pictures are there, so no frame is missing. */
function Figure({ version, loop, spot, playing }: { version: VersionInfo; loop?: boolean; spot: Spot; playing: boolean }) {
  const { t } = useT();
  const { urls, fps } = clip(version), loops = looping(version.media, !!loop);
  const canvas = useRef<HTMLCanvasElement>(null);
  const time = useRef(0);
  const [pics, setPics] = useState<HTMLImageElement[]>();
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 1, h: 1 });
  const [frame, setFrame] = useState(0);
  useEffect(() => { // the caller gives another set of files another key
    let alive = true, left = urls.length;
    const all = urls.map((u) => {
      const im = new Image();
      im.onload = im.onerror = () => { if (--left || !alive) return; setBox(subjectOf(all[0])); setPics(all); };
      im.src = u; return im;
    });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pics || !playing || pics.length < 2) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      time.current += Math.max(0, now - last) / 1000; last = now;
      setFrame(sceneFrame(time.current, fps, pics.length, loops));
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [pics, playing, fps, loops]);
  useLayoutEffect(() => { drawFrame(canvas.current, pics?.[frame]); }, [pics, frame]);
  const [fx, fy] = footOf(version.media.anchor, box);
  const place = { left: spot.x * 100 + "%", top: spot.y * 100 + "%", zIndex: Math.round(spot.y * 1000) }; // the lower one stands in front
  if (pics?.every((im) => !im.naturalWidth)) return <span className="scene-figure muted small" style={place}>{t("lightbox.failed")}</span>;
  return <canvas ref={canvas} className="scene-figure" aria-hidden style={{ ...place, height: spot.size / box.h + "%", visibility: pics ? undefined : "hidden",
    transformOrigin: `${fx * 100}% ${fy * 100}%`, transform: `translate(${-fx * 100}%, ${-fy * 100}%)${spot.mirror ? " scaleX(-1)" : ""}`, imageRendering: pics && pics[0].naturalHeight <= 128 ? "pixelated" : "auto" }} />;
}
