/**
 * Design system of a project: the style and the rules every game UI is made by.
 *
 * Three layers, merged per section id (later wins field by field):
 *   1. template — the standard sections every game gets (empty: state "missing", with a hint of what belongs there)
 *   2. game     — the game's own design file (native layout key `design`, or `adapterConfig.design`), read in place
 *   3. studio   — `<data>/sandbox/<pid>/design/design-system.yaml`, written by agents from the studio chat
 * Files are referenced, never copied: an item points at the game's token file / image / HTML page and is read live.
 * Format: docs/design-system.md.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { DesignSystem, DsFile, DsItem, DsProblem, DsSection, Names, ReviewState, UiComponent, UiToken } from "../../../packages/schema/src/index.ts";
import type { ProjectConfig } from "./config.ts";
import { ls, readCached, safeJoin } from "./util.ts";

export const DESIGN_FILE = "design-system.yaml";
const IMG_RE = /\.(png|webp|jpe?g|gif|svg)$/i;

/** Studio design folder of a project: inside the chat sandbox, so agents (cwd = sandbox) can write it without leaving their workspace. */
export const designDir = (cfg: ProjectConfig) => path.join(path.dirname(cfg.dataDir), "sandbox", cfg.id, "design");

/** `~design/x` → studio design folder; anything else → game repo. */
export function designAbs(cfg: ProjectConfig, rel: string): string | null {
  return rel.startsWith("~design/") ? safeJoin(designDir(cfg), rel.slice(8)) : safeJoin(cfg.root, rel);
}
const fileUrl = (cfg: ProjectConfig, rel: string) => `/files/${cfg.id}/${rel.split("/").map(encodeURIComponent).join("/")}`;

// ---- template ----------------------------------------------------------------
type Tpl = { id: string; type?: DsSection["type"]; names: Names; hint: Names; items?: DsItem[]; suggested?: DsItem[] };
const it = (id: string, title: string, text?: string, extra: Partial<DsItem> = {}): DsItem => ({ id, title, ...(text ? { text } : {}), ...extra });

/** Standard sections, in reading order. Genre-neutral: what any game's UI needs decided before screens are drawn. */
export const TEMPLATE: Tpl[] = [
  { id: "style", names: { en: "Art direction", vi: "Phong cách" },
    hint: { en: "Look and mood of the UI: art style, materials, references, do / don't, and the style prompt agents put in front of every UI image prompt.",
      vi: "Diện mạo và cảm xúc của UI: phong cách vẽ, chất liệu, ảnh tham khảo, nên / không nên, và câu style prompt agent đặt trước mọi prompt vẽ UI." } },
  { id: "principles", names: { en: "Principles & interaction rules", vi: "Nguyên tắc & luật tương tác" },
    hint: { en: "Numbered rules with the reason for each: fewest taps, when a modal is allowed, one primary button, undo instead of confirm, …",
      vi: "Các luật đánh số, mỗi luật có lý do: ít chạm nhất, khi nào được dùng modal, một nút chính, hoàn tác thay cho hỏi lại, …" } },
  { id: "tokens", type: "tokens", names: { en: "Tokens", vi: "Token" },
    hint: { en: "One source of values: colors (surface, ink, action, rarity, team), fonts and type scale, spacing, radius, stroke, shadow / glow, motion timings.",
      vi: "Một nguồn giá trị: màu (nền, chữ, hành động, độ hiếm, phe), font và thang chữ, khoảng cách, bo góc, viền, bóng / glow, thời gian chuyển động." } },
  { id: "layout", names: { en: "Layout & screen sizes", vi: "Layout & cỡ màn" },
    hint: { en: "Orientation, base size, safe areas, how the UI scales on smaller / larger screens, the fixed regions (top bar, play area, tray, primary button).",
      vi: "Chiều màn, cỡ chuẩn, vùng an toàn, cách UI co giãn trên màn nhỏ / lớn, các vùng cố định (thanh trên, vùng chơi, khay, nút chính)." } },
  { id: "components", type: "components", names: { en: "Components", vi: "Component" },
    hint: { en: "Every reusable part with its usage and the states it must be drawn in. Item id = component id <group>/<name>.",
      vi: "Mọi thành phần dùng lại, cách dùng và các trạng thái phải vẽ. id của mục = id component <nhóm>/<tên>." },
    suggested: [
      it("button/primary", "Primary button", "The one main action on a screen", { states: ["normal", "pressed", "disabled"] }),
      it("button/secondary", "Secondary button", "Other actions, never competes with the primary", { states: ["normal", "pressed", "disabled"] }),
      it("button/icon", "Icon button", "Close, settings, back; tap area ≥ 44 px", { states: ["normal", "pressed"] }),
      it("panel/popup", "Popup frame", "Modal frame with title bar and a visible close button"),
      it("panel/card", "Card", "Unit / item card: art, name, rarity frame, key numbers"),
      it("bar/hp", "Health bar", "Ally / enemy variants, damage trail"),
      it("bar/progress", "Progress bar", "XP, loading, timers"),
      it("tab/tab", "Tab", "Selected / unselected", { states: ["on", "off"] }),
      it("badge/new", "New / unread badge", "Crafted, not a plain red dot"),
      it("icon/currency", "Currency icons", "Gold, gems, energy… one concept = one icon"),
      it("frame/rarity", "Rarity frames", "One frame per rarity tier"),
      it("toast/reward", "Reward toast", "What was gained, lands with motion + sound"),
    ] },
  { id: "icons", names: { en: "Icons", vi: "Icon" },
    hint: { en: "One concept = one icon: the list of game concepts (stats, currencies, statuses, actions) and the icon that stands for each.",
      vi: "Một khái niệm = một icon: danh sách khái niệm của game (chỉ số, tiền tệ, trạng thái, hành động) và icon đại diện." } },
  { id: "screens", names: { en: "Screens", vi: "Màn hình" },
    hint: { en: "Mockups of the real screens at the real device size, built from the components above.",
      vi: "Màn mẫu của các màn thật ở đúng cỡ thiết bị, ghép từ các component ở trên." } },
  { id: "motion", names: { en: "Motion & feedback", vi: "Chuyển động & hiệu ứng" },
    hint: { en: "Transitions, press feedback, screen shake / hit stop, and how every reward, upgrade and unlock lands (animation + sound).",
      vi: "Chuyển cảnh, phản hồi khi nhấn, rung màn / dừng hình, và cách mỗi phần thưởng, nâng cấp, mở khoá xuất hiện (hoạt ảnh + âm thanh)." } },
  { id: "references", names: { en: "References", vi: "Tham khảo" },
    hint: { en: "What was learned from reference games: screenshot + the rule taken from it (learn layout and information, never copy art or names).",
      vi: "Học được gì từ game tham khảo: ảnh chụp + luật rút ra (học bố cục và cách hiện thông tin, không chép art hay tên)." } },
  { id: "checklist", names: { en: "Review checklist", vi: "Checklist tự review" },
    hint: { en: "Questions every new screen or component must pass before it is shown.", vi: "Câu hỏi mọi màn / component mới phải qua trước khi đưa duyệt." },
    items: [
      it("four-questions", "The player can tell, without guessing: what is happening · what they can do · what an action will do · that it worked"),
      it("game-not-app", "It looks like a game (drawn assets, glow, motion, genre font), not an app"),
      it("min-sizes", "Text and tap targets meet the minimum sizes in Tokens; nothing covers the play area"),
      it("close", "Every popup has a visible close button"),
      it("feedback", "Every reward / purchase / upgrade lands with animation and sound"),
      it("vi", "Vietnamese text with full diacritics fits (longest string checked)"),
    ] },
  { id: "decisions", names: { en: "Decisions & open questions", vi: "Quyết định & câu hỏi mở" },
    hint: { en: "Choices the owner made (with date and quote) and questions still open.", vi: "Lựa chọn owner đã chốt (ngày + trích) và câu hỏi còn mở." } },
];
const TEMPLATE_IDS = new Set(TEMPLATE.map((t) => t.id));

// ---- tokens --------------------------------------------------------------------
const META_KEYS = new Set(["note", "use", "description", "$description", "name", "version", "$schema", "comment"]);
const VALUE_KEYS = ["$value", "value", "v"];
const prim = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
const fmt = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/**
 * Flatten a token file into a flat list. Accepts:
 *  - a flat array `[{id, group, value, use?}]` (studio standard)
 *  - nested objects (W3C `$value`/`$description`, or `{v, use}` / `{value, use}` leaves, or plain primitives).
 * A small object whose children are all primitives (`{size: 30, weight: 800, use}`) becomes ONE token "size 30 · weight 800".
 * The group is the top-level key.
 */
export function flattenTokens(raw: unknown, source: string): UiToken[] {
  if (Array.isArray(raw)) return raw.filter((t) => t && typeof t.id === "string" && typeof t.group === "string" && t.value !== undefined)
    .map((t) => ({ ...t, value: fmt(t.value), source }));
  const out: UiToken[] = [];
  if (!raw || typeof raw !== "object") return out;
  const walk = (o: any, p: string[]) => {
    const use = typeof o?.use === "string" ? o.use : typeof o?.$description === "string" ? o.$description : typeof o?.description === "string" ? o.description : typeof o?.note === "string" ? o.note : undefined;
    const vk = VALUE_KEYS.find((k) => o && typeof o === "object" && !Array.isArray(o) && k in o && prim(o[k]));
    if (p.length && vk) { out.push(tok(p, fmt(o[vk]), use)); return; }
    if (Array.isArray(o)) {
      // a list of records with an id / key / name (`races: [{id: "vong", main: "#…"}]`) reads as an object keyed by it, so each colour gets a swatch
      const key = (x: any) => (x && typeof x === "object" && !Array.isArray(x) ? [x.id, x.key, x.name].find((v) => typeof v === "string" && v) : undefined);
      if (p.length && o.length && o.every((x) => key(x)) && new Set(o.map(key)).size === o.length) {
        walk(Object.fromEntries(o.map((x) => { const k = key(x)!; const { [x.id === k ? "id" : x.key === k ? "key" : "name"]: _drop, ...rest } = x;
          return [k, typeof x.name === "string" && x.name !== k && rest.use === undefined ? { ...rest, use: x.name } : rest]; })), p); return;
      }
      if (p.length) out.push(tok(p, o.every(prim) ? o.map(fmt).join(", ") : JSON.stringify(o).slice(0, 200), undefined)); return;
    }
    const keys = Object.keys(o).filter((k) => !META_KEYS.has(k));
    if (p.length >= 2 && keys.length && keys.length <= 8 && keys.every((k) => prim(o[k]))) {
      out.push(tok(p, keys.map((k) => `${k} ${fmt(o[k])}`).join(" · "), use)); return;
    }
    for (const k of keys) {
      const v = o[k];
      if (prim(v)) { if (p.length) out.push(tok([...p, k], fmt(v), undefined)); else if (typeof v !== "string") out.push(tok([k], fmt(v), undefined)); }
      else walk(v, [...p, k]);
    }
    // a group-level note ("radius.note", "base.note") is kept as a token of its own so it is not lost
    if (p.length && use) out.push(tok([...p, "note"], use, undefined));
  };
  const tok = (p: string[], value: string, use?: string): UiToken => ({ id: p.join("."), group: p[0], value, ...(use ? { use } : {}), source, names: { en: p.slice(1).join(".") || p[0] } });
  walk(raw, []);
  return out;
}

// ---- reading -------------------------------------------------------------------
interface RawDoc { names?: Names; version?: string; tokens?: string[]; sections: any[] }
const parseDoc = (text: string, file: string): RawDoc => {
  const y = file.endsWith(".json") ? JSON.parse(text) : YAML.parse(text);
  if (!y || typeof y !== "object") throw new Error("not an object");
  if (y.sections !== undefined && !Array.isArray(y.sections)) throw new Error("`sections` must be a list");
  return { names: y.names, version: y.version !== undefined ? String(y.version) : undefined, tokens: y.tokens === undefined ? undefined : (Array.isArray(y.tokens) ? y.tokens : [y.tokens]).map(String), sections: y.sections ?? [] };
};
function readDoc(file: string, problems: DsProblem[], where: string): RawDoc | undefined {
  if (!fs.existsSync(file)) return undefined;
  let err: string | undefined;
  const d = readCached<RawDoc | { error: string }>(file, (t) => { try { return parseDoc(t, file); } catch (e: any) { return { error: String(e?.message ?? e).split("\n")[0].slice(0, 300) }; } });
  if (d && "error" in d) err = d.error;
  if (!d || err) { problems.push({ level: "error", where, msg: `cannot read ${file}: ${err ?? "parse error"}` }); return undefined; }
  return d as RawDoc;
}

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,120}$/;
const STATES: ReviewState[] = ["missing", "pending", "approved", "redo"];
const names = (v: any, fallback: string): Names => (typeof v === "string" ? { en: v } : v && typeof v.en === "string" ? v : { en: fallback });

export interface DesignInput { gameFile?: string; tokens: UiToken[]; components: UiComponent[]; review?: Record<string, { state?: ReviewState; note?: string }> }
export interface DesignResult { design: DesignSystem; tokens: UiToken[]; components: UiComponent[] }

/** Build the design system + the full token / component lists of a project. `gameFile` is repo-relative. */
export function buildDesign(cfg: ProjectConfig, input: DesignInput): DesignResult {
  const problems: DsProblem[] = [];
  const dir = designDir(cfg);
  const studioFile = path.join(dir, DESIGN_FILE);
  const gameAbs = input.gameFile ? safeJoin(cfg.root, input.gameFile) ?? undefined : undefined;
  const game = gameAbs ? readDoc(gameAbs, problems, "game") : undefined;
  const studio = readDoc(studioFile, problems, "studio");

  const file = (rel: unknown, where: string, caption?: string): DsFile | undefined => {
    if (typeof rel !== "string" || !rel) return undefined;
    if (/^https?:\/\//.test(rel)) return { url: rel, path: rel, ...(caption ? { caption } : {}) };
    const clean = rel.replace(/^\.\//, "");
    const abs = designAbs(cfg, clean);
    if (!abs) { problems.push({ level: "error", where, msg: `path leaves the project: ${rel}` }); return undefined; }
    if (!fs.existsSync(abs)) problems.push({ level: "warn", where, msg: `file not found: ${rel}` });
    return { url: fileUrl(cfg, clean), path: clean, ...(caption ? { caption } : {}) };
  };
  const fileOf = (v: any, where: string): DsFile | undefined => typeof v === "string" ? file(v, where) : v && typeof v === "object" ? file(v.path ?? v.url, where, v.caption ?? v.title) : undefined;
  const item = (v: any, i: number, where: string): DsItem | undefined => {
    if (typeof v === "string") return { id: String(i + 1), title: v };
    if (!v || typeof v !== "object") return undefined;
    const id = v.id !== undefined ? String(v.id) : String(i + 1);
    if (!ID_RE.test(id)) problems.push({ level: "warn", where, msg: `item id "${id}" should use letters, digits, _ . / -` });
    const title = typeof v.title === "string" ? v.title : typeof v.name === "string" ? v.name : id;
    const img = fileOf(v.image, `${where}/${id}`);
    return { id, title, ...(typeof v.text === "string" ? { text: v.text } : {}), ...(typeof v.why === "string" ? { why: v.why } : {}), ...(img ? { image: img } : {}),
      ...(STATES.includes(v.state) ? { state: v.state } : {}), ...(Array.isArray(v.tags) ? { tags: v.tags.map(String) } : {}), ...(Array.isArray(v.states) ? { states: v.states.map(String) } : {}) };
  };

  // template
  const byId = new Map<string, DsSection>();
  for (const t of TEMPLATE) byId.set(t.id, { id: t.id, names: t.names, type: t.type ?? "content", state: "missing", standard: true, source: "template", hint: t.hint,
    items: t.items ?? [], images: [], pages: [], ...(t.suggested ? { suggested: t.suggested } : {}) });

  // game, then studio
  for (const [doc, src] of [[game, "game"], [studio, "studio"]] as const) {
    if (!doc) continue;
    doc.sections.forEach((s: any, si: number) => {
      const where = `${src}:sections[${si}]`;
      if (!s || typeof s !== "object" || typeof s.id !== "string" || !ID_RE.test(s.id)) { problems.push({ level: "error", where, msg: "section needs an id (letters, digits, _ . / -)" }); return; }
      const prev = byId.get(s.id);
      const base: DsSection = prev ?? { id: s.id, names: names(s.names ?? s.title, s.id), type: "content", state: "missing", standard: false, source: src, items: [], images: [], pages: [] };
      const w = `${src}:${s.id}`;
      const items = Array.isArray(s.items) ? s.items.map((x: any, i: number) => item(x, i, w)).filter(Boolean) as DsItem[] : undefined;
      const images = Array.isArray(s.images) ? s.images.map((x: any) => fileOf(x, w)).filter(Boolean) as DsFile[] : undefined;
      const pages = Array.isArray(s.pages) ? s.pages.map((x: any) => { const f = fileOf(x, w); return f && /^https?:/.test(f.path) ? { ...f, external: true } : f; }).filter(Boolean) as DsSection["pages"] : undefined;
      if (s.type !== undefined && !["content", "tokens", "components"].includes(s.type)) problems.push({ level: "warn", where: w, msg: `unknown type "${s.type}" (content | tokens | components)` });
      const next: DsSection = {
        ...base, source: src,
        ...(s.names || s.title ? { names: { ...base.names, ...names(s.names ?? s.title, s.id) } } : {}),
        ...(["content", "tokens", "components"].includes(s.type) ? { type: s.type } : {}),
        ...(typeof s.summary === "string" ? { summary: s.summary } : {}),
        ...(typeof s.body === "string" ? { body: s.body } : {}),
        ...(Array.isArray(s.keywords) ? { keywords: s.keywords.map(String) } : {}),
        ...(typeof s.prompt === "string" ? { prompt: s.prompt } : {}),
        ...(items ? { items } : {}), ...(images ? { images } : {}), ...(pages ? { pages } : {}),
        ...(STATES.includes(s.state) ? { state: s.state } : {}),
      };
      if (STATES.includes(s.state)) (next as any)._fileState = true;
      byId.set(s.id, next);
    });
  }

  // tokens: adapter + every token file the design docs name (game first, then studio) + ~design/tokens.json
  const tokenFiles: string[] = [];
  const tokenMap = new Map(input.tokens.map((t) => [t.id, t] as const)); // later files win; first-seen order is kept
  const tokenRefs = [...new Set([...(game?.tokens ?? []), ...(studio?.tokens ?? [])])];
  if (fs.existsSync(path.join(dir, "tokens.json"))) tokenRefs.push("~design/tokens.json");
  for (const ref of tokenRefs) {
    const abs = designAbs(cfg, ref);
    if (!abs || !fs.existsSync(abs)) { problems.push({ level: "error", where: "tokens", msg: `token file not found: ${ref}` }); continue; }
    const raw = readCached(abs, (t) => (abs.endsWith(".json") ? JSON.parse(t) : YAML.parse(t)));
    if (raw === undefined) { problems.push({ level: "error", where: "tokens", msg: `cannot parse token file ${ref}` }); continue; }
    tokenFiles.push(ref);
    // a font token's `file` may be repo-relative or ~design/…: the web needs a URL to load it
    for (const t of flattenTokens(raw, ref)) tokenMap.set(t.id, t.file && !/^(\/|https?:|data:)/.test(t.file) ? { ...t, file: fileUrl(cfg, t.file.replace(/^\.\//, "")) } : t);
  }
  const tokens = [...tokenMap.values()];

  // components: game + studio-made (~design/ui/<group>/<name>.<img> or <group>/<name>/<variant>.<img>) + declared specs
  const comps = new Map(input.components.map((c) => [c.id, { ...c, source: c.source ?? ("game" as const) }]));
  const uiDir = path.join(dir, "ui");
  for (const g of ls(uiDir)) {
    const gdir = path.join(uiDir, g); if (!isDir(gdir)) continue;
    for (const f of ls(gdir)) {
      const full = path.join(gdir, f);
      const variants = isDir(full) ? ls(full).filter((x) => IMG_RE.test(x)).map((x) => ({ id: x.replace(/\.[^.]+$/, ""), rel: `~design/ui/${g}/${f}/${x}` }))
        : IMG_RE.test(f) ? [{ id: "default", rel: `~design/ui/${g}/${f}` }] : [];
      if (!variants.length) continue;
      const id = `${g}/${isDir(full) ? f : f.replace(/\.[^.]+$/, "")}`;
      const vs = variants.map((v) => ({ id: v.id, url: fileUrl(cfg, v.rel), path: v.rel }));
      const prev = comps.get(id);
      if (prev) comps.set(id, { ...prev, variants: [...prev.variants, ...vs.filter((v) => !prev.variants.some((p) => p.id === v.id))] });
      else comps.set(id, { id, group: g, names: { en: titleCase(id.split("/").slice(1).join("/")) }, state: "pending", variants: vs, path: vs[0].path, source: "studio" });
    }
  }
  for (const s of byId.values()) {
    if (s.type !== "components" || s.source === "template") continue;
    for (const spec of s.items) {
      if (!spec.id.includes("/")) { problems.push({ level: "warn", where: `${s.source}:${s.id}/${spec.id}`, msg: "component spec id should be <group>/<name>" }); continue; }
      const c = comps.get(spec.id);
      if (c) comps.set(spec.id, { ...c, spec, ...(c.names.en === titleCase(spec.id.split("/").slice(1).join("/")) ? { names: { ...c.names, en: spec.title } } : {}) });
      else comps.set(spec.id, { id: spec.id, group: spec.id.split("/")[0], names: { en: spec.title }, state: "missing", variants: [], path: `~design/ui/${spec.id}`, source: "spec", spec });
    }
  }

  // review state: the user's click (overlay) > the file's state > derived (empty → missing, content → pending)
  const sections = [...byId.values()].map((s) => {
    const hasContent = !!(s.summary || s.body || s.prompt || s.images.length || s.pages.length || (s.items.length && s.source !== "template")
      || (s.type === "tokens" && tokens.length) || (s.type === "components" && [...comps.values()].some((c) => c.source !== "spec")));
    const ov = input.review?.[s.id];
    const fileState = (s as any)._fileState ? s.state : undefined; delete (s as any)._fileState;
    const state: ReviewState = ov?.state ?? fileState ?? (hasContent ? "pending" : "missing");
    return { ...s, state, ...(ov?.note !== undefined ? { note: ov.note } : {}) };
  });
  // standard sections first in template order, then the game's own in file order
  sections.sort((a, b) => (a.standard === b.standard ? (a.standard ? TEMPLATE.findIndex((t) => t.id === a.id) - TEMPLATE.findIndex((t) => t.id === b.id) : 0) : a.standard ? -1 : 1));

  const docNames = studio?.names ?? game?.names;
  return {
    design: { ...(docNames ? { names: docNames } : {}), ...(studio?.version ?? game?.version ? { version: studio?.version ?? game?.version } : {}), sections,
      files: { ...(gameAbs ? { game: gameAbs } : {}), studio: studioFile, studioDir: dir }, tokenFiles, problems },
    tokens, components: [...comps.values()],
  };
}

const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const titleCase = (s: string) => { const w = s.replace(/[_-]+/g, " ").trim(); return w.charAt(0).toUpperCase() + w.slice(1); };
export const isTemplateSection = (id: string) => TEMPLATE_IDS.has(id);

// ---- sources an agent should look at ---------------------------------------------
const SKIP = new Set(["node_modules", ".git", "dist", "build", "target", ".next", ".cache", "Pods", "DerivedData", ".venv", "venv", "__pycache__"]);
const SOURCE_FILE = /(^|[-_.])(tokens?|theme|palette|design[-_]?system|style[-_]?guide|ui[-_]?kit)([-_.].*)?\.(json|ya?ml|md|html|css|js|ts)$|\.(ttf|otf|woff2?)$/i;
const SOURCE_DIR = /^(design[-_]?system|ds|ui[-_]?kit|style[-_]?guide|design)$/i;

/** Files and folders in the game repo that look like design-system sources (bounded walk; read-only). Repo-relative. */
export function findDesignSources(root: string, limit = 40): { files: string[]; dirs: string[] } {
  const files: string[] = []; const dirs: string[] = []; let seen = 0;
  const walk = (rel: string, depth: number) => {
    if (depth > 7 || seen > 40_000 || files.length >= limit) return;
    let ents: fs.Dirent[]; try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      seen++;
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (SOURCE_DIR.test(e.name) && dirs.length < 20) dirs.push(r); walk(r, depth + 1); }
      else if (SOURCE_FILE.test(e.name) && files.length < limit) files.push(r);
    }
  };
  walk("", 0);
  // a folder that only repeats a parent folder already listed adds nothing
  return { files, dirs: dirs.filter((d) => !dirs.some((p) => p !== d && d.startsWith(p + "/"))) };
}
