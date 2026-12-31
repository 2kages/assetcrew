import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { mediaOfPath } from "../tools/helpers";
import { openTools } from "../tools/ToolDialog";

/**
 * App-wide image viewer: click any <img> to open it full size, zoom (wheel, pinch, +/−, double-click), pan (drag),
 * ←/→ to step through the other images on the page. Skipped: images inside plugin mounts / `[data-no-lightbox]`,
 * and images inside in-app links or buttons (cards, pickers) — those keep their own click; call openImage() for them.
 */

const OPEN = "lightbox:open";
type Detail = { src: string; list?: string[] };

/** Open the viewer from code (buttons, cards). `list` enables ←/→ between those images. */
export function openImage(src: string, list?: string[]) {
  window.dispatchEvent(new CustomEvent<Detail>(OPEN, { detail: { src: fullSrc(src), list: list?.map(fullSrc) } }));
}

/** Thumbnails are the same URL with `w=` (/files, /api/chat/image, chat attachments): drop it for the full image. */
export function fullSrc(src: string): string {
  if (!src || src.startsWith("data:") || src.startsWith("blob:")) return src;
  try {
    const u = new URL(src, location.href);
    if (u.origin !== location.origin) return src;
    u.searchParams.delete("w");
    return u.pathname + (u.search === "?" ? "" : u.search) + u.hash;
  } catch { return src; }
}

const SKIP = ".plugin-mount, .ie, [data-no-lightbox], .lightbox";

/** The full-size URL a click on this image should open, or null when the click belongs to something else. */
function srcFor(img: HTMLImageElement): string | null {
  if (!img.currentSrc && !img.src) return null;
  if (img.closest(SKIP)) return null;
  const wrap = img.closest("a, button");
  if (wrap instanceof HTMLAnchorElement && wrap.target === "_blank" && wrap.href) return fullSrc(wrap.getAttribute("href")!);
  if (wrap) return null;
  return fullSrc(img.getAttribute("src") ?? img.currentSrc);
}

function pageImages(): string[] {
  const out: string[] = [];
  for (const im of document.querySelectorAll<HTMLImageElement>("#root img")) {
    const s = srcFor(im);
    if (s && !out.includes(s) && im.getBoundingClientRect().width > 0) out.push(s);
  }
  return out;
}

export function ImageLightbox() {
  const [state, setState] = useState<{ list: string[]; i: number } | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const img = e.target instanceof HTMLImageElement ? e.target : null;
      const src = img && srcFor(img);
      if (!src) return;
      e.preventDefault(); e.stopPropagation();
      const list = pageImages();
      const i = list.indexOf(src);
      setState(i < 0 ? { list: [src], i: 0 } : { list, i });
    };
    const onOpen = (e: Event) => {
      const { src, list } = (e as CustomEvent<Detail>).detail;
      const l = list?.length ? list : [src];
      setState({ list: l, i: Math.max(0, l.indexOf(src)) });
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener(OPEN, onOpen);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener(OPEN, onOpen); };
  }, []);

  if (!state) return null;
  return <Lightbox key={state.list[state.i]} list={state.list} i={state.i} onIndex={(i) => setState({ ...state, i })} onClose={() => setState(null)} />;
}

const MIN = 0.05, MAX = 32;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z));

function Lightbox({ list, i, onIndex, onClose }: { list: string[]; i: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { t } = useT();
  const src = list[i];
  const fileRef = studioFile(src, import.meta.env.MODE === "demo" ? new URL("./", location.href).pathname : "/");
  const stage = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const [bg, setBg] = useState<"checker" | "dark" | "light">("checker");
  const fitZ = useRef(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const moved = useRef(false);
  /** The press began beside the picture. Noted at pointerdown: once the stage has captured the pointer, pointerup always targets the stage. */
  const beside = useRef(false);

  const fit = useCallback(() => {
    const el = stage.current;
    if (!el || !nat) return;
    const z = Math.min(1, (el.clientWidth - 32) / nat.w, (el.clientHeight - 32) / nat.h);
    fitZ.current = z > 0 ? z : 1;
    setView({ z: fitZ.current, x: 0, y: 0 });
  }, [nat]);
  useLayoutEffect(fit, [fit]);

  /** Zoom to `z`, keeping the point under (cx, cy) (stage coords, centre = 0,0) still. */
  const zoomAt = useCallback((z: number, cx = 0, cy = 0) => {
    setView((v) => {
      const nz = clamp(z), k = nz / v.z;
      return { z: nz, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  }, []);
  const rel = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2] as const;
  };

  const step = useCallback((d: number) => { if (list.length > 1) onIndex((i + d + list.length) % list.length); }, [i, list.length, onIndex]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "+" || e.key === "=") setView((v) => ({ ...v, z: clamp(v.z * 1.25) }));
      else if (e.key === "-") setView((v) => ({ ...v, z: clamp(v.z / 1.25) }));
      else if (e.key === "0") fit();
      else if (e.key === "1") setView({ z: 1, x: 0, y: 0 });
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose, step, fit]);

  // Wheel must be non-passive to stop the page from scrolling behind.
  useEffect(() => {
    const el = stage.current!;
    const w = (e: WheelEvent) => {
      e.preventDefault();
      const [cx, cy] = rel(e);
      setView((v) => {
        const nz = clamp(v.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))), k = nz / v.z;
        return { z: nz, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
      });
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, []);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    beside.current = e.target === stage.current;
    stage.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true;
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const [cx, cy] = rel({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      zoomAt(pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d, cx, cy);
    } else if (pointers.current.size === 1) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onUp = (e: React.PointerEvent) => {
    const wasDrag = moved.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    // A plain click on the empty backdrop closes, like other modals.
    if (!wasDrag && pointers.current.size === 0 && beside.current) onClose();
  };
  const onDouble = (e: React.MouseEvent) => {
    const [cx, cy] = rel(e);
    if (Math.abs(view.z - fitZ.current) < 0.01) zoomAt(Math.max(1, fitZ.current * 2.5), cx, cy);
    else fit();
  };

  const pct = Math.round(view.z * 100);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={t("lightbox.title")}>
      <div className="lb-bar">
        <span className="lb-name mono small" title={src}>{decodeURIComponent(src.split("?")[0].split("/").pop() ?? "")}</span>
        {nat && <span className="muted small">{nat.w}×{nat.h}</span>}
        {list.length > 1 && <span className="muted small">{i + 1}/{list.length}</span>}
        <span className="grow" />
        <div className="seg">
          <button onClick={() => zoomAt(view.z / 1.25)} aria-label={t("lightbox.zoomOut")} title={t("lightbox.zoomOut") + " (−)"}>−</button>
          <button className="lb-pct" onClick={() => setView({ z: 1, x: 0, y: 0 })} title={t("lightbox.actual") + " (1)"}>{pct}%</button>
          <button onClick={() => zoomAt(view.z * 1.25)} aria-label={t("lightbox.zoomIn")} title={t("lightbox.zoomIn") + " (+)"}>+</button>
          <button onClick={fit} title={t("lightbox.fit") + " (0)"}>{t("lightbox.fit")}</button>
        </div>
        <div className="seg">
          <button className={bg === "checker" ? "on" : ""} onClick={() => setBg("checker")} title={t("viewer.checker")}>▦</button>
          <button className={bg === "dark" ? "on" : ""} onClick={() => setBg("dark")} title={t("viewer.dark")}>◼</button>
          <button className={bg === "light" ? "on" : ""} onClick={() => setBg("light")} title={t("lightbox.light")}>◻</button>
        </div>
        {fileRef && <button className="btn" title={t("tools.openOn")} onClick={() => { onClose(); openTools({ pid: fileRef.pid, ref: { kind: "file", path: fileRef.path }, media: "image", label: fileRef.path.split("/").pop() ?? fileRef.path, thumb: src }); }}>🛠 {t("tools.button")}</button>}
        <a className="btn btn-ghost" href={src} target="_blank" rel="noopener noreferrer" title={t("lightbox.newTab")}>↗</a>
        <button className="btn btn-ghost" onClick={onClose} aria-label={t("app.close")} title={t("app.close") + " (Esc)"}>✕</button>
      </div>
      <div ref={stage} className={`lb-stage lb-${bg}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDouble}>
        {failed ? <div className="muted">{t("lightbox.failed")}</div> : (
          <img src={src} alt="" draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => setFailed(true)}
            style={{ transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.z})`, imageRendering: view.z >= 2 ? "pixelated" : "auto", visibility: nat ? "visible" : "hidden" }} />
        )}
        {list.length > 1 && <>
          <button className="lb-nav lb-prev" onClick={() => step(-1)} aria-label={t("lightbox.prev")}>‹</button>
          <button className="lb-nav lb-next" onClick={() => step(1)} aria-label={t("lightbox.next")}>›</button>
        </>}
      </div>
      <div className="lb-hint muted small">{t("lightbox.hint")}</div>
    </div>
  );
}

/** Project + path of a /files/<project>/<path> image URL (tools can run on it), else null. `base`: the folder of the page; the online demo keeps its files under it, the studio at "/". */
export function studioFile(src: string, base = "/"): { pid: string; path: string } | null {
  if (!src.startsWith(`${base}files/`)) return null;
  const m = /^files\/([^/?#]+)\/([^?#]+)/.exec(src.slice(base.length));
  if (!m) return null;
  try {
    const path = decodeURIComponent(m[2]);
    return mediaOfPath(path) === "image" ? { pid: decodeURIComponent(m[1]), path } : null;
  } catch { return null; }
}
