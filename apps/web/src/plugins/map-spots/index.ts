import type { EditorDef, PluginWebEntry } from "../../../../../packages/plugin-sdk/src/web";

/** Stub map editor frame: shows the map and lets you drop markers (no drag-and-drop yet, nothing is saved). */
const mapSpots: EditorDef = {
  manifest: { id: "map-spots", names: { en: "Map spots", vi: "Ô xây trên map" }, accepts: ["map"] },
  mount(el, ctx) {
    el.innerHTML = `<div class="ie"><div class="ie-hint muted small"></div><div class="ie-stage stage-dark"><div class="ie-wrap" data-wrap><img alt="" /></div></div>
      <div class="ie-foot"><span class="muted small" data-count></span><button class="btn" data-clear></button></div></div>`;
    const wrap = el.querySelector<HTMLElement>("[data-wrap]")!, img = el.querySelector("img")!;
    const count = el.querySelector<HTMLElement>("[data-count]")!, clear = el.querySelector<HTMLButtonElement>("[data-clear]")!;
    (el.querySelector(".ie-hint") as HTMLElement).textContent = ctx.t("ms.hint");
    clear.textContent = ctx.t("ms.clear");
    img.src = ctx.baseUrl;
    img.style.width = "100%";
    const marks: HTMLElement[] = [];
    const upd = () => (count.textContent = ctx.t("ms.count", { n: marks.length }));
    const click = (e: MouseEvent) => {
      const r = img.getBoundingClientRect();
      const m = document.createElement("i");
      m.className = "ms-mark";
      m.style.left = ((e.clientX - r.left) / r.width) * 100 + "%";
      m.style.top = ((e.clientY - r.top) / r.height) * 100 + "%";
      m.textContent = String(marks.length + 1);
      wrap.appendChild(m); marks.push(m); upd();
    };
    const onClear = () => { marks.forEach((m) => m.remove()); marks.length = 0; upd(); };
    wrap.addEventListener("click", click);
    clear.addEventListener("click", onClear);
    upd();
    return () => el.replaceChildren();
  },
};

/** Built-in web plugin: adds the map editor. */
const contribute: PluginWebEntry = (ctx) => ctx.addEditor(mapSpots);
export default contribute;
