import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, createElement, type ReactNode } from "react";
import { useT } from "../i18n";
import type { VersionInfo } from "../types";
import { anchorOf, drawFrame, loops, neighbours, PAUSE, shownWidth, stepFrame, VIEW, type View } from "./player";

type Media = VersionInfo["media"];
const BGS = [["checker", "▦", "viewer.checker"], ["dark", "◼", "viewer.dark"], ["white", "◻", "viewer.light"]] as const;
export type SetView = (patch: Partial<View>) => void;

export function useView(): [View, SetView] {
  const [view, setView] = useState(VIEW);
  return [view, (patch) => setView((v) => ({ ...v, ...patch }))];
}

/** Zoom, background and, behind one button, the review aids of one viewer or of both sides of a comparison. `motion`: there are frames to slow down and to ghost. */
export function ViewTools({ view, set, motion, ghost = motion, anchor }: { view: View; set: SetView; motion?: boolean; ghost?: boolean; anchor?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const { zoom, px, bg } = view;
  const active = (motion && view.speed !== 1) || (ghost && view.ghost) || (anchor && view.anchor);
  return (
    <>
      <div className="viewer-tools">
        <div className="seg" role="group" aria-label={t("viewer.zoom")}>
          {(px ? [1, 2, 4, 8] : [1, 2, 3, 4]).map((z) => <button key={z} className={zoom === z ? "on" : ""} onClick={() => set({ zoom: z })} aria-pressed={zoom === z}>{z}×</button>)}
          <button className={px ? "on" : ""} onClick={() => set({ px: !px, zoom: 1 })} aria-pressed={px} title={t("viewer.pixels")} aria-label={t("viewer.pixels")}>1:1</button>
        </div>
        <div className="seg" role="group" aria-label={t("viewer.background")}>
          {BGS.map(([b, sign, name]) => <button key={b} className={bg === b ? "on" : ""} onClick={() => set({ bg: b })} aria-pressed={bg === b} title={t(name)} aria-label={t(name)}>{sign}</button>)}
        </div>
        {(motion || ghost || anchor) && <div className="seg"><button className={active ? "on" : ""} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id} title={t("viewer.aids")} aria-label={t("viewer.aids")}>⋯</button></div>}
      </div>
      {open && <div className="viewer-aids" id={id} role="group" aria-label={t("viewer.aids")}>
        {motion && <span className="muted small" aria-hidden>{t("viewer.speed")}</span>}
        {motion && <div className="seg" role="group" aria-label={t("viewer.speed")}>
          {[1, 0.5, 0.25].map((x) => <button key={x} className={view.speed === x ? "on" : ""} onClick={() => set({ speed: x })} aria-pressed={view.speed === x} title={t("viewer.speed")}>{x}×</button>)}
        </div>}
        {ghost && <label className="check"><input type="checkbox" checked={view.ghost} onChange={(e) => set({ ghost: e.target.checked })} /> {t("viewer.ghost")}</label>}
        {anchor && <label className="check"><input type="checkbox" checked={view.anchor} onChange={(e) => set({ anchor: e.target.checked })} /> {t("viewer.anchor")}</label>}
        {ghost && view.ghost && <span className="muted small">{t("viewer.ghostHint")}</span>}
      </div>}
    </>
  );
}

/** ⏸, one frame back, the slider, one frame on. */
export function PlayBar({ at, frames, loop, moving, busy, onPlay, onSeek, children }: { at: number; frames: number; loop: boolean; moving: boolean; busy?: boolean; onPlay: () => void; onSeek: (frame: number) => void; children: ReactNode }) {
  const { t } = useT();
  const step = (by: number, sign: string, name: string) => {
    const to = stepFrame(at, by, frames, loop);
    return <button className="btn btn-ghost viewer-step" onClick={() => onSeek(to)} aria-disabled={to === at} title={t(name)} aria-label={t(name)}>{sign}</button>;
  };
  return (
    <div className="viewer-bar">
      <button className="btn btn-ghost" onClick={onPlay} aria-label={moving ? t("action.pause") : t("action.play")}>{busy ? <i className="spin" /> : moving ? "⏸" : "▶"}</button>
      {step(-1, "‹", "viewer.prevFrame")}
      <input type="range" min={0} max={frames - 1} value={at} onChange={(e) => onSeek(+e.target.value)} aria-label={t("viewer.frame", { i: at + 1, n: frames })} />
      {step(1, "›", "viewer.nextFrame")}
      <span className="muted small">{children}</span>
    </div>
  );
}

/** A cross on the anchor and the ground line through it. Laid over the picture, so it stays thin at every zoom. */
function AnchorMark({ at }: { at: [number, number] | undefined }) {
  if (!at) return null;
  const left = `${at[0] * 100}%`, top = `${at[1] * 100}%`;
  return <><i className="anchor-ground" style={{ top }} aria-hidden /><i className="anchor-cross" style={{ left, top }} aria-hidden /></>;
}

/** One frame on a canvas that changes from picture to picture without a gap. `first` stands in as a plain image until the canvas has something. */
export function FrameCanvas({ im, prev, next, first, view, maxH, smooth, anchor, label }: { im: HTMLImageElement | undefined; prev?: HTMLImageElement; next?: HTMLImageElement; first?: string; view: View; maxH: string; /** big pictures: let the browser smooth them, unless their own pixels are asked for */ smooth?: boolean; anchor?: unknown; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>();
  useLayoutEffect(() => {
    const c = canvas.current;
    if (c && drawFrame(c, im, prev, next)) setSize((s) => (s && s[0] === c.width && s[1] === c.height ? s : [c.width, c.height]));
  }, [im, prev, next, im?.complete, prev?.complete, next?.complete]);
  return (
    <>
      {!size && first && <img src={first} alt="" data-no-lightbox style={{ maxWidth: "100%", maxHeight: maxH }} />}
      <div className="frame-box" style={size ? { width: shownWidth(view, ...size, maxH) } : { display: "none" }}>
        <canvas ref={canvas} style={{ imageRendering: smooth && !view.px ? "auto" : "pixelated" }} role={label && "img"} aria-label={label} />
        {view.anchor && <AnchorMark at={anchorOf(anchor)} />}
      </div>
    </>
  );
}

function Still({ src, view, anchor }: { src: string; view: View; anchor?: unknown }) {
  const [w, setW] = useState(0);
  const px = view.px && w > 0;
  return (
    <div className="frame-box" style={{ width: px ? w * view.zoom : `${view.zoom * 100}%` }}>
      <img src={src} alt="" onLoad={(e) => setW(e.currentTarget.naturalWidth)} style={px ? { imageRendering: "pixelated" } : undefined} />
      {view.anchor && <AnchorMark at={anchorOf(anchor)} />}
    </div>
  );
}

/** Plays frames on a canvas at the real fps; also shows image / video / audio / glb / rig2d parts. */
export function Viewer({ media: mediaIn, loop: slotLoop, rig, onFrame, compact, seek }: { media: Media | undefined; /** the slot's `loop`, for a version that does not say; leave out for media that belongs to no slot */ loop?: boolean; rig?: boolean; /** pause on this frame (1-based); a new object jumps again */ seek?: { frame: number }; onFrame?: (index: number, url: string) => void; compact?: boolean }) {
  const { t } = useT();
  const [view, set] = useView();
  let media = mediaIn;
  if (media && !media.urls.length && media.rig) media = { type: "image", urls: [media.rig.body, media.rig.parts] };
  if (!media || !media.urls.length) return <div className="viewer viewer-empty muted">{t("viewer.noMedia")}</div>;

  const loop = loops(media, slotLoop), motion = media.type === "frames" && media.urls.length > 1;
  const controls = <ViewTools view={view} set={set} motion={motion} anchor={!!anchorOf(media.anchor)} />;

  if (media.type === "frames") return <div className={`viewer ${compact ? "viewer-compact" : ""}`}><FramePlayer urls={media.urls} fps={media.fps ?? 12} loop={loop} anchor={media.anchor} view={view} onFrame={onFrame} seek={seek} />{controls}</div>;
  if (media.type === "video") return <div className="viewer"><video className="viewer-media" src={media.urls[0]} controls loop={loop} playsInline /></div>;
  if (media.type === "audio") return <div className="viewer"><audio src={media.urls[0]} controls /></div>;
  if (media.type === "glb") return <div className="viewer"><Suspense fallback={<div className="muted pad">{t("app.loading")}</div>}><GlbView key={media.urls[0]} src={media.urls[0]} clip={media.clip} /></Suspense></div>;
  const [body, ...parts] = media.urls;
  return (
    <div className={`viewer ${compact ? "viewer-compact" : ""}`}>
      <div className={`stage stage-${view.bg}`}><Still src={body} view={view} anchor={media.anchor} /></div>
      {controls}
      {rig && parts.length > 0 && (
        <div className="rig-parts"><span className="muted small">{t("viewer.rigParts")} · {t("viewer.rigHint")}</span>
          <div className="row wrap">{parts.map((p, i) => <img key={i} src={p} alt="" className={`part stage-${view.bg}`} />)}</div></div>
      )}
    </div>
  );
}

function FramePlayer({ urls, fps, loop, anchor, view, onFrame, seek }: { seek?: { frame: number }; urls: string[]; fps: number; loop: boolean; anchor?: unknown; view: View; onFrame?: (i: number, url: string) => void }) {
  const { t } = useT();
  const [playing, setPlaying] = useState(true);
  const [idx, setIdx] = useState(0);
  const imgs = useRef<HTMLImageElement[]>([]);
  const [ready, setReady] = useState(false);
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const files = urls.join("\n"); // the same files in a new list (the page refreshed) keep the frame
  useEffect(() => {
    setReady(false); setIdx(0);
    let alive = true, n = 0;
    imgs.current = urls.map((u) => {
      const im = new Image();
      im.onload = im.onerror = () => { if (alive && ++n === urls.length) setReady(true); };
      im.src = u;
      return im;
    });
    return () => { alive = false; };
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (seek) { setPlaying(false); setIdx(Math.min(urls.length, Math.max(1, seek.frame)) - 1); } }, [seek]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = urls.length, ended = !loop && idx >= n - 1, moving = playing && !ended;
  useEffect(() => {
    if (!ready || !moving || n < 2) return;
    const id = setInterval(() => setIdx((i) => stepFrame(i, 1, n, loop)), 1000 / (Math.max(1, fps) * view.speed));
    return () => clearInterval(id);
  }, [ready, moving, fps, view.speed, n, loop]);
  useEffect(() => { // a clip that plays once: its last frame stays for a moment, then it starts again
    if (!ready || !playing || !ended || n < 2) return;
    const id = setTimeout(() => setIdx(0), PAUSE * 1000);
    return () => clearTimeout(id);
  }, [ready, playing, ended, n]);

  useEffect(() => { if (ready) onFrameRef.current?.(idx, urls[idx]); }, [idx, ready, urls]);

  const pic = (i: number | undefined) => (ready && i !== undefined ? imgs.current[i] : undefined);
  const [prev, next] = view.ghost ? neighbours(idx, n, loop) : [];
  return (
    <>
      <div className={`stage stage-${view.bg}`}>
        <FrameCanvas im={pic(idx)} prev={pic(prev)} next={pic(next)} first={urls[0]} view={view} maxH="296px" anchor={anchor} label={t("viewer.frame", { i: idx + 1, n })} />
      </div>
      <PlayBar at={idx} frames={n} loop={loop} moving={playing} onPlay={() => { if (!playing && ended) setIdx(0); setPlaying(!playing); }} onSeek={(i) => { setPlaying(false); setIdx(i); }}>{idx + 1}/{n} · {fps}fps</PlayBar>
    </>
  );
}

/** model-viewer. With `clip`: plays that animation of the file in a loop (no auto-rotate, so the motion reads); without: the first animation, if any, and a slow turn. */
const GlbView = lazy(async () => {
  await import("@google/model-viewer");
  return { default: ({ src, clip }: { src: string; clip?: string }) => createElement("model-viewer", {
    src, "camera-controls": true, autoplay: true, ...(clip ? { "animation-name": clip } : { "auto-rotate": true }),
    "shadow-intensity": "1", exposure: "1", "interaction-prompt": "none", class: "glb" }) };
});
