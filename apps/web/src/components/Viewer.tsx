import { lazy, Suspense, useEffect, useRef, useState, createElement } from "react";
import { useT } from "../i18n";
import type { VersionInfo } from "../types";

type Media = VersionInfo["media"];
export type Bg = "checker" | "dark";

/** Zoom and background of one viewer, or of both sides of a comparison. */
export function ViewTools({ zoom, setZoom, bg, setBg }: { zoom: number; setZoom: (z: number) => void; bg: Bg; setBg: (b: Bg) => void }) {
  const { t } = useT();
  return (
    <div className="viewer-tools">
      <div className="seg" role="group" aria-label={t("viewer.zoom")}>
        {[1, 2, 3, 4].map((z) => <button key={z} className={zoom === z ? "on" : ""} onClick={() => setZoom(z)} aria-pressed={zoom === z}>{z}×</button>)}
      </div>
      <div className="seg">
        <button className={bg === "checker" ? "on" : ""} onClick={() => setBg("checker")} title={t("viewer.checker")}>▦</button>
        <button className={bg === "dark" ? "on" : ""} onClick={() => setBg("dark")} title={t("viewer.dark")}>◼</button>
      </div>
    </div>
  );
}

/** Plays frames on a canvas at the real fps; also shows image / video / audio / glb / rig2d parts. */
export function Viewer({ media: mediaIn, rig, onFrame, compact, seek }: { media: Media | undefined; rig?: boolean; /** pause on this frame (1-based); a new object jumps again */ seek?: { frame: number }; onFrame?: (index: number, url: string) => void; compact?: boolean }) {
  const { t } = useT();
  const [bg, setBg] = useState<Bg>("checker");
  const [zoom, setZoom] = useState(1);
  let media = mediaIn;
  if (media && !media.urls.length && media.rig) media = { type: "image", urls: [media.rig.body, media.rig.parts] };
  if (!media || !media.urls.length) return <div className="viewer viewer-empty muted">{t("viewer.noMedia")}</div>;

  const controls = <ViewTools zoom={zoom} setZoom={setZoom} bg={bg} setBg={setBg} />;

  if (media.type === "frames") return <div className={`viewer ${compact ? "viewer-compact" : ""}`}><FramePlayer urls={media.urls} fps={media.fps ?? 12} bg={bg} zoom={zoom} onFrame={onFrame} seek={seek} />{controls}</div>;
  if (media.type === "video") return <div className="viewer"><video className="viewer-media" src={media.urls[0]} controls loop playsInline /></div>;
  if (media.type === "audio") return <div className="viewer"><audio src={media.urls[0]} controls /></div>;
  if (media.type === "glb") return <div className="viewer"><Suspense fallback={<div className="muted pad">{t("app.loading")}</div>}><GlbView key={media.urls[0]} src={media.urls[0]} clip={media.clip} /></Suspense></div>;
  const [body, ...parts] = media.urls;
  return (
    <div className={`viewer ${compact ? "viewer-compact" : ""}`}>
      <div className={`stage stage-${bg}`}><img src={body} alt="" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? "100%" : "none" }} /></div>
      {controls}
      {rig && parts.length > 0 && (
        <div className="rig-parts"><span className="muted small">{t("viewer.rigParts")} · {t("viewer.rigHint")}</span>
          <div className="row wrap">{parts.map((p, i) => <img key={i} src={p} alt="" className={`part stage-${bg}`} />)}</div></div>
      )}
    </div>
  );
}

function FramePlayer({ urls, fps, bg, zoom, onFrame, seek }: { seek?: { frame: number }; urls: string[]; fps: number; bg: Bg; zoom: number; onFrame?: (i: number, url: string) => void }) {
  const { t } = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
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

  useEffect(() => {
    if (!ready || !playing || urls.length < 2) return;
    const id = setInterval(() => setIdx((i) => (i + 1) % urls.length), 1000 / Math.max(1, fps));
    return () => clearInterval(id);
  }, [ready, playing, fps, urls.length]);

  useEffect(() => {
    const c = canvas.current, im = imgs.current[idx];
    if (!c || !im || !ready) return;
    c.width = im.naturalWidth || 256; c.height = im.naturalHeight || 256;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0);
    onFrameRef.current?.(idx, urls[idx]);
  }, [idx, ready, urls]);

  return (
    <>
      <div className={`stage stage-${bg}`}>
        <canvas ref={canvas} style={zoom === 1 ? { maxWidth: "100%", maxHeight: 296, imageRendering: "pixelated" } : { width: `${zoom * 100}%`, maxWidth: "none", imageRendering: "pixelated" }} aria-label={t("viewer.frame", { i: idx + 1, n: urls.length })} />
      </div>
      <div className="viewer-bar">
        <button className="btn btn-ghost" onClick={() => setPlaying((p) => !p)} aria-label={playing ? t("action.pause") : t("action.play")}>{playing ? "⏸" : "▶"}</button>
        <input type="range" min={0} max={urls.length - 1} value={idx} onChange={(e) => { setPlaying(false); setIdx(+e.target.value); }} aria-label={t("viewer.frame", { i: idx + 1, n: urls.length })} />
        <span className="muted small">{idx + 1}/{urls.length} · {fps}fps</span>
      </div>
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
