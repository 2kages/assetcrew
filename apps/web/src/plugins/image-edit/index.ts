import type { EditorContext, EditorDef, PluginWebEntry } from "../../../../../packages/plugin-sdk/src/web";

type Mode = "crop" | "erase";
type Rect = { x: number; y: number; w: number; h: number };

/** Sample editor: crop + eraser with brush size, undo, preview, save as a new "edit" version. */
const imageEdit: EditorDef = {
  manifest: { id: "image-edit", names: { en: "Image edit", vi: "Sửa ảnh" }, accepts: ["image", "frames"] },
  mount(el, ctx) {
    return mountImageEdit(el, ctx);
  },
};

/** Built-in web plugin: adds the image editor. */
const contribute: PluginWebEntry = (ctx) => ctx.addEditor(imageEdit);
export default contribute;

function mountImageEdit(el: HTMLElement, ctx: EditorContext) {
  const t = ctx.t;
  el.innerHTML = `
    <div class="ie">
      <div class="ie-bar">
        <div class="seg"><button data-mode="crop"></button><button data-mode="erase"></button></div>
        <label class="ie-brush">${esc(t("ie.brush"))} <input type="range" min="1" max="120" value="8" data-brush /><b data-brush-val>8</b></label>
        <div class="seg" role="group" aria-label="${esc(t("ie.zoom"))}" data-zoomseg></div>
        <label class="check small"><input type="checkbox" data-grid checked /> ${esc(t("ie.grid"))}</label>
        <button class="btn" data-apply></button>
        <button class="btn" data-undo></button>
        <button class="btn" data-preview></button>
      </div>
      <div class="ie-hint muted small" data-hint></div>
      <div class="ie-stage stage-checker" data-stage>
        <div class="ie-wrap" data-wrap><canvas data-canvas></canvas><div class="ie-grid" data-gridel hidden></div><div class="ie-sel" data-sel hidden></div></div>
      </div>
      <div class="ie-foot">
        <span class="muted small" data-size></span>
        <input type="text" data-note placeholder="${esc(t("ie.note"))}" />
        <button class="btn btn-primary" data-save></button>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector(s) as T;
  const canvas = q<HTMLCanvasElement>("[data-canvas]"), ctx2 = canvas.getContext("2d", { willReadFrequently: true })!;
  const stage = q<HTMLElement>("[data-stage]"), sel = q<HTMLElement>("[data-sel]"), hint = q("[data-hint]"), size = q("[data-size]");
  const brush = q<HTMLInputElement>("[data-brush]"), brushVal = q("[data-brush-val]"), apply = q<HTMLButtonElement>("[data-apply]");
  const undoBtn = q<HTMLButtonElement>("[data-undo]"), previewBtn = q<HTMLButtonElement>("[data-preview]"), saveBtn = q<HTMLButtonElement>("[data-save]"), note = q<HTMLInputElement>("[data-note]");
  const modeBtns = [...el.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  modeBtns[0].textContent = t("ie.crop"); modeBtns[1].textContent = t("ie.erase");
  apply.textContent = t("ie.apply"); undoBtn.textContent = "↶ " + t("ie.undo"); previewBtn.textContent = t("ie.preview"); saveBtn.textContent = t("ie.save");

  const zoomSeg = q<HTMLElement>("[data-zoomseg]"), gridEl = q<HTMLElement>("[data-gridel]"), gridChk = q<HTMLInputElement>("[data-grid]");
  let zoom: "fit" | number = "fit", scale = 1;
  const ZOOMS: ("fit" | number)[] = ["fit", 1, 2, 4, 8, 16];
  ZOOMS.forEach((z) => {
    const b = document.createElement("button"); b.textContent = z === "fit" ? t("ie.fit") : z + "×"; b.dataset.z = String(z);
    b.addEventListener("click", () => { zoom = z; layout(); }); zoomSeg.appendChild(b);
  });
  /** Display scale: "fit" fills the stage (whole pixels when enlarging, so a 41×43 frame stays crisp); the grid shows from 6× up. */
  function layout() {
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    const sw = Math.max(80, stage.clientWidth - 20), sh = Math.max(80, window.innerHeight * 0.5);
    scale = zoom === "fit" ? Math.min(sw / w, sh / h) : zoom;
    if (zoom === "fit" && scale > 1) scale = Math.floor(scale);
    canvas.style.width = w * scale + "px"; canvas.style.height = h * scale + "px";
    canvas.style.imageRendering = scale >= 2 ? "pixelated" : "auto";
    gridEl.hidden = !(gridChk.checked && scale >= 6);
    gridEl.style.backgroundSize = `${scale}px ${scale}px`;
    zoomSeg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.z === String(zoom)));
    size.textContent = t("ie.size", { w, h }) + " · " + Math.round(scale * 100) + "%";
  }
  gridChk.addEventListener("change", layout);
  window.addEventListener("resize", layout);

  let mode: Mode = "erase", rect: Rect | null = null, drawing = false, last: [number, number] | null = null, start: [number, number] | null = null;
  const history: ImageData[] = [];
  const bgs = ["stage-checker", "stage-dark", "stage-white"];
  let bgI = 0, disposed = false;

  const setMode = (m: Mode) => {
    mode = m; rect = null; sel.hidden = true;
    modeBtns.forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    apply.hidden = m !== "crop"; brush.parentElement!.hidden = m !== "erase";
    hint.textContent = m === "crop" ? t("ie.hintCrop") : t("ie.hintErase");
    apply.disabled = true;
  };
  const refresh = () => { undoBtn.disabled = history.length === 0; layout(); };
  const snap = () => { history.push(ctx2.getImageData(0, 0, canvas.width, canvas.height)); if (history.length > 25) history.shift(); refresh(); };
  const pos = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height];
  };
  const drawSel = () => {
    if (!rect) { sel.hidden = true; return; }
    sel.hidden = false;
    sel.style.left = (rect.x / canvas.width) * 100 + "%"; sel.style.top = (rect.y / canvas.height) * 100 + "%";
    sel.style.width = (rect.w / canvas.width) * 100 + "%"; sel.style.height = (rect.h / canvas.height) * 100 + "%";
  };

  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    const p = pos(e);
    if (mode === "erase") { snap(); drawing = true; last = p; stroke(p, p); }
    else { start = p; rect = { x: p[0], y: p[1], w: 0, h: 0 }; drawing = true; drawSel(); }
  };
  const move = (e: PointerEvent) => {
    if (!drawing) return;
    const p = pos(e);
    if (mode === "erase" && last) { stroke(last, p); last = p; }
    else if (start) {
      const x = clamp(Math.min(start[0], p[0]), 0, canvas.width), y = clamp(Math.min(start[1], p[1]), 0, canvas.height);
      rect = { x, y, w: clamp(Math.abs(p[0] - start[0]), 0, canvas.width - x), h: clamp(Math.abs(p[1] - start[1]), 0, canvas.height - y) };
      drawSel();
    }
  };
  const up = () => {
    drawing = false; last = null; start = null;
    apply.disabled = !(mode === "crop" && rect && rect.w > 4 && rect.h > 4);
  };
  function stroke(a: [number, number], b: [number, number]) {
    ctx2.save();
    ctx2.globalCompositeOperation = "destination-out";
    ctx2.lineCap = "round"; ctx2.lineJoin = "round"; ctx2.lineWidth = +brush.value;
    ctx2.beginPath(); ctx2.moveTo(a[0], a[1]); ctx2.lineTo(b[0], b[1]); ctx2.stroke();
    ctx2.restore();
  }

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  modeBtns.forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode as Mode)));
  brush.addEventListener("input", () => (brushVal.textContent = brush.value));
  undoBtn.addEventListener("click", () => {
    const s = history.pop();
    if (!s) return;
    canvas.width = s.width; canvas.height = s.height; ctx2.putImageData(s, 0, 0); rect = null; sel.hidden = true; refresh();
  });
  apply.addEventListener("click", () => {
    if (!rect) return;
    snap();
    const r = { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.max(1, Math.round(rect.w)), h: Math.max(1, Math.round(rect.h)) };
    const data = ctx2.getImageData(r.x, r.y, r.w, r.h);
    canvas.width = r.w; canvas.height = r.h; ctx2.putImageData(data, 0, 0);
    rect = null; sel.hidden = true; apply.disabled = true; refresh();
  });
  previewBtn.addEventListener("click", () => {
    stage.classList.remove(bgs[bgI]); bgI = (bgI + 1) % bgs.length; stage.classList.add(bgs[bgI]);
    sel.classList.toggle("ie-sel-off", bgI !== 0);
  });
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    try { await ctx.save(canvas.toDataURL("image/png"), note.value.trim()); } finally { if (!disposed) saveBtn.disabled = false; }
  });

  setMode("erase");
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    if (disposed) return;
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight; ctx2.drawImage(img, 0, 0);
    // brush follows the image: a 41×43 frame must not start with a 28 px brush
    const big = Math.max(canvas.width, canvas.height);
    brush.max = String(Math.max(6, Math.min(120, Math.round(big / 2)))); brush.value = String(Math.max(1, Math.min(60, Math.round(big / 14)))); brushVal.textContent = brush.value;
    refresh();
  };
  img.onerror = () => { hint.textContent = t("ie.loadFailed"); hint.classList.add("err"); saveBtn.disabled = true; };
  img.src = ctx.baseUrl;
  refresh();

  return () => { disposed = true; window.removeEventListener("resize", layout); el.replaceChildren(); };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
