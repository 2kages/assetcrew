import type { Hono } from "hono";
import type {
  DsItem, OrgApplyResult, OrgDomain, OrgLint, OrgOp, OrgSuggestion, Shown, UiComponent,
} from "../../../packages/schema/src/index.ts";
import { kebab, lintDomain, lintOk, orgConfig, suggest, type OrgEntry, type SuggestItem } from "./organize.ts";
import { metaWarnings } from "./meta.ts";
import type { Decision } from "../../../packages/schema/src/redo.ts";
import { HttpError, type Studio } from "./studio.ts";

/**
 * Organisation routes (docs/organize.md, docs/contract.md):
 *   GET  /org/suggest?domain=  auto-classifier suggestions (never applied by themselves)
 *   GET  /org/lint             unclassified items, look-alike duplicates, id problems, sounds without a description, metadata values that cannot be meant
 *   GET  /org/catalog          the effective classification in catalog-file shape (what an agent writes into the game repo)
 *   POST /org/apply {ops}      bulk changes in one overlay write and one event
 */
const DOMAINS: OrgDomain[] = ["ui", "entity", "audio"];
const bad = (m: string) => new HttpError(400, m);

function specsOf(s: Studio): Map<string, DsItem> {
  const m = new Map<string, DsItem>();
  for (const sec of s.design().sections) if (sec.type === "components" && sec.source !== "template") for (const it of sec.items) m.set(it.id, it);
  return m;
}

/** Items of one domain as the suggester / lint see them: live (not archived), real assets (not spec-only placeholders). */
export function orgItems(s: Studio, d: OrgDomain): (SuggestItem & { members?: number })[] {
  if (d === "ui") return s.ui().components.filter((c) => !c.archived && c.source !== "spec").map((c) => ({
    id: c.id, group: c.id.includes("/") ? c.group : undefined, name: c.id.includes("/") ? c.id.split("/").slice(1).join("/") : c.id,
    path: c.variants[0]?.path ?? c.path, category: c.category, feature: c.feature, tags: c.tags, merged: !!c.members?.length, members: c.members?.length ?? 0, spec: c.spec,
  }));
  if (d === "entity") return s.summaries().map((e) => ({ id: e.id, name: e.id, path: e.path, category: e.category, feature: e.feature, tags: e.tags, kind: e.kind }));
  return s.audio().filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.id, path: a.takes[0]?.path ?? a.path, category: a.category, feature: a.feature, tags: a.tags, kind: a.kind }));
}

export function orgSuggest(s: Studio, domains: OrgDomain[] = DOMAINS): OrgSuggestion[] {
  const dismissed = new Set(s.overlay.data.org?.dismissed ?? []);
  const cfg = orgConfig(s.cfg); const specs = specsOf(s);
  return domains.flatMap((d) => suggest(d, orgItems(s, d), { cfg, specs, dismissed }));
}

export function orgLint(s: Studio): OrgLint {
  const cfg = orgConfig(s.cfg); const specs = specsOf(s); const sugg = orgSuggest(s);
  const domains: OrgLint["domains"] = {};
  for (const d of DOMAINS) {
    const items = orgItems(s, d); if (!items.length) continue;
    domains[d] = lintDomain(d, items, cfg, sugg.filter((x) => x.domain === d).length, specs);
  }
  // a sound cannot be seen: one with something to play needs a line that says what it is for
  if (domains.audio) domains.audio.undescribed = s.audio().filter((a) => !a.archived && a.takes.length && !a.description).map((a) => a.id);
  const ok = Object.values(domains).every((x) => lintOk(x!));
  const metadata = metaWarnings(s.cfg);
  return { project: s.cfg.id, ok, domains, ...(metadata.length ? { metadata } : {}) };
}

/** Effective classification in the catalog file's shape. `studioOnly`: only what was decided in the studio (what is not in the game repo yet). */
export function orgCatalog(s: Studio, studioOnly = false) {
  const out: Record<"ui" | "entities" | "audio", Record<string, OrgEntry>> = { ui: {}, entities: {}, audio: {} };
  const keep = (from: string | undefined) => !studioOnly || from === "studio";
  const fields = (x: { category?: string; feature?: string; tags?: string[]; orgFrom?: Record<string, string | undefined> }) => {
    const e: OrgEntry = {};
    if (x.category && keep(x.orgFrom?.category)) e.category = x.category;
    if (x.feature && keep(x.orgFrom?.feature)) e.feature = x.feature;
    if (x.tags?.length && keep(x.orgFrom?.tags)) e.tags = x.tags;
    return e;
  };
  const studioUi = s.overlay.data.org?.ui ?? {};
  for (const c of s.ui().components) {
    if (c.source === "spec") continue;
    const e = fields(c); if (Object.keys(e).length) out.ui[c.id] = e;
    for (const m of c.members ?? []) {
      if (studioOnly && !studioUi[m]?.item) continue;
      const own = studioUi[m] ?? {};
      out.ui[m] = { item: c.id, ...(own.state ? { state: own.state } : { candidate: own.candidate ?? c.variants.find((v) => v.candidate && c.candidates?.find((k) => k.from === m)?.id === v.candidate)?.candidate ?? m.split("/").pop() }) };
    }
  }
  for (const e of s.summaries()) { const x = fields(e); if (Object.keys(x).length) out.entities[e.id] = x; }
  for (const a of s.audio()) { const x = fields(a); if (Object.keys(x).length) out.audio[a.id] = x; }
  return out;
}

// ---- apply ------------------------------------------------------------------------
const TAG_RE = /^[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)?$/;
const ITEM_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9_.-]*){0,3}$/;
const normTag = (t: unknown) => {
  if (typeof t !== "string") throw bad("tags must be strings");
  const x = t.trim().toLowerCase().replace(/\s+/g, "-").replace(/\s*:\s*/, ":");
  if (!TAG_RE.test(x) || x.length > 60) throw bad(`invalid tag "${t}" (use word or facet:value, letters, digits, - _ .)`);
  return x;
};
const normField = (v: unknown, what: string): string | null => {
  if (v === null) return null;
  if (typeof v !== "string") throw bad(`${what} must be a string or null`);
  const k = kebab(v); if (!k || k.length > 60) throw bad(`invalid ${what} "${v}"`);
  return k;
};
const label = (v: unknown, fallback: string) => {
  const x = typeof v === "string" && v.trim() ? v.trim() : fallback;
  if (x.length > 60 || /[\/\n]/.test(x)) throw bad(`invalid label "${x}"`);
  return x;
};

export function orgApply(s: Studio, body: any): OrgApplyResult {
  const ops: OrgOp[] = body?.ops;
  if (!Array.isArray(ops) || !ops.length) throw bad("ops must be a non-empty array");
  if (ops.length > 100) throw bad("at most 100 ops per call");
  const total = ops.reduce((n, o: any) => n + (Array.isArray(o?.ids) ? o.ids.length : 1), 0);
  if (total > 2000) throw bad("at most 2000 ids per call");
  const ov = s.overlay.data; const org = (ov.org ??= {});
  const ent = (d: OrgDomain, id: string): OrgEntry => ((org[d] ??= {})[id] ??= {});
  const tidy = (d: OrgDomain, id: string) => { const e = org[d]?.[id]; if (e && !Object.keys(e).length) delete org[d]![id]; };
  const results: OrgApplyResult["results"] = [];
  let ui: UiComponent[] | undefined; const uiList = () => (ui ??= s.ui().components);
  const uiFind = (id: string) => uiList().find((c) => c.id === id) ?? uiList().find((c) => c.members?.includes(id));
  const dirty = () => { ui = undefined; };
  /** Files joined or left a UI item: an approval it had was for another set. */
  const unapprove = (id: string, was?: UiComponent) => {
    if (ov.ui?.[id]?.state === "redo") delete ov.ui[id].ok; // the approval that stood beside a request
    if (was?.state !== "approved" && ov.ui?.[id]?.state !== "approved") return;
    const r = ((ov.ui ??= {})[id] ??= {}); r.state = "pending"; delete r.ok;
  };
  /** The item under this id is gone: the next one with the same id starts without its review state and pick. */
  const forget = (id: string) => { if (ov.ui) delete ov.ui[id]; const e = org.ui?.[id]; if (e) { delete e.pick; tidy("ui", id); } };
  const exists = (d: OrgDomain, id: string): string => {
    if (d === "ui") { const c = uiFind(id); if (!c) throw new HttpError(404, `ui component ${id}`); return c.id; }
    if (d === "entity") { s.mustExist(id); return id; }
    s.audioItem(id); return id;
  };
  const run = (i: number, id: string, fn: () => void) => {
    try { fn(); results.push({ op: i, id, ok: true }); }
    catch (e: any) { results.push({ op: i, id, ok: false, error: e instanceof HttpError ? e.message : String(e?.message ?? e) }); }
  };
  const closedNotes: { domain: OrgDomain; id: string; note: string }[] = []; // approving closes the redo note: the event keeps it
  // a malformed op rejects the whole call: put the overlay back as it was
  const snap = structuredClone({ org: ov.org, ui: ov.ui, archived: ov.archived, audio: ov.audio });
  if (ops.some((o: any) => o?.op === "status" && o.state === "approved")) s.rescan();
  try { ops.forEach((o: any, i) => {
    const ids: string[] = Array.isArray(o?.ids) ? o.ids.map(String) : [];
    const d: OrgDomain = o?.domain;
    switch (o?.op) {
      case "classify": {
        if (!DOMAINS.includes(d)) throw bad(`op ${i}: domain must be ui | entity | audio`);
        const cat = o.category === undefined ? undefined : normField(o.category, "category");
        const feat = o.feature === undefined ? undefined : normField(o.feature, "feature");
        const tags = o.tags === undefined ? undefined : o.tags === null ? null : (Array.isArray(o.tags) ? o.tags.map(normTag) : (() => { throw bad("tags must be an array"); })());
        const add = Array.isArray(o.addTags) ? o.addTags.map(normTag) : []; const rm = Array.isArray(o.removeTags) ? o.removeTags.map(normTag) : [];
        for (const raw of ids) run(i, raw, () => {
          const id = exists(d, raw); const e = ent(d, id);
          if (cat !== undefined) { if (cat === null) delete e.category; else e.category = cat; }
          if (feat !== undefined) { if (feat === null) delete e.feature; else e.feature = feat; }
          if (tags !== undefined) { if (tags === null) delete e.tags; else e.tags = [...new Set<string>(tags as string[])]; }
          if (add.length || rm.length) {
            const cur = d === "ui" ? uiFind(id)?.tags : d === "entity" ? s.summaries({ archived: "all" }).find((x) => x.id === id)?.tags : s.audioItem(id).tags;
            e.tags = [...new Set([...(e.tags ?? cur ?? []), ...add])].filter((t) => !rm.includes(t));
          }
          tidy(d, id);
        });
        dirty(); break;
      }
      case "merge": {
        const into = String(o.into ?? "");
        if (!ITEM_RE.test(into) || into.length > 120) throw bad(`op ${i}: invalid target id "${into}"`);
        const as = o.as === "state" ? "state" : "candidate";
        if (ids.includes(into)) throw bad(`op ${i}: an item cannot be merged into itself`);
        const target = uiFind(into); let joined = false;
        if (target && target.id !== into) throw bad(`op ${i}: ${into} is already merged into ${target.id}`);
        for (const id of ids) run(i, id, () => {
          const c = uiList().find((x) => x.id === id);
          if (!c) { const holder = uiFind(id); throw new HttpError(holder ? 409 : 404, holder ? `${id} is already merged into ${holder.id}` : `ui component ${id}`); }
          if (c.members?.length) throw new HttpError(409, `${id} holds merged items: unmerge them first`);
          const name = label(o.labels?.[id], id.split("/").pop()!); // checked before anything changes
          const e = ent("ui", id); e.item = into;
          if (!target?.variants.length && !joined) forget(into); // what is stored under this id belongs to an item that is gone
          joined = true;
          // new files under an approved item have not been reviewed: the item goes back to review
          unapprove(into, target);
          if (as === "state") { e.state = name; delete e.candidate; } else { e.candidate = name; delete e.state; }
        });
        dirty(); break;
      }
      case "unmerge": {
        const from = new Map<string, { item: UiComponent; was?: Decision; members: string[] }>();
        for (const id of ids) run(i, id, () => {
          const c = uiList().find((x) => x.id === id);
          const members = c?.members?.length ? c.members : uiFind(id) && uiFind(id)!.id !== id ? [id] : undefined;
          if (!members) throw new HttpError(404, `${id} is not merged`);
          const item = uiFind(id)!; const f = from.get(item.id) ?? { item, was: structuredClone(ov.ui?.[item.id]), members: [] }; from.set(item.id, f); f.members.push(...members);
          for (const m of members) { const e = ent("ui", m); e.item = ""; delete e.candidate; delete e.state; }
        });
        dirty();
        for (const [id, { item, was, members }] of from) {
          const left = uiList().find((x) => x.id === id);
          if (was?.state === "redo" || was?.state === "pending") {
            // the item was not approved: a member does not go back to an approval from before, and the one sent back stays sent back
            const sent = item.candidates ? was.redoOn : undefined; const back = item.variants.filter((v) => !sent || v.candidate === sent).map((v) => v.path);
            for (const m of members) {
              s.unapproveMember(m); const own = uiFind(m);
              if (was.state === "redo" && own?.id === m && own.variants.some((v) => back.includes(v.path))) s.uiStatus(m, { state: "redo", note: was.note }, false);
            }
            const r = ov.ui?.[id]; // what was sent back left with a member: the rest waits for review
            if (r && was.state === "redo" && sent && left && !left.variants.some((v) => back.includes(v.path))) { r.state = "pending"; delete r.redoOn; delete r.redoSeen; delete r.note; delete r.ok; }
          }
          if (!left?.variants.length) { forget(id); continue; }
          unapprove(id);
          const e = org.ui?.[id]; if (e?.pick && !left.variants.some((v) => v.candidate === e.pick)) { delete e.pick; tidy("ui", id); }
        }
        dirty(); break;
      }
      case "pick": {
        const id = String(o.id ?? "");
        run(i, id, () => {
          const c = uiFind(id); if (!c) throw new HttpError(404, `ui component ${id}`);
          const cand = o.candidate === null || o.candidate === "" ? null : String(o.candidate);
          if (cand !== null && !c.candidates?.some((x) => x.id === cand)) throw bad(`${c.id} has no candidate ${cand}`);
          const e = ent("ui", c.id);
          if (cand === null) delete e.pick; else e.pick = cand;
          // a new pick on an approved item ships other files: it goes back to review
          if (cand !== (c.pick ?? null)) unapprove(c.id, c);
          tidy("ui", c.id);
        });
        dirty(); break;
      }
      case "status": {
        if (d !== "ui" && d !== "audio") throw bad(`op ${i}: status works on ui and audio items (entities: review each stage on its page)`);
        if (o.on !== undefined && (!o.on || typeof o.on !== "object")) throw bad(`op ${i}: on must be an object`);
        for (const id of ids) run(i, id, () => {
          const shown: Shown | undefined = o.state === "approved" && Object.hasOwn(o.on ?? {}, id) ? o.on[id] : undefined;
          const was = d === "ui" ? uiFind(id) : s.audioItem(id);
          if (d === "audio" && o.state === "approved" && !(was as { pick?: string }).pick && !shown?.version) throw bad(`pick a take of ${id} before approving it`);
          // the pick is what was sent back: approving in bulk would ship it instead of the answer
          if (o.state === "approved" && was?.answeredBy) throw bad(`${id} has ${was.answeredBy}, made for your note: open it and approve the version you want`);
          const wasNote = was?.note; const b = { state: o.state, note: o.note, ...(shown?.version ? { version: shown.version } : {}), ...(shown?.files ? { files: shown.files } : {}), ...(shown?.rev !== undefined ? { rev: shown.rev } : {}), ...(shown?.seen !== undefined ? { seen: shown.seen } : {}) };
          const is = d === "ui" ? s.uiStatus(id, b, false) : s.audioStatus(id, b, false);
          if (o.state === "approved" && wasNote && wasNote !== is.note) closedNotes.push({ domain: d, id: is.id, note: wasNote });
        });
        dirty(); break;
      }
      case "archive": case "restore": {
        if (!DOMAINS.includes(d)) throw bad(`op ${i}: domain must be ui | entity | audio`);
        const on = o.op === "archive";
        for (const id of ids) run(i, id, () => {
          if (d === "ui") { const c = uiFind(id); if (!c) throw new HttpError(404, `ui component ${id}`); const e = ent("ui", c.id); if (on) e.archived = true; else delete e.archived; tidy("ui", c.id); }
          else if (d === "entity") { s.mustExist(id); ov.archived = on ? [...new Set([...ov.archived, id])] : ov.archived.filter((x) => x !== id); }
          else { s.setAudioArchived(id, on); }
        });
        dirty(); break;
      }
      case "dismiss": case "undismiss": {
        const set = new Set(org.dismissed ?? []);
        for (const id of ids) run(i, id, () => { if (o.op === "dismiss") set.add(id); else set.delete(id); });
        org.dismissed = [...set]; break;
      }
      default: throw bad(`op ${i}: unknown op ${o?.op}`);
    }
  }); } catch (e) { Object.assign(ov, structuredClone(snap)); throw e; }
  const done = results.filter((r) => r.ok).length; const failed = results.length - done;
  if (done) s.overlay.commit("org.apply", "user", undefined, { ops: ops.map((o: any) => o.op), done, failed, ...(closedNotes.length ? { closedNotes } : {}) });
  return { done, failed, results };
}

export function orgRoutes(p: Hono, st: (pid: string) => Studio, body: (c: any) => Promise<any>) {
  const domains = (q: string | undefined): OrgDomain[] => {
    if (!q) return DOMAINS;
    const d = q.split(",").filter((x): x is OrgDomain => DOMAINS.includes(x as OrgDomain));
    if (!d.length) throw bad("domain must be ui | entity | audio");
    return d;
  };
  p.get("/org/suggest", (c) => c.json(orgSuggest(st(c.req.param("pid")!), domains(c.req.query("domain")))));
  p.get("/org/lint", (c) => c.json(orgLint(st(c.req.param("pid")!))));
  p.get("/org/catalog", (c) => c.json(orgCatalog(st(c.req.param("pid")!), c.req.query("from") === "studio")));
  p.post("/org/apply", async (c) => c.json(orgApply(st(c.req.param("pid")!), await body(c))));
}
