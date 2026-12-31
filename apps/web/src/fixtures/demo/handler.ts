// Server stand-in of the online demo (scripts/build-demo.mjs): answers the API from a snapshot of the bundled project.
// Review decisions work here with the rules of apps/server/src/studio.ts and orgRoutes.ts (demo.test.ts compares both);
// anything that needs files, agents or plugins throws NeedsInstall. No React, no store, no network.
import type {
  AudioItem, ChatAgentsInfo, ChatCliInfo, ChatProvider, EntityDetail, EntitySummary, KindDef, MapItem, MentionRef, OrgApplyResult, OrgDomain, OrgOp, OrgSuggestion,
  Overview, PluginInfo, ProjectInfo, RedoInfo, ReviewState, StudioEvent, ToolInfo, UiComponent, UiKit,
} from "../../types";
import { audioPickIds, audioVersions, conceptRef, isNamed, keepsApproval, keepsState, lookedAt, markNote, newerThan, noteAfter, refuseUnnamed, refuseUnseen, reviewNote, saveNote, setAside, uiOnScreen, uiSeen, uiVersions, withAddedNote, type OnScreen, type Ver } from "../../../../../packages/schema/src/redo";

export interface ProjectSnapshot {
  info: ProjectInfo; entities: EntitySummary[]; details: Record<string, EntityDetail>; audio: AudioItem[]; maps: MapItem[]; ui: UiKit;
  tools: ToolInfo[]; skills: { id: string; description: string; scope: string }[]; suggest: OrgSuggestion[];
}
/** A game reviewed with the studio: only a picture and links, its assets are not in the demo. */
export interface DemoGame { name: string; text: { en: string; vi?: string }; image: string; links: { label: { en: string; vi?: string }; url: string }[] }
export interface Snapshot { v: 1; hash: string; repo: string; by?: string; games?: DemoGame[]; plugins: PluginInfo[]; tools: ToolInfo[]; projects: ProjectSnapshot[] }

/** This action needs the installed studio. */
export class NeedsInstall extends Error { constructor() { super("needs the installed studio"); } }

type Write = { at: string; method: string; path: string; body?: unknown };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** What the history keeps of a status call. */
type Kept = { note?: string; closedNote?: string; version?: string };
type Org = { category?: string; feature?: string; tags?: string[] };
type Body = Record<string, any>;
interface Entity { sum: EntitySummary; d: EntityDetail }
interface Project extends Omit<ProjectSnapshot, "entities" | "details"> {
  ents: Map<string, Entity>; org: Record<OrgDomain, Record<string, Org>>; dismissed: Set<string>; events: StudioEvent[];
}

export const STORE_KEY = "assetcrew:demo";
const STATES: ReviewState[] = ["missing", "redo", "pending", "approved"]; // worst first
const DOMAINS: OrgDomain[] = ["ui", "entity", "audio"];
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/;
const TAG = /^[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)?$/;
const bad = (m: string): never => { throw new Error(m); };
const worst = (s: ReviewState[]): ReviewState => STATES.find((x) => s.includes(x)) ?? "missing";
const kebab = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Agents a new chat offers. Generic on purpose: the build machine's own accounts and sessions never go into the demo. */
const opts = (...ids: string[]) => ids.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
const agent = (id: ChatProvider["agent"], label: string, models: string[], modes: ChatProvider["modes"]): ChatProvider => ({
  id, label, agent: id, available: true, modes, models: opts(...models).map((m) => ({ ...m, thinking: opts("low", "medium", "high") })),
  defaults: { model: models[0], thinking: "medium", mode: modes[0].id },
});
export const PROVIDERS: ChatProvider[] = [
  agent("claude", "Claude", ["opus", "sonnet"], [{ id: "default", label: "Always Ask" }, { id: "plan", label: "Plan Mode" }]),
  agent("codex", "Codex", ["sol"], [{ id: "auto", label: "Default Permissions" }]),
  agent("antigravity", "Antigravity", ["neon"], [{ id: "default", label: "Default" }]),
];

/** What Settings shows as agent CLIs: one of each common state, no paths and no accounts. */
const cli = (id: string, label: string, x: Partial<ChatCliInfo>): ChatCliInfo => ({
  id, label, custom: false, enabled: true, state: "ready", command: `${id} acp`, commandChanged: false, tested: true, asks: "yes", models: 0, ...x });
export const AGENTS: ChatAgentsInfo = {
  paseo: { enabled: true, state: "missing" }, canChange: true,
  clis: [
    cli("claude", "Claude", { command: "claude-agent-acp", models: 2, login: "claude", url: "https://claude.com/claude-code" }),
    cli("codex", "Codex", { command: "codex-acp", models: 1, login: "codex login", url: "https://developers.openai.com/codex/cli" }),
    cli("antigravity", "Antigravity", { command: "agy acp", models: 1, asks: "own", login: "agy", url: "https://antigravity.google" }),
    cli("gemini", "Gemini", { command: "gemini --acp", state: "missing", tested: false, login: "gemini", url: "https://github.com/google-gemini/gemini-cli" }),
    cli("opencode", "OpenCode", { state: "missing", login: "opencode auth login", url: "https://opencode.ai" }),
  ],
};

export class Demo {
  private projects = new Map<string, Project>();
  private log: Write[] = [];
  constructor(private snap: Snapshot, private store?: Store) {
    this.load();
    // A newer demo starts clean: saved writes belong to the snapshot they were made on.
    try {
      const saved = JSON.parse(store?.getItem(STORE_KEY) ?? "null") as { hash: string; log: Write[] } | null;
      if (saved?.hash === snap.hash) for (const w of saved.log) { try { this.write(w); this.log.push(w); } catch { /* drop it */ } }
    } catch { /* unreadable: start clean */ }
  }

  private load() {
    this.projects = new Map(structuredClone(this.snap.projects).map(({ entities, details, ...p }) => [p.info.id, {
      ...p, ents: new Map(entities.map((sum) => [sum.id, { sum, d: details[sum.id] }])), org: { ui: {}, entity: {}, audio: {} }, dismissed: new Set<string>(), events: [],
    }]));
  }
  get changed() { return this.log.length > 0; }
  reset() { this.log = []; this.store?.removeItem(STORE_KEY); this.load(); }

  /** Answer one API call. Writes are kept in localStorage and applied again on the next visit. */
  handle(method: string, path: string, body?: unknown): unknown {
    if (method === "GET") return structuredClone(this.read(path));
    if (path.split("?")[0] === "/api/chat/mentions/resolve") return this.mentions((body as { mentions?: MentionRef[] })?.mentions ?? []);
    const w: Write = { at: new Date().toISOString(), method, path, body: structuredClone(body) };
    const r = structuredClone(this.write(w));
    this.log.push(w);
    try { this.store?.setItem(STORE_KEY, JSON.stringify({ hash: this.snap.hash, log: this.log })); } catch { /* storage full or off: kept in memory */ }
    return r;
  }

  // ---- reads -------------------------------------------------------------
  private project(id: string): Project { return this.projects.get(id) ?? bad(`project ${id}`); }

  private read(full: string): unknown {
    const [path, query] = full.split("?"); const q = new URLSearchParams(query);
    const seg = path.split("/").slice(2).map(decodeURIComponent); // after "/api/"
    if (seg[0] === "import") throw new NeedsInstall();
    if (seg[0] === "p" && seg.length > 2) {
      const p = this.project(seg[1]);
      switch (seg[2] + (seg.length > 3 ? "/" : "")) {
        case "overview": return this.overview(p);
        case "entities": { const kind = q.get("kind"), arch = q.get("archived");
          return [...p.ents.values()].map((e) => this.summary(p, e)).filter((s) => (!kind || s.kind === kind) && (arch === "all" || !!s.archived === (arch === "true"))); }
        case "entities/": return this.detail(p, seg[3]);
        case "audio": return this.audio(p);
        case "maps": return p.maps;
        case "ui": return this.ui(p);
        case "design": return p.ui.design;
        case "tools": return p.tools;
        case "skills": return p.skills;
        case "history": return p.events.filter((e) => !q.get("entity") || e.entity === q.get("entity")).slice(0, 200);
        case "org/": if (seg[3] === "suggest") return this.suggest(p, q.get("domain")?.split(","));
      }
    }
    switch (path) {
      case "/api/projects": return [...this.projects.values()].map((p) => this.info(p));
      case "/api/plugins": return this.snap.plugins;
      case "/api/tools": return this.snap.tools;
      case "/api/plugin-host/dirs": return { dirs: [], env: [], bundled: "plugins" };
      case "/api/chat/providers": return PROVIDERS;
      case "/api/chat/agents": return AGENTS;
      case "/api/chat/status": return { state: "ready" };
      case "/api/chat/sessions": return [];
    }
    if (/^\/api\/plugin-host\/[^/]+\/logs$/.test(path)) return [];
    return bad(`not in the demo: ${path}`);
  }

  private org<T extends Org & { orgFrom?: EntitySummary["orgFrom"] }>(p: Project, d: OrgDomain, id: string, base: T): T {
    const e = p.org[d][id]; if (!e) return base;
    const out: T = { ...base, orgFrom: { ...base.orgFrom } };
    for (const k of ["category", "feature", "tags"] as const) if (e[k] !== undefined) { (out as Org)[k] = e[k] as any; out.orgFrom![k] = "studio"; }
    if (out.tags && !out.tags.length) { delete out.tags; delete out.orgFrom!.tags; }
    if (!Object.keys(out.orgFrom!).length) delete out.orgFrom;
    return out;
  }
  private summary(p: Project, { sum, d }: Entity): EntitySummary {
    const stages = { ...sum.stages };
    if ("concept" in stages) stages.concept = d.concept.state;
    if ("animation" in stages) stages.animation = worst(d.slots.map((s) => s.state));
    const newer = [...("concept" in stages && d.concept.newer ? ["concept"] : []), ...("animation" in stages ? d.slots.filter((s) => s.newer).map((s) => `slot:${s.id}`) : [])].sort();
    const { newer: _old, ...rest } = sum; return this.org(p, "entity", sum.id, { ...rest, stages, ...(newer.length ? { newer } : {}) });
  }
  private entity(p: Project, id: string): Entity { return p.ents.get(id) ?? bad(`entity ${id}`); }
  private detail(p: Project, id: string): EntityDetail {
    const e = this.entity(p, id); const all = [...p.ents.values()];
    const rank = (l?: number | string) => (typeof l === "number" ? l : 100);
    const family = all.filter((x) => (x.sum.group && x.sum.group === e.sum.group) || e.d.family.some((f) => f.id === x.sum.id)).map((x) => this.summary(p, x))
      .sort((a, b) => rank(a.level) - rank(b.level) || String(a.level ?? "").localeCompare(String(b.level ?? "")) || a.id.localeCompare(b.id));
    return { ...e.d, ...this.summary(p, e), family, children: all.filter((x) => x.sum.parent === id).map((x) => this.summary(p, x)) };
  }
  /** A sound that belongs to an entity shows its picked concept. */
  private audio(p: Project): AudioItem[] {
    return p.audio.map((a) => {
      const own = this.snap.projects.find((x) => x.info.id === p.info.id)!.entities.find((e) => e.id === a.entity)?.thumb;
      return this.org(p, "audio", a.id, own && a.image === own ? { ...a, image: p.ents.get(a.entity!)!.sum.thumb } : a);
    });
  }
  private ui(p: Project): UiKit { return { ...p.ui, components: p.ui.components.map((c) => this.org(p, "ui", c.id, c)) }; }
  private info(p: Project): ProjectInfo {
    const counts: Record<string, number> = {}; const add = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };
    for (const { sum } of p.ents.values()) if (!sum.archived) add(sum.kind);
    for (const a of p.audio) if (!a.archived) add(a.kind);
    const maps = pageKind(p, "maps"), ui = pageKind(p, "ui");
    if (maps) counts[maps] = p.maps.length;
    if (ui) counts[ui] = p.ui.components.filter((c) => !c.archived).length;
    return { ...p.info, counts };
  }
  private overview(p: Project): Overview {
    const rows = new Map<string, Overview["rows"][number]>(p.info.kinds.map((k) => [k.id, { kind: k.id, total: 0, byStage: {} }]));
    const missing: Overview["missing"] = [];
    const add = (kind: string, stages: Record<string, ReviewState>, id?: string) => {
      const r = rows.get(kind); if (!r) return;
      r.total++;
      for (const [stage, st] of Object.entries(stages)) {
        (r.byStage[stage] ??= { missing: 0, pending: 0, approved: 0, redo: 0 })[st]++;
        if (st === "missing" && id) missing.push({ entity: id, stage });
      }
    };
    for (const e of p.ents.values()) if (!e.sum.archived) add(e.sum.kind, this.summary(p, e).stages, e.sum.id);
    for (const a of p.audio) if (!a.archived) add(a.kind, { audio: a.state }, a.id);
    const maps = pageKind(p, "maps"), ui = pageKind(p, "ui");
    if (maps) for (const m of p.maps) add(maps, { concept: m.state });
    if (ui) for (const c of p.ui.components) add(ui, { concept: c.state });
    return { rows: [...rows.values()].filter((r) => r.total), missing };
  }
  /** Suggestions left: not dismissed, and still setting something its item lacks. */
  private suggest(p: Project, domains: string[] = DOMAINS): OrgSuggestion[] {
    const lists: Record<OrgDomain, (Org & { id: string; archived?: boolean })[]> = { ui: this.ui(p).components, entity: [...p.ents.values()].map((e) => this.summary(p, e)), audio: this.audio(p) };
    return p.suggest.filter((s) => domains.includes(s.domain) && !p.dismissed.has(s.id)).flatMap((s) => {
      const items = lists[s.domain].filter((x) => s.ids.includes(x.id) && !x.archived);
      if (items.length < s.ids.length) return [];
      if (s.type !== "classify" || !s.set) return [s];
      const it = items[0]; const set = { ...s.set };
      if (it.category) delete set.category;
      if (it.feature) delete set.feature;
      if (set.tags?.every((t) => it.tags?.includes(t))) delete set.tags;
      return Object.keys(set).length ? [{ ...s, set }] : [];
    });
  }
  /** What the @ chips would tell an agent (preview only: nothing is sent). */
  private mentions(ms: MentionRef[]) {
    const images: string[] = [];
    const text = ms.map((m) => {
      const p = this.project(m.project); const d = p.ents.get(m.id)?.d;
      const s = d?.slots.find((x) => x.id === m.slot); const v = s?.versions.find((x) => x.id === (m.version ?? s.pick));
      const at = m.type === "concept" && d && m.version ? conceptRef(d.concept.rounds, m.version) ?? bad(`unknown concept version ${m.version} for ${m.id}`) : undefined;
      const item = p.audio.find((x) => x.id === m.id) ?? p.maps.find((x) => x.id === m.id) ?? p.ui.components.find((x) => x.id === m.id);
      const image = at ? (at.option ?? at.round.options[0])?.url : d && p.ents.get(m.id)!.sum.thumb; if (image) images.push(image);
      const lines = [["project", `${m.project} (${p.info.root})`], ["id", m.id], ["slot", s?.id], ["version", v?.id ?? at?.ref], ["state", s?.state ?? d?.concept.state ?? item?.state], ["path", v?.path ?? at?.option?.path ?? at?.round.path ?? d?.path ?? item?.path]];
      const notes = s ? reviewNote(s) : !d ? item && "note" in item ? reviewNote(item) : [] : m.type === "concept" ? reviewNote(d.concept) : [...reviewNote(d.concept, "concept"), ...d.slots.flatMap((x) => reviewNote(x, x.id))];
      return [`[@${m.label}]`, ...lines.filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`), ...notes].join("\n");
    }).join("\n\n");
    return { text, images };
  }

  // ---- writes ------------------------------------------------------------
  private write({ at, method, path, body }: Write): unknown {
    const [api, scope, pid, area, ...rest] = path.split("?")[0].split("/").slice(1).map(decodeURIComponent);
    if (api !== "api" || scope !== "p") throw new NeedsInstall();
    const p = this.project(pid); let b = (body ?? {}) as Body;
    const log = (action: string, entity?: string, detail?: Record<string, unknown>) => { p.events.unshift({ at, by: "user", action, ...(entity ? { entity } : {}), ...(detail ? { detail } : {}) }); };
    const verb = rest.length > 1 ? rest.at(-1)! : ""; const status = verb === "status" && method === "POST";
    if (area === "org" && rest[0] === "apply") return this.apply(p, (b.ops ?? []) as OrgOp[], log);
    if (area === "ui" && status) {
      const c = this.uiItem(p, rest.slice(0, -1).join("/")); const ev = this.uiStatus(c, b);
      log("ui.status", c.id, { state: b.state, ...ev }); return this.org(p, "ui", c.id, c);
    }
    if (area === "maps" && status) {
      const m = p.maps.find((x) => x.id === rest.slice(0, -1).join("/")) ?? bad(`map ${rest[0]}`); const ev = this.mapStatus(m, b);
      log("map.status", m.id, { state: b.state, ...ev }); return m;
    }
    if (area === "design" && status) {
      const s = p.ui.design.sections.find((x) => x.id === rest.slice(0, -1).join("/")) ?? bad(`design section ${rest[0]}`);
      log("design.status", s.id, { state: b.state, ...(keepsState(b, s.state) && b.state === undefined ? saveNote(s, b) : decide(s, b)) }); return p.ui.design;
    }
    if (area === "audio") {
      if (!rest.length) {
        if (!ID.test(b.id ?? "")) bad("invalid id");
        if (p.audio.some((a) => a.id === b.id)) bad("audio exists");
        const a: AudioItem = { id: b.id, kind: b.kind, category: b.category, names: { en: b.names?.en ?? b.id, vi: b.names?.vi }, state: "missing", takes: [], path: `~overlay/audio/${b.id}` };
        p.audio.push(a); log("audio.add", a.id, { kind: a.kind }); return a;
      }
      const a = this.sound(p, rest[0]);
      if (method === "DELETE" || verb === "restore") { this.archive(a, method === "DELETE"); log(a.archived ? "audio.archive" : "audio.restore", a.id); return { ok: true }; }
      if (status) { const ev = this.audioStatus(a, b); log("audio.status", a.id, { state: b.state, pick: b.pick, ...ev }); return this.audio(p).find((x) => x.id === a.id); }
    }
    if (area === "entities") {
      if (!rest.length) return this.addEntity(p, b, log);
      const id = rest[0]; const e = this.entity(p, id); const { concept, slots } = e.d;
      if (rest.length === 1 && method === "DELETE") { this.archive(e.sum, true); log("entity.archive", id); return { ok: true }; }
      if (rest[1] === "restore") { this.archive(e.sum, false); log("entity.restore", id); return { ok: true }; }
      if (rest[1] === "concept" && verb === "pick") {
        if (b.clear) { delete concept.pick; delete concept.redoOn; delete concept.answeredBy; delete concept.stale; unbeside(concept); concept.state = "pending"; e.sum.thumb = concept.rounds.at(-1)?.options[0]?.url; }
        else {
          const r = concept.rounds.find((x) => (b.roundId !== undefined ? x.id === String(b.roundId) : x.round === Number(b.round))); const o = r?.options.find((x) => x.key === b.key);
          if (!r || !o) return bad("unknown round/key");
          if (concept.stillApproved !== `${r.id}/${o.key}`) unbeside(concept);
          concept.pick = { round: r.round, key: o.key, roundId: r.id }; if (!concept.stillApproved) decide(concept, { state: "pending" }); e.sum.thumb = o.url;
        }
        log(b.clear ? "concept.clear" : "concept.pick", id, b.clear ? undefined : { round: b.round, roundId: b.roundId, key: b.key }); return this.detail(p, id);
      }
      if (rest.length === 2 && status) {
        const t = String(b.target ?? ""); const s = t.startsWith("slot:") ? slots.find((x) => x.id === t.slice(5)) ?? bad(`slot ${t.slice(5)}`) : undefined;
        if (!s && t !== "concept") bad("target must be concept or slot:<id>");
        const { rounds, pick: at } = concept; const it = s ?? concept; b = withAddedNote(b, it);
        let ev: Kept;
        if (keepsState(b, it.state)) ev = saveNote(it, b, { ...it });
        else if (b.state === "approved" && s) {
          const ref = isNamed(b.version) ? String(b.version) : standsFor(`${id}/${s.id}`, s, s.defaultPick ? undefined : s.pick, b.note);
          if (!s.versions.some((v) => v.id === ref)) bad(`unknown version ${ref}`);
          const v = s.versions.find((x) => x.id === ref)!; seen(`${id}/${s.id} ${ref}`, b, { files: v.files ?? [], rev: v.rev ?? "" });
          ev = { ...decide(s, b, { ref }), version: ref }; s.pick = ref; delete s.defaultPick; setNewer(s, b, s.versions, ref);
        } else if (b.state === "approved") {
          const ref = isNamed(b.version) ? String(b.version) : standsFor(`the concept of ${id}`, concept, at && `${at.roundId ?? `r${at.round}`}/${at.key}`, b.note);
          const hit = conceptRef(rounds, ref) ?? bad(`unknown version ${ref}`); const o = hit.option ?? bad(`${ref} is a whole round: name the option to approve`);
          seen(`${id} ${hit.ref}`, b, { files: [o.path], rev: o.rev ?? "" });
          ev = { ...decide(concept, b, { ref: hit.ref }), version: hit.ref }; concept.pick = { round: hit.round.round, key: o.key, roundId: hit.round.id }; e.sum.thumb = o.url; setNewer(concept, b, rounds, hit.ref);
        } else ev = s ? decide(s, b, { find: (v) => s.versions.find((x) => x.id === v)?.id, now: s.answeredBy ?? s.newer ?? s.pick ?? s.versions.at(-1)?.id, pick: s.pick })
          : decide(concept, b, { find: (v) => conceptRef(rounds, v)?.ref, now: concept.answeredBy ?? concept.newer ? concept.answeredBy ?? concept.newer : at ? `${at.roundId ?? `r${at.round}`}/${at.key}` : rounds.at(-1)?.id, pick: at && `${at.roundId ?? `r${at.round}`}/${at.key}` });
        log(s ? "slot.status" : "concept.status", id, { target: t, state: b.state, ...ev }); return this.detail(p, id);
      }
      if (rest[1] === "slots" && rest.length === 2) {
        if (!/^[a-zA-Z0-9_]{1,40}$/.test(b.id ?? "")) bad("invalid slot id");
        if (slots.some((s) => s.id === b.id)) bad("slot exists");
        slots.push({ id: b.id, names: b.names ?? { en: b.id }, directions: b.directions, loop: b.loop, required: b.required, custom: true, state: "missing", versions: [] });
        log("slot.add", id, { slot: b.id }); return this.detail(p, id);
      }
      if (rest[1] === "slots") {
        const s = slots.find((x) => x.id === rest[2]) ?? bad(`slot ${rest[2]}`);
        if (method === "DELETE") { slots.splice(slots.indexOf(s), 1); log("slot.remove", id, { slot: s.id }); return this.detail(p, id); }
        if (verb === "pick") {
          if (!s.versions.some((v) => v.id === b.version)) bad("unknown version");
          if (s.state === "missing" || ((s.state === "approved" || s.stale) && s.pick !== b.version)) { s.state = "pending"; delete s.stale; } // another version was not approved
          if (s.pick !== b.version) unbeside(s);
          s.pick = b.version; delete s.defaultPick;
          log("slot.pick", id, { slot: s.id, version: b.version }); return this.detail(p, id);
        }
      }
    }
    throw new NeedsInstall(); // saved edits, tool runs, briefs for an agent…
  }

  private archive(it: { archived?: boolean }, on: boolean) { if (on) it.archived = true; else delete it.archived; }
  private sound(p: Project, id: string) { return p.audio.find((a) => a.id === id) ?? bad(`audio ${id}`); }
  private uiItem(p: Project, id: string): UiComponent { const cs = p.ui.components; return cs.find((c) => c.id === id) ?? cs.find((c) => c.members?.includes(id)) ?? bad(`ui component ${id}`); }
  private uiStatus(c: UiComponent, b: Body): Kept {
    b = withAddedNote(b, c);
    if (keepsState(b, c.state)) return saveNote(c, b, { ...c });
    if (b.state === "approved") {
      const several = (c.candidates?.length ?? 0) > 1;
      if (isNamed(b.version) && !c.variants.some((v) => v.candidate === b.version)) bad(`unknown version ${b.version}`);
      if (several && !isNamed(b.version) && !c.pick) bad(`pick one of the ${c.candidates!.length} candidates of ${c.id} before approving it`);
      const cand = isNamed(b.version) ? String(b.version) : several ? standsFor(c.id, c, c.pick, undefined) : undefined;
      const now = uiOnScreen(c, cand); if (!now.files.length) bad(`${c.id} has no files to approve`);
      seen(c.id, b, now);
      const ev = decide(c, b, { ref: cand }); if (several && cand) c.pick = cand; setNewer(c, b, uiVersions(c), cand, uiSeen(c));
      return { ...ev, ...(cand ? { version: cand } : {}) };
    }
    const ids = uiVersions(c).map((v) => v.id);
    return decide(c, b, { find: (v) => ids.find((x) => x === v), now: c.answeredBy ?? c.newer ?? c.pick ?? ids.at(-1), pick: (c.candidates?.length ?? 0) > 1 ? c.pick : undefined });
  }
  private mapStatus(m: MapItem, b: Body): Kept {
    if (isNamed(b.version)) bad(`unknown version ${b.version}: a map has one set of files`);
    b = withAddedNote(b, m);
    if (keepsState(b, m.state)) return saveNote(m, b, { ...m });
    if (b.state === "approved") { if (!m.files?.length) bad(`map ${m.id} has no files to approve`); seen(`map ${m.id}`, b, { files: m.files!, rev: m.rev ?? "" }); }
    if (b.state === "redo" && b.rev !== undefined && b.rev !== m.rev) bad(`the files of map ${m.id} were changed after you opened them: look at them again`);
    return decide(m, b);
  }
  private audioStatus(a: AudioItem, b: Body): Kept {
    const ids = audioPickIds(a);
    if (b.pick && !ids.includes(String(b.pick))) bad("unknown take");
    b = withAddedNote(b, a);
    if (keepsState(b, a.state)) return saveNote(a, b, { ...a });
    if (b.state === "approved") {
      const ref = isNamed(b.pick) ? String(b.pick) : isNamed(b.version) ? String(b.version) : standsFor(a.id, a, b.pick === undefined ? a.pick : undefined, b.note);
      if (!ids.includes(ref)) bad(`unknown take ${ref}`);
      const take = a.takes.filter((x) => !x.id.startsWith("build:"))[ids.indexOf(ref)]; seen(`${a.id} ${ref}`, b, { files: [take.path], rev: take.rev ?? "" });
      const ev = { ...decide(a, b, { ref }), version: ref }; a.pick = ref; setNewer(a, b, audioVersions(a), ref); return ev;
    }
    const all = [...ids, ...audioVersions(a).map((v) => v.id)];
    const ev = decide(a, b, { find: (v) => all.find((x) => x === v), now: (b.pick === undefined ? a.answeredBy ?? a.newer ?? a.pick : b.pick) || ids.at(-1), pick: b.pick === undefined || b.pick === a.pick ? a.pick : undefined });
    if (b.pick !== undefined && (b.pick || undefined) !== a.pick) unbeside(a);
    if (b.pick) a.pick = String(b.pick); else if (b.pick !== undefined) delete a.pick;
    return ev;
  }
  private addEntity(p: Project, b: Body, log: (a: string, e?: string, d?: Record<string, unknown>) => void): EntitySummary {
    const kind = p.info.kinds.find((k) => k.id === b.kind) ?? bad(`unknown kind ${b.kind}`);
    if (!ID.test(b.id ?? "")) bad("invalid id");
    if (p.ents.has(b.id)) bad(`entity ${b.id} exists`);
    const sum: EntitySummary = { id: b.id, kind: kind.id, names: { en: b.names?.en ?? b.id, vi: b.names?.vi }, group: b.group, level: b.level, upgradeOf: b.upgradeOf, parent: b.parent,
      path: `~overlay/${b.id}`, stages: Object.fromEntries(kind.stages.map((s) => [s, "missing" as ReviewState])) };
    const e: Entity = { sum, d: { ...sum, fields: {}, concept: { state: "missing", rounds: [] }, slots: kind.animSlots.map((s) => ({ ...s, state: "missing", versions: [] })), children: [], family: [] } };
    p.ents.set(sum.id, e); log("entity.add", sum.id, { kind: kind.id });
    return this.summary(p, e);
  }

  private apply(p: Project, ops: OrgOp[], log: (a: string, e?: string, d?: Record<string, unknown>) => void): OrgApplyResult {
    if (ops.some((o) => o.op === "merge" || o.op === "unmerge")) throw new NeedsInstall(); // regrouping files is the server's work
    const results: OrgApplyResult["results"] = []; const closedNotes: { domain: OrgDomain; id: string; note: string }[] = [];
    const closed = (domain: OrgDomain, id: string, ev: { closedNote?: string }) => { if (ev.closedNote) closedNotes.push({ domain, id, note: ev.closedNote }); };
    const run = (op: number, id: string, fn: () => void) => { try { fn(); results.push({ op, id, ok: true }); } catch (e) { results.push({ op, id, ok: false, error: (e as Error).message }); } };
    const item = (d: OrgDomain, id: string): Org & { id: string; archived?: boolean } => (d === "ui" ? this.uiItem(p, id) : d === "audio" ? this.sound(p, id) : this.entity(p, id).sum);
    const tag = (t: string) => { const x = t.trim().toLowerCase().replace(/\s+/g, "-").replace(/\s*:\s*/, ":"); return TAG.test(x) && x.length <= 60 ? x : bad(`invalid tag "${t}" (use word or facet:value, letters, digits, - _ .)`); };
    const field = (v: string, what: string) => { const k = kebab(v); return k && k.length <= 60 ? k : bad(`invalid ${what} "${v}"`); };
    ops.forEach((o, i) => {
      switch (o.op) {
        case "classify": {
          const set = o.tags?.map(tag); const add = (o.addTags ?? []).map(tag); const rm = (o.removeTags ?? []).map(tag);
          const fields = (["category", "feature"] as const).filter((k) => o[k] !== undefined).map((k) => [k, o[k] === null ? null : field(o[k]!, k)] as const);
          for (const raw of o.ids) run(i, raw, () => {
            const it = item(o.domain, raw); const e = (p.org[o.domain][it.id] ??= {});
            for (const [k, v] of fields) if (v === null) delete e[k]; else e[k] = v;
            if (o.tags === null) delete e.tags; else if (set) e.tags = [...new Set(set)];
            if (add.length || rm.length) e.tags = [...new Set([...(e.tags ?? it.tags ?? []), ...add])].filter((t) => !rm.includes(t));
            if (!Object.keys(e).length) delete p.org[o.domain][it.id];
          });
          break;
        }
        case "pick": run(i, o.id, () => {
          const c = this.uiItem(p, o.id); const pick = o.candidate || undefined;
          if (pick && !c.candidates?.some((x) => x.id === pick)) bad(`${c.id} has no candidate ${pick}`);
          if ((c.state === "approved" || c.stale) && pick !== c.pick) { c.state = "pending"; delete c.stale; } // other files ship: back to review
          if (pick !== c.pick) unbeside(c);
          if (pick) c.pick = pick; else delete c.pick;
        }); break;
        case "status": for (const id of o.ids) run(i, id, () => {
          const on = o.state === "approved" ? o.on?.[id] : undefined; const b: Body = { state: o.state, note: o.note, ...(on?.version ? { version: on.version } : {}), ...(on?.files ? { files: on.files } : {}), ...(on?.rev !== undefined ? { rev: on.rev } : {}), ...(on?.seen !== undefined ? { seen: on.seen } : {}) };
          const open = (x: { answeredBy?: string }) => { if (o.state === "approved" && x.answeredBy) bad(`${id} has ${x.answeredBy}, made for your note: open it and approve the version you want`); };
          if (o.domain === "ui") { const c = this.uiItem(p, id); open(c); closed("ui", c.id, this.uiStatus(c, b)); return; }
          const a = this.sound(p, id); if (o.state === "approved" && !a.pick && !on?.version) bad(`pick a take of ${id} before approving it`);
          open(a); closed("audio", id, this.audioStatus(a, b));
        }); break;
        case "archive": case "restore": for (const id of o.ids) run(i, id, () => this.archive(item(o.domain, id), o.op === "archive")); break;
        case "dismiss": case "undismiss": for (const id of o.ids) run(i, id, () => { if (o.op === "dismiss") p.dismissed.add(id); else p.dismissed.delete(id); }); break;
      }
    });
    const done = results.filter((r) => r.ok).length; const failed = results.length - done;
    if (done) log("org.apply", undefined, { ops: ops.map((o) => o.op), done, failed, ...(closedNotes.length ? { closedNotes } : {}) });
    return { done, failed, results };
  }
}

/** The version an approval without one stands for: the chosen one, never the newest. */
const standsFor = (what: string, x: RedoInfo, pick: string | undefined, note: unknown): string => { const no = refuseUnnamed(what, x, pick, note); if (no) bad(no); return pick!; };
/** An approval says what was on screen. Nothing here changes files, so only a stale or hand-made call is refused. */
const seen = (what: string, b: Body, now: OnScreen) => { const no = refuseUnseen(what, b, now); if (no) bad(no.error); };
/** After an approval: a version the page did not list still waits for the person. */
const setNewer = (it: { state: ReviewState } & RedoInfo, b: Body, versions: Ver[], pick: string | undefined, ids = versions.map((v) => v.id)) => {
  const newer = newerThan(lookedAt(ids, b.seen), versions, pick); if (newer) Object.assign(it, { newer, ...(pick ? { stillApproved: pick } : {}), state: "pending" });
};
/** The approval beside another version ends. */
const unbeside = (it: RedoInfo) => { if (it.newer) delete it.noteFor; delete it.stillApproved; delete it.newer; delete it.approvedNote; };
const pageKind = (p: Project, page: KindDef["page"]) => p.info.kinds.find((k) => k.page === page)?.id;

/**
 * Set state and note (Studio `decide`). Approving closes the open note; a redo names the version it is about: `b.version`
 * (`find` checks it), else `now`, the pick or the newest. Nothing here makes new versions, so a redo stays open. Returns what the history keeps.
 */
function decide(it: { state: ReviewState; note?: string } & RedoInfo, b: Body, v?: { /** the version that is approved */ ref?: string; find?: (v: string) => string | undefined; now?: string; /** the chosen version, whose approval outlives a request about another one */ pick?: string }): Kept {
  if (!STATES.includes(b.state)) bad("invalid state");
  const was = { ...it };
  const same = b.state === "pending" ? !!it.answeredBy : b.state === "redo" && it.state === "redo" && it.redoOn !== undefined; // a saved note, not a new request
  const on = b.state !== "redo" || !v?.find ? undefined : b.version ? v.find(String(b.version)) ?? bad(`unknown version ${b.version}`) : v.now;
  const text = same ? it.note : noteAfter(b.state, was, on ?? v?.ref);
  const closed = b.state === "approved" && was.state !== "approved" && was.note && was.note !== (b.note ?? text) ? was.note : undefined;
  if (!same || (b.state === "redo" && b.version)) {
    const keep = b.state === "redo" && (it.state === "approved" || it.stillApproved === v?.pick) && keepsApproval(on, v?.pick) ? v!.pick : undefined;
    if (keep) it.stillApproved = keep; else delete it.stillApproved;
    it.state = b.state; delete it.answeredBy; delete it.stale; delete it.noteFor; delete it.newer; delete it.approvedNote;
    const note = keep && setAside(was, b.note ?? text); if (note !== undefined) it.approvedNote = note;
    if (on) it.redoOn = on; else delete it.redoOn;
  }
  if (b.note !== undefined) { it.note = String(b.note); if (same) markNote(it, was); } else if ((text ?? "") !== (was.note ?? "")) it.note = text;
  return { ...(b.note ? { note: b.note } : {}), ...(closed ? { closedNote: closed } : {}), ...(b.state === "redo" && it.redoOn ? { version: it.redoOn } : {}) };
}
