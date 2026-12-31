import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type UIEvent } from "react";
import { useT } from "../i18n";
import type { VersionInfo } from "../types";
import { Modal } from "./common";
import { contain, isSolid, matchSubject, mixAlpha, subjectBox, type Box } from "./overlay";
import { Viewer, ViewTools, type Bg } from "./Viewer";

export const comparable = (versions: VersionInfo[]) => versions.filter((v) => v.media.urls.length > 0);
/** Frames and still images (one frame) play on the shared clock. A video or a 3D model keeps its own controls. */
export const onClock = (v: VersionInfo) => v.media.type === "frames" || v.media.type === "image";

/** The two versions to open with, in version order: the one on screen and the picked one (or its neighbour when they are the same). */
export function comparePair(ids: string[], pick: string | undefined, shown: string): [string, string] {
  const right = ids.includes(shown) ? shown : ids[ids.length - 1];
  const at = ids.indexOf(right);
  const other = pick && pick !== right && ids.includes(pick) ? pick : ids[at - 1] ?? ids[at + 1] ?? right;
  return ids.indexOf(other) < at ? [other, right] : [right, other];
}

/** Frame shown `t` seconds after both versions started. A shorter version loops, or holds its last frame when the slot plays once. */
export function frameAt(t: number, fps: number, frames: number, loop: boolean): number {
  const i = Math.floor(t * fps + 1e-6);
  return loop ? i % frames : Math.min(i, frames - 1);
}

/** Put a loaded picture on the canvas in one go. A picture that is not there yet, or broken, leaves the last one standing: false. */
export function drawFrame(c: HTMLCanvasElement | null, im: HTMLImageElement | undefined): boolean {
  if (!c || !im?.complete || !im.naturalWidth) return false;
  const ctx = c.getContext("2d"); if (!ctx) return false;
  if (c.width !== im.naturalWidth || c.height !== im.naturalHeight) { c.width = im.naturalWidth; c.height = im.naturalHeight; } // also clears
  else ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(im, 0, 0);
  return true;
}

const clip = (v: VersionInfo) => {
  const urls = v.media.type === "frames" ? v.media.urls : v.media.urls.slice(0, 1);
  const fps = Math.max(1, v.media.fps ?? 12);
  return { urls, fps, seconds: urls.length / fps };
};

interface CompareProps {
  versions: VersionInfo[]; pair: [string, string];
  loop?: boolean; pick?: string; approved?: boolean;
  /** version that is sent back and unanswered */ sent?: string;
  /** name shown for a version id */ name?: (id: string) => string;
  /** ids that are only there to compare with (the concept of an animation): they are not approved or sent back here */ reference?: (id: string) => boolean;
  /** hand the two on screen to an agent */ onAsk?: (left: string, right: string) => void;
  onApprove: (version: string) => void; onRedo: (version: string) => void;
}
type Mode = "side" | "overlay" | "blink";

/** Two versions of one item side by side, played by one clock, with one zoom and one background. Both restart together when the longer one ends. */
export function CompareVersions({ title, onClose, ...p }: CompareProps & { title: string; onClose: () => void }) {
  const { t } = useT();
  return <Modal title={t("anim.compareTitle", { name: title })} onClose={onClose} wide><ComparePlayer {...p} /></Modal>;
}

function ComparePlayer({ versions: all, pair: first, loop, pick, approved, sent, name = (id) => id, reference = () => false, onAsk, onApprove, onRedo }: CompareProps) {
  const { t } = useT();
  const versions = comparable(all);
  const [pair, setPair] = useState(first);
  const sides = pair.map((id) => versions.find((v) => v.id === id) ?? versions[0]);
  const clips = sides.map(clip);
  const timed = clips.filter((_, i) => onClock(sides[i]));
  const cycle = Math.max(...timed.map((c) => c.seconds), 1 / 12);
  const fps = Math.max(...timed.map((c) => c.fps), 1);
  const steps = Math.max(1, Math.round(cycle * fps));
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [bg, setBg] = useState<Bg>("checker");
  const [mode, setMode] = useState<Mode>("side");
  const pics = useRef(new Map<string, HTMLImageElement>());
  const [loaded, setLoaded] = useState<string>();

  // both versions are loaded before the clock starts, so neither gets a head start; until then each side keeps the picture it has
  const key = timed.flatMap((c) => c.urls).join("\n");
  const ready = loaded === key;
  useEffect(() => {
    let alive = true;
    setTime(0);
    const wait = key.split("\n").filter(Boolean).map((u) => {
      let im = pics.current.get(u);
      if (!im) { im = new Image(); im.src = u; pics.current.set(u, im); }
      // loaded is enough to draw; decode() can take seconds to answer on a busy machine. Broken: drawFrame skips it.
      const pic = im;
      return pic.complete ? undefined : new Promise<void>((done) => { pic.addEventListener("load", () => done(), { once: true }); pic.addEventListener("error", () => done(), { once: true }); });
    });
    void Promise.all(wait).then(() => { if (alive) setLoaded(key); });
    return () => { alive = false; };
  }, [key]);
  const moving = ready && playing && steps > 1;
  useEffect(() => {
    if (!moving) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const dt = Math.max(0, now - last) / 1000; last = now;
      setTime((x) => (x + dt) % cycle);
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [moving, cycle]);

  /** Zoomed in, both sides show the same spot. */
  const follow = (e: UIEvent<HTMLDivElement>) => {
    const a = e.target as HTMLElement; if (!a.classList.contains("stage")) return;
    const part = (at: number, size: number, view: number) => (size > view ? at / (size - view) : 0);
    const x = part(a.scrollLeft, a.scrollWidth, a.clientWidth), y = part(a.scrollTop, a.scrollHeight, a.clientHeight);
    for (const b of e.currentTarget.querySelectorAll<HTMLElement>(".stage")) if (b !== a) {
      const left = x * (b.scrollWidth - b.clientWidth), top = y * (b.scrollHeight - b.clientHeight);
      if (Math.abs(b.scrollLeft - left) > 1.5 || Math.abs(b.scrollTop - top) > 1.5) b.scrollTo(left, top);
    }
  };
  const step = Math.min(steps - 1, Math.floor(time * fps + 1e-6));
  const canStack = sides.every(onClock), view = canStack ? mode : "side";
  const shot = (i: number) => pics.current.get(clips[i].urls[frameAt(time, clips[i].fps, clips[i].urls.length, sides[i].media.loop ?? !!loop)]);
  return (
    <>
      {canStack && <div className="row gap wrap cmp-modes">
        <div className="seg" role="group" aria-label={t("compare.mode")}>{(["side", "overlay", "blink"] as const).map((m) => <button key={m} className={view === m ? "on" : ""} aria-pressed={view === m} onClick={() => setMode(m)}>{t(`compare.${m}`)}</button>)}</div>
        {view !== "side" && <span className="muted small">{t("compare.drag")}</span>}
      </div>}
      {view !== "side" && ready && <Stack key={pair.join("|")} left={shot(0)} right={shot(1)} start={[pics.current.get(clips[0].urls[0]), pics.current.get(clips[1].urls[0])]} fit={sides.some((v) => reference(v.id))}
        blink={view === "blink"} names={[name(sides[0].id), name(sides[1].id)]} bg={bg} zoom={zoom} />}
      <div className="cmp" onScrollCapture={follow}>
        {sides.map((v, i) => {
          const c = clips[i], at = frameAt(time, c.fps, c.urls.length, v.media.loop ?? !!loop), picked = pick === v.id;
          return (
            <section key={i} className={`org-cand-col${picked ? " on" : ""}`} aria-label={name(v.id)}>
              <div className="row gap wrap">
                <select value={v.id} aria-label={t("anim.version")} onChange={(e) => setPair((p) => (i === 0 ? [e.target.value, p[1]] : [p[0], e.target.value]))}>
                  {versions.map((x) => <option key={x.id} value={x.id}>{pick === x.id ? "★ " : ""}{name(x.id)}</option>)}</select>
                {onClock(v) && c.urls.length > 1 && <span className="muted small">{at + 1}/{c.urls.length} · {c.fps}fps</span>}
              </div>
              {view !== "side" ? null : onClock(v)
                ? <Picture im={pics.current.get(c.urls[at])} first={c.urls[0]} broken={ready && c.urls.every((u) => !pics.current.get(u)?.naturalWidth)} busy={!ready} zoom={zoom} bg={bg} />
                : <Viewer media={v.media} />}
              {reference(v.id) ? <div className="row"><span className="badge">{t("compare.reference")}</span></div> : <div className="row gap wrap">
                {picked && approved
                  ? <span className="badge badge-approved">✓ {t("state.approved")}</span>
                  : <button className="btn btn-ok" onClick={() => onApprove(v.id)}>✓ {t("action.approveThis", { id: name(v.id) })}</button>}
                {sent === v.id
                  ? <span className="badge badge-redo">↺ {t("review.sentBack", { id: name(v.id) })}</span>
                  : <button className="btn" onClick={() => onRedo(v.id)}>↺ {t("action.sendBackThis", { id: name(v.id) })}</button>}
              </div>}
            </section>
          );
        })}
      </div>
      {timed.length > 0 && <div className="viewer org-compare-foot">
        {steps > 1 && <div className="viewer-bar">
          <button className="btn btn-ghost" onClick={() => setPlaying(!playing)} aria-label={playing ? t("action.pause") : t("action.play")}>{ready ? (playing ? "⏸" : "▶") : <i className="spin" />}</button>
          <input type="range" min={0} max={steps - 1} value={step} aria-label={t("viewer.frame", { i: step + 1, n: steps })}
            onChange={(e) => { setPlaying(false); setTime(+e.target.value / fps); }} />
          <span className="muted small">{time.toFixed(1)}s / {cycle.toFixed(1)}s</span>
        </div>}
        <ViewTools zoom={zoom} setZoom={setZoom} bg={bg} setBg={setBg} />
        {onAsk && <button className="btn" onClick={() => onAsk(sides[0].id, sides[1].id)}>@ {t("compare.ask")}</button>}
      </div>}
    </>
  );
}

/** One side: a canvas that changes from picture to picture without a gap. The first frame is a plain image until the canvas has something. */
function Picture({ im, first, broken, busy, zoom, bg }: { im: HTMLImageElement | undefined; first: string; broken: boolean; busy: boolean; zoom: number; bg: Bg }) {
  const { t } = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useLayoutEffect(() => { if (drawFrame(canvas.current, im)) setDrawn(true); }, [im, busy]);
  const size = zoom === 1 ? { maxWidth: "100%", maxHeight: "50vh" } : { width: `${zoom * 100}%`, maxWidth: "none" };
  return (
    <div className={`stage stage-${bg} cmp-stage`} aria-busy={busy} data-no-lightbox>
      {broken && <span className="muted small">{t("lightbox.failed")}</span>}
      {!drawn && !broken && <img src={first} alt="" style={size} />}
      <canvas ref={canvas} style={{ ...size, imageRendering: im && im.naturalWidth > 512 ? "auto" : "pixelated", ...(drawn && !broken ? {} : { display: "none" }) }} />
    </div>
  );
}

const W = 960, H = 640;
/** Subject of a picture and whether it is `solid`, found on a small copy of its first frame so it does not jump while the clip plays. */
function subjectOf(im: HTMLImageElement | undefined): Box & { solid?: boolean } {
  const whole = { x: 0, y: 0, w: 1, h: 1 }; if (!im?.naturalWidth) return whole;
  const s = Math.min(1, 160 / Math.max(im.naturalWidth, im.naturalHeight)); const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(im.naturalWidth * s)); c.height = Math.max(1, Math.round(im.naturalHeight * s));
  const ctx = c.getContext("2d", { willReadFrequently: true }); if (!ctx) return whole;
  try { ctx.drawImage(im, 0, 0, c.width, c.height); const { data } = ctx.getImageData(0, 0, c.width, c.height); return { ...subjectBox(data, c.width, c.height), solid: isSolid(data) }; } catch { return whole; }
}

/**
 * Both pictures over each other, with a slider, or taking turns. `fit`: one of them is a reference drawn at another size, so its
 * subject is put on the other's: a starting point the person corrects by dragging, sizing and mirroring. Two versions of one
 * animation are never fitted, so a shift between them stays visible.
 */
function Stack({ left, right, start, fit, blink, names, bg, zoom }: { left?: HTMLImageElement; right?: HTMLImageElement; start: [HTMLImageElement | undefined, HTMLImageElement | undefined]; fit: boolean; blink: boolean; names: [string, string]; bg: Bg; zoom: number }) {
  const { t } = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [boxes] = useState(() => [subjectOf(start[0]), subjectOf(start[1])] as const);
  const [mix, setMix] = useState(50);
  const [turn, setTurn] = useState(0);
  const [mirror, setMirror] = useState(false);
  const [size, setSize] = useState(100);
  const [move, setMove] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!blink) return;
    const id = setInterval(() => setTurn((x) => 1 - x), 600);
    return () => clearInterval(id);
  }, [blink]);
  const [a, b] = blink ? (turn ? [0, 1] : [1, 0]) : mixAlpha(mix, boxes[1].solid);
  useLayoutEffect(() => {
    const c = canvas.current, ctx = c?.getContext("2d"); if (!c || !ctx) return;
    ctx.clearRect(0, 0, W, H);
    const r = right?.naturalWidth ? contain(right.naturalWidth, right.naturalHeight, W, H) : { x: 0, y: 0, w: W, h: H };
    if (left?.naturalWidth && a > 0) {
      const box = mirror ? { ...boxes[0], x: 1 - boxes[0].x - boxes[0].w } : boxes[0];
      const l = fit ? matchSubject(left.naturalWidth, left.naturalHeight, box, r, boxes[1]) : contain(left.naturalWidth, left.naturalHeight, W, H);
      const k = size / 100, ground = l.y + l.h * (box.y + box.h), mid = l.x + l.w * (box.x + box.w / 2); // size around the feet
      const x = mid - (mid - l.x) * k + move.x, y = ground - (ground - l.y) * k + move.y, w = l.w * k, h = l.h * k;
      ctx.save(); ctx.globalAlpha = a;
      if (mirror) { ctx.translate(2 * x + w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(left, x, y, w, h); ctx.restore();
    }
    if (right?.naturalWidth && b > 0) { ctx.save(); ctx.globalAlpha = b; ctx.drawImage(right, r.x, r.y, r.w, r.h); ctx.restore(); }
  }, [left, right, a, b, mirror, size, move, fit, boxes]);
  const pull = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    const k = W / e.currentTarget.getBoundingClientRect().width; const { x, y } = drag.current; drag.current = { x: e.clientX, y: e.clientY };
    setMove((m) => ({ x: m.x + (e.clientX - x) * k, y: m.y + (e.clientY - y) * k }));
  };
  const drop = () => { drag.current = null; };
  const nudge = (e: KeyboardEvent<HTMLCanvasElement>) => {
    const to = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!to) return;
    e.preventDefault(); const k = e.shiftKey ? 20 : 3; setMove((m) => ({ x: m.x + to[0] * k, y: m.y + to[1] * k }));
  };
  return (
    <div className="viewer cmp-stack">
      <div className={`stage stage-${bg} cmp-stage`} data-no-lightbox>
        <canvas ref={canvas} width={W} height={H} style={zoom === 1 ? { maxWidth: "100%", maxHeight: "50vh" } : { width: `${zoom * 100}%`, maxWidth: "none", touchAction: "auto" }} role="img" tabIndex={0} aria-label={`${names[0]} / ${names[1]}. ${t("compare.drag")}`} onKeyDown={nudge}
          onPointerDown={(e) => { if (zoom > 1 && e.pointerType === "touch") return; /* a finger scrolls the zoomed picture */ drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop} />
      </div>
      <div className="row gap wrap">
        {blink ? <span className="badge">{names[turn ? 1 : 0]}</span>
          : <label className="cmp-mix"><span className="small">{names[0]}</span><input type="range" min={0} max={100} value={mix} aria-label={t("compare.mix")} onChange={(e) => setMix(+e.target.value)} /><span className="small">{names[1]}</span></label>}
        <button className={`btn ${mirror ? "btn-primary" : ""}`} aria-pressed={mirror} onClick={() => setMirror(!mirror)}>⇋ {t("compare.mirror", { name: names[0] })}</button>
        <label className="cmp-mix"><span className="small">{t("compare.size", { name: names[0] })}</span><input type="range" min={40} max={220} value={size} onChange={(e) => setSize(+e.target.value)} /></label>
        <button className="btn btn-ghost" onClick={() => { setMove({ x: 0, y: 0 }); setSize(100); setMirror(false); }}>{t("compare.reset")}</button>
      </div>
    </div>
  );
}
