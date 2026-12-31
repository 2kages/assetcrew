// AssetCrew — shared contract between server, web and CLI.
// Types only (no runtime deps) so both apps can import this file by relative path.
// The server package owns this file; the web package reads it. Change it in one commit with a note in docs/contract.md.

export type Lang = "en" | "vi";
export type Names = { en: string; vi?: string };

/** How an asset of this kind is represented on disk and shown in the viewer. */
export type Representation = "frames" | "rig2d" | "glb" | "spine" | "image" | "audio";

/** Review state of one reviewable thing (a concept, an animation slot, a sound…). */
export type ReviewState = "missing" | "pending" | "approved" | "redo";

export interface AnimSlotDef {
  id: string;                 // "walk_side", "skill1", "build", …
  names: Names;
  directions?: string[];      // e.g. ["side","up","down"]; empty = one facing
  loop?: boolean;
  required?: boolean;
}

export interface KindDef {
  id: string;                 // hero | soldier | enemy | boss | building | map | ui | fx | sound | music | <custom>
  names: Names;
  icon?: string;              // emoji or icon id
  representation: Representation;
  /** Which web page lists this kind (default "entities"). Overview rows and `counts` for maps / ui / audio items come from `page`, never from the kind id. */
  page?: "entities" | "maps" | "ui" | "audio";
  stages: string[];           // ordered, e.g. ["concept","animation"] or ["concept","model","animation"]
  cardFields: string[];       // ≤4 keys of Entity.fields shown on the card
  animSlots: AnimSlotDef[];   // DEFAULT slots for the kind; an entity may add / remove its own
  skills?: Record<string, string[]>; // stage → suggested agent skills
}

export interface ProjectInfo {
  id: string;                 // "lanternwood"
  names: Names;
  /** "native" (core) or the name of an adapter a plugin registers (`ctx.addAdapter`). */
  adapter: string;
  root: string;               // absolute path of the game repo
  readOnly: boolean;          // prototype: true → writes go to the overlay
  /** Imported through the studio (`.data/projects/<id>`). "draft" = the files do not follow the standard layout yet: an agent is writing the mapping. */
  importState?: "draft" | "active";
  kinds: KindDef[];
  counts: Record<string, number>; // kind id → number of entities
  paseo?: { workspace?: string; cwd?: string; provider?: string; model?: string; thinking?: string; mode?: string };
  /** Set when the project cannot open: the reason, with the file or folder to correct. Its other routes answer 404 until then. */
  unavailable?: string;
  /** What kind of reason: `adapter` = no running plugin adds its adapter · `config` = its project.yaml cannot be used (`root` may be empty) ·
   * `root` = the game folder is not there · `error` = opening it failed */
  unavailableWhy?: "adapter" | "config" | "root" | "error";
}

export interface EntitySummary extends OrgFields {
  id: string;
  kind: string;
  names: Names;
  group?: string;             // level family, e.g. "t_archer"
  level?: number | string;    // 1 | 2 | 3 | "ballista"
  upgradeOf?: string;
  parent?: string;            // skin / fx → owner entity id
  thumb?: string;             // URL under /files/…
  stages: Record<string, ReviewState>; // stage id → state (animation = worst of its slots)
  archived?: boolean;
  path: string;               // repo-relative path an agent should open first
  /** Only when the list was filtered by `state`: every part of the entity in that state. The animation stage shows the worst of its slots, so one redo slot can hide behind a missing one. */
  matches?: ReviewTarget[];
  /** the parts with a version nobody has looked at beside an approved one: "concept", "slot:<id>", sorted. Absent when there are none */
  newer?: string[];
}

/** The redo loop of one item (docs/contract.md "Notes and redo"). */
export interface RedoInfo {
  /** the version the person sent back ("v01", "r1/A", "v01:B", a candidate id). Set while its note is open, also once it is answered */
  redoOn?: string;
  /** the newest version made since: the redo is answered, `state` reads "pending" and `note` is the request it answers */
  answeredBy?: string;
  /** = `answeredBy` when the person changed the note after that version came: the text is their remark on it, not the answered request. Beside `newer`: the new version the note was written about; absent = it is the remark on the approved one */
  noteFor?: string;
  /** the remark on the approved version (`stillApproved`), while `note` is about another one. Approving that version again makes it the `note` again */
  approvedNote?: string;
  /** still approved beside `redoOn` or `newer`, which name another version: it ships until another one is approved or chosen, or it is sent back itself */
  stillApproved?: string;
  /** the newest version made since the approval that nobody has looked at: `state` reads "pending". Nobody asked for it, so it is never in the redo lists */
  newer?: string;
  /** set when the item was approved and its files are not the approved ones any more: `state` reads "pending" until the person looks again */
  stale?: StaleApproval;
}
/** Why an approval does not count any more (docs/contract.md "What an approval covers"). */
export interface StaleApproval {
  /** files = files were added, removed or swapped · content = files were overwritten in place · playback = fps, anchor, clip or loop changed · gone = the approved candidate has no files left */
  why: "files" | "content" | "playback" | "gone";
  /** studio paths concerned; empty when they are not known */
  files: string[];
}

/** One reviewable part of an entity. */
export interface ReviewTarget extends RedoInfo {
  target: string;             // "concept" | "slot:<id>" | "stage:<id>" (any other stage, e.g. "stage:model")
  state: ReviewState;
  version?: string;           // slot: the picked version, else the newest · concept: "<roundId>/<key>" of the pick, else the newest round id · sent back: `redoOn` · answered: `answeredBy` · new beside an approved one: `newer`
  note?: string;
  path?: string;              // studio path of that version (repo-relative or `~overlay/…`)
}

/** One thing the person sent back, of any type (`assetcrew redo`). */
export interface RedoItem {
  type: "concept" | "anim" | "stage" | "audio" | "map" | "ui" | "design";
  id: string;                 // entity / audio / map / UI component / design section id
  kind: string;
  slot?: string;              // anim: slot id · stage: stage id
  version?: string;           // the version sent back (`redoOn`); not recorded: the pick, else the newest
  answeredBy?: string;        // only in the list of answered items: the newest version, which waits for the person
  note?: string;
  path?: string;              // studio path of `version` (answered: of `answeredBy`); absent when there is no file yet
}

export interface ConceptOption { key: string; url: string; path: string; model?: string /* "edit" for options made by the editor */; /** changes when the file is overwritten; approving sends it back with `files: [path]` */ rev?: string }
export interface ConceptRound {
  /** Unique within the entity (dir name "r3", or "edit-2"); use it to address a round when `round` could repeat. */
  id: string;
  round: number;
  options: ConceptOption[];   // 1–3 per round
  prompt?: string;
  model?: string;
  cost?: number;
  note?: string;
  time?: string;
  path: string;
}

/**
 * One thing a tool measured or an agent noticed in a version. Not a verdict: nothing is blocked or approved by it.
 * Written by whoever checked, in the version's `meta.json` `checks` (a sound: `takes.<take>.checks`).
 */
export interface Check {
  id: string;                 // "edge-right", "seam", …
  /** `look` = the person should look at this; `info` = a measurement, folded away */
  level: "look" | "info";
  text: Names | string;       // one sentence
  frames?: number[];          // the frames it is about, 1-based
  by?: string;                // who checked: "sprite-animation", "concept-match", …
}

export interface VersionInfo {
  id: string;                 // "v07"
  model?: string;             // "grok_lite", "edit", …
  note?: string;
  time?: string;
  cost?: number;
  media: { type: "frames" | "video" | "glb" | "image" | "audio"; urls: string[]; fps?: number; anchor?: [number, number];
    /** whether this version loops (meta.json `loop`); unset = the slot's `loop` from the kind */
    loop?: boolean;
    /** glb: name of the animation inside the file to play (one GLB can hold every clip of a character). No clip = the file's first animation, if any. */
    clip?: string;
    /** rig2d clips: URLs the viewer needs to play one clip of a 2D-rig character (no pre-rendered frames). */
    rig?: { anim: string; mesh: string; meshBin?: string; body: string; parts: string; clip: string } };
  gate?: { pass: boolean; score?: number };
  /** what a tool or an agent noticed in this version (meta.json `checks`); it never decides, the person does */
  checks?: Check[];
  path: string;
  /** studio path of every file of this version, and what changes when one is overwritten or plays differently: approving sends both back */
  files?: string[]; rev?: string;
}

export interface AnimSlot extends AnimSlotDef, RedoInfo {
  custom?: boolean;           // added on this entity, not from the kind default
  state: ReviewState;
  pick?: string;              // version id
  /** `pick` is only a default (the game's data, else the newest version): nobody chose it in the studio, so an approval has to name its version */
  defaultPick?: true;
  note?: string;
  versions: VersionInfo[];
}

export interface EntityDetail extends EntitySummary {
  fields: Record<string, string | number>;
  concept: { state: ReviewState; pick?: { round: number; key: string; roundId?: string }; note?: string; rounds: ConceptRound[] } & RedoInfo;
  slots: AnimSlot[];
  /** Stage "model" (glb / rig mesh) for kinds whose stages include it. */
  model?: { state: ReviewState; media: VersionInfo["media"]; path: string };
  children: EntitySummary[];  // skins, fx, bullets
  family: EntitySummary[];    // same group, ordered by level
  costTotal?: number;
}

export interface AudioItem extends OrgFields, RedoInfo {
  id: string;
  kind: "sound" | "music" | "voice";
  category?: string;
  names: Names;
  state: ReviewState;
  pick?: string;
  note?: string;
  takes: { id: string; url: string; path: string; model?: string; seconds?: number; cost?: number; /** what a tool or an agent noticed in this take */ checks?: Check[]; /** changes when the file is overwritten; approving sends it back with `files: [path]` */ rev?: string }[];
  /** what the sound is for: when it plays in the game and what it should sound like (`description` in the item's `meta.json` or its catalog entry) */
  description?: Names | string;
  /** URL of a picture of that moment: its `image` (repo-relative; item `meta.json` or catalog), else the picked concept of its `entity` */
  image?: string;
  /** the entity (character, enemy…) the sound belongs to (`entity`; item `meta.json` or catalog) */
  entity?: string;
  /** how each version was made, from its `meta.json` (native: `audio/<kind>/<id>/<version>/meta.json`); versions without one are left out */
  versions?: Provenance[];
  archived?: boolean;
  path: string;
}

/** How a generated file was made (round.json / meta.json / a `<file>.meta.json` sidecar). `id` = the version it describes, when there are several. */
export interface Provenance {
  id?: string;
  model?: string;
  /** USD; 0 = a free path */
  cost?: number;
  prompt?: string;
  note?: string;
  time?: string;
}

export interface MapItem extends RedoInfo {
  id: string; names: Names; state: ReviewState; thumb?: string; image?: string;
  /** the person's review note */
  note?: string;
  /** what an approval covers: studio paths of the image (or the tiles) and the layers. Set by the server; empty = no file to approve */
  files?: string[];
  /** changes when one of `files` is overwritten; approving sends both back */
  rev?: string;
  /** how the image was made (native: optional sidecar `maps/<id>.meta.json` {model, cost, prompt, note, time}) */
  made?: Provenance;
  /** Maps that belong together (a chapter / region / world with several maps). The Maps page groups by it when present; items without it stay ungrouped. */
  group?: string;
  groupNames?: Names;
  /** sort key inside the group (and of the group, by its first item); default = list order */
  order?: number;
  /** where the game uses this map, as short labels ("Ải 3", "Stage 1-2") */
  usedBy?: string[];
  /** map stored only as tiles (no single image): each tile in map pixels; `size` is required with it */
  tiles?: { url: string; x: number; y: number; w: number; h: number }[];
  layers?: { id: string; url: string; x: number; y: number; w: number; h: number }[];
  spots?: { x: number; y: number }[];
  /** Enemy routes in map pixels. */
  paths?: { id: string; points: [number, number][] }[];
  size?: [number, number];
  path: string;
}

/** One design token. `group` is open: color | font | space | radius | frame | shadow | motion | layout | … (whatever the game's token file uses). */
export interface UiToken {
  id: string; group: string; value: string; names?: Names;
  /** what the token is for ("panel body", "min tap size") */
  use?: string;
  /** font tokens: URL of the font file, so the web can load it with FontFace */ file?: string;
  /** repo-relative (or `~design/`) file the token was read from */ source?: string;
}
export interface UiComponent extends OrgFields, RedoInfo {
  /** may contain "/" ("<group>/<name>") */ id: string; group: string; names: Names; state: ReviewState; note?: string;
  variants: UiVariant[]; path: string;
  /** game = found in the game repo · studio = made by an agent in the studio design folder · spec = declared in the design system, no image yet */
  source?: "game" | "studio" | "spec";
  /** the design-system spec for this component (usage, states), when one is declared */
  spec?: DsItem;
  /** Options of this one item to compare and pick from (different models / prompts / tries). Present when the variants carry more than one `candidate`. */
  candidates?: UiCandidate[];
  /** picked candidate id (studio overlay). Approving an item with more than one candidate needs a pick. */
  pick?: string;
  /** ids of the components merged into this item (they stay addressable: status calls and mentions of an old id reach this item) */
  members?: string[];
  /** archived in the studio (hidden by default, never in the approved manifest) */
  archived?: boolean;
}
export interface UiVariant {
  id: string; url: string; path: string;
  /** visual state this file shows: normal | pressed | disabled | selected | … */
  state?: string;
  /** candidate (option / try / model) this file belongs to */
  candidate?: string;
  /** changes when the file is overwritten. The `rev` of an item or candidate: those of its files, sorted and joined with "." */
  rev?: string;
}
export interface UiCandidate { id: string; model?: string; /** component id it was merged from */ from?: string; /** newest generation time of its files (ISO) */ time?: string }

// ---- organisation (docs/organize.md) ----------------------------------------
/** Where a classification field came from. Higher wins: studio (overlay) > game (sidecar / catalog in the game repo) > rule (project mapping) > path (layout tokens). */
export type OrgOrigin = "studio" | "game" | "rule" | "path";
/** Classification shared by UI components, entities and audio items. */
export interface OrgFields {
  /** level 1. UI: screen | component | icon | background | font | fx. Entities: kind is level 1 (category is an optional sub-kind). Audio: kind (sound | music | voice) is level 1. */
  category?: string;
  /** level 2: the screen / feature / area the item belongs to (kebab id, e.g. "shop", "battle-hud", "common") */
  feature?: string;
  /** free tags and facet tags "<facet>:<value>" (screen:, feature:, style:, model:, source:) */
  tags?: string[];
  /** origin of each classification field that is set */
  orgFrom?: Partial<Record<"category" | "feature" | "tags" | "item", OrgOrigin>>;
  /** newest generation time (ISO): drives "new since last visit". From the `time` in the file's meta / sidecar, else the file's modification time. */
  time?: string;
  /** every generation time of the item's files (ISO, oldest first, to the minute): the date filters match any of them */
  times?: string[];
}
export type OrgDomain = "ui" | "entity" | "audio";
/** A suggestion of the auto-classifier. Never applied by itself: the person accepts it (POST …/org/apply). */
export interface OrgSuggestion {
  /** stable id ("classify:ui:<id>", "merge:ui:<into>"), used to dismiss it */
  id: string;
  domain: OrgDomain;
  type: "classify" | "merge";
  /** items it touches (classify: one; merge: the members) */
  ids: string[];
  /** classify: fields to set */
  set?: { category?: string; feature?: string; tags?: string[] };
  /** merge: target item id (may not exist yet: the merge creates it) and how the members join it */
  into?: string; as?: "candidate" | "state";
  /** merge: member id → candidate / state label */
  labels?: Record<string, string>;
  /** why, as reason codes the web translates (org.why.<code>) with the matched word */
  reasons: { code: "word" | "spec" | "group" | "screen-name" | "path-source" | "model" | "try" | "state"; detail?: string }[];
}
/** One operation of POST /api/p/:pid/org/apply. */
export type OrgOp =
  | { op: "classify"; domain: OrgDomain; ids: string[]; category?: string | null; feature?: string | null; tags?: string[] | null; addTags?: string[]; removeTags?: string[] }
  | { op: "merge"; ids: string[]; into: string; as?: "candidate" | "state"; labels?: Record<string, string> }
  | { op: "unmerge"; ids: string[] }
  | { op: "pick"; id: string; candidate: string | null }
  | { op: "status"; domain: "ui" | "audio"; ids: string[]; state: ReviewState; note?: string; /** approving: what was on screen, by id */ on?: Record<string, Shown> }
  | { op: "archive" | "restore"; domain: OrgDomain; ids: string[] }
  | { op: "dismiss" | "undismiss"; ids: string[] };
/** What the person had on screen when they approved: the version (audio take, UI candidate) and, for a UI item, every file shown. `seen`: every version the page listed. */
export interface Shown { version?: string; files?: string[]; rev?: string; seen?: string[] }
export interface OrgApplyResult { done: number; failed: number; results: { op: number; id: string; ok: boolean; error?: string }[] }
export interface OrgLintDomain {
  total: number;
  classified: number;
  /** ids with no category or no feature */
  unclassified: string[];
  byCategory: Record<string, number>;
  byFeature: Record<string, number>;
  /** look-alike groups not merged yet (same name except a model / try / state token) */
  duplicates: { key: string; ids: string[]; reason: "model" | "try" | "state" | "same-name" }[];
  /** ids that break the id rules (upper case, spaces, mixed separators) */
  badIds: string[];
  /** audio only: sounds with takes and no `description` (the reviewer cannot tell what they are for) */
  undescribed?: string[];
  /** items that hold merged members */
  merged: number;
  suggestions: number;
}
/** A value in a metadata file (`meta.json`, `round.json`, a sidecar) that cannot be meant, e.g. an anchor in pixels. `field` is "" when the whole file is unreadable; `domain` is absent for maps. */
export interface MetaWarning { path: string; domain?: OrgDomain; field: string; problem: string }
/** `metadata`: warnings only (native projects), they do not change `ok` */
export interface OrgLint { project: string; ok: boolean; domains: Partial<Record<OrgDomain, OrgLintDomain>>; metadata?: MetaWarning[] }
export interface UiKit { tokens: UiToken[]; components: UiComponent[]; design: DesignSystem }

// ---- design system ---------------------------------------------------------
/** Image or page inside a design-system section. `path` is repo-relative, or `~design/…` for the studio design folder. */
export interface DsFile { url: string; path: string; caption?: string }
export interface DsItem {
  id: string; title: string; text?: string; why?: string; image?: DsFile; state?: ReviewState; tags?: string[];
  /** component specs: the states the component must be drawn in (normal, pressed, disabled, …) */
  states?: string[];
}
/** standard sections come from the studio template (every game gets them); others are the game's own (tutorial, targeting mode, …). */
export interface DsSection {
  id: string; names: Names; type: "content" | "tokens" | "components";
  state: ReviewState; standard: boolean;
  /** where the content came from; "template" = nothing written yet */
  source: "template" | "game" | "studio";
  /** template guidance: what belongs in this section (shown when empty, given to agents) */
  hint?: Names;
  summary?: string; body?: string; keywords?: string[];
  /** text agents put in front of every image prompt for this game (style section) */
  prompt?: string;
  items: DsItem[]; images: DsFile[];
  /** live HTML pages of the game (mockups, galleries) */
  pages: (DsFile & { external?: boolean })[];
  note?: string;
  /** template-suggested items (e.g. a basic component kit) shown while the section has none of its own; never counted as missing */
  suggested?: DsItem[];
}
export interface DsProblem { level: "error" | "warn"; where: string; msg: string }
export interface DesignSystem {
  names?: Names; version?: string;
  sections: DsSection[];
  /** absolute paths: the game's own design file (if any) and the studio file agents write */
  files: { game?: string; studio: string; studioDir: string };
  /** token files read (repo-relative or `~design/…`) */
  tokenFiles: string[];
  problems: DsProblem[];
}

export interface Overview {
  rows: { kind: string; total: number; byStage: Record<string, Record<ReviewState, number>> }[];
  missing: { entity: string; stage: string; slot?: string }[];
  /** Absent = nothing to show: turned off, or no limit set and nothing spent. `weekLimit` null = the person set no limit. */
  budget?: { weekLimit: number | null; weekSpent: number };
}

/** What the @ button puts into the composer. The server resolves it into a context block for the agent. */
export interface MentionRef {
  project: string;
  type: "entity" | "concept" | "slot" | "version" | "audio" | "map" | "ui";
  id: string;                 // entity / audio / map / component id
  slot?: string;
  version?: string;
  label: string;              // chip text, e.g. "Lyra · walk_side · v07"
}

export interface ChatModel { id: string; label: string; thinking: { id: string; label: string }[] }
/** Agent family id: "claude", "codex", "antigravity", "gemini", … or the id of a command the person added. */
export type ChatAgent = string;
/**
 * One way to run an agent: a Paseo provider (`claude`, `claude-<account>`, …) or a CLI the studio starts itself (`cli:<agent>`).
 * Several providers can belong to one agent.
 */
export interface ChatProvider { id: string; label: string; agent: ChatAgent;
  /** Name of the agent family ("Claude"); `label` names this provider of it. */
  agentLabel?: string;
  /** What runs it: Paseo, or the CLI itself over ACP. */
  via?: "paseo" | "cli";
  /** A CLI that has not told its models yet: `models` holds only "default". POST /api/chat/agents/:agent/check asks it. */
  unchecked?: boolean;
  /** "own" = its own settings can let it act without asking, whatever its mode is called. */
  asks?: "yes" | "own";
  available: boolean; modes: { id: string; label: string }[]; models: ChatModel[];
  /** Used when neither the user's settings nor the project config pick a value for this agent. `mode` "" = the agent has no modes the studio can set. */
  defaults: { model: string; thinking: string; mode: string } }

/** One agent CLI on the Chat agents settings page. */
export interface ChatCliInfo {
  id: ChatAgent; label: string;
  /** Added by the person (label + command), not from the built-in list. */
  custom: boolean;
  enabled: boolean;
  /**
   * missing = program not found · adapter = the CLI needs the ACP adapter named in `adapter` · found = on this computer, never started ·
   * ready = answered · signin = answered, but wants a login · error = did not start or did not answer
   */
  state: "missing" | "adapter" | "found" | "ready" | "signin" | "error";
  /** Why, for signin / error. */
  message?: string;
  /** The command as one line, as it would run, and whether the person changed it. */
  command: string; commandChanged: boolean;
  /** Full path of the program, when found. */
  path?: string;
  version?: string;
  /** npm package that lets the studio talk to this CLI; the studio can install it (POST …/install). */
  adapter?: { package: string; installed: boolean };
  /** How to get the CLI: a page, and the command to sign in. */
  url?: string; login?: string;
  /** false: from the public ACP registry, never run by the AssetCrew authors. */
  tested: boolean;
  /** Does it ask before it acts: "yes" = in its default mode, "own" = its own settings decide. */
  asks: "yes" | "own";
  models: number; checkedAt?: string;
  /** A check or an install is running. */
  busy?: "check" | "install";
}
/** GET /api/chat/agents */
export interface ChatAgentsInfo {
  paseo: { enabled: boolean; state: "ready" | "missing" | "down"; message?: string };
  clis: ChatCliInfo[];
  /** This request may change the settings (it comes from the computer running the studio). */
  canChange: boolean;
}
export interface ChatSession { id: string; title: string; project: string; provider: string; model: string; thinking?: string; mode?: string; status: "running" | "idle" | "error" | "permission"; created: string;
  /** Last activity (ISO time), when the backend reports it; the session list sorts and labels by it. */
  updated?: string }
/** A file pasted / dropped / picked in the chat composer, stored under the project's data dir (chat-uploads/). */
export interface ChatAttachment {
  id: string;                 // stored file name: <sha1-16>-<safe name>
  name: string;               // original file name
  size: number;
  mime: string;
  url: string;                // /files/<pid>/~overlay/chat-uploads/<id>
  image: boolean;             // raster image: also sent to the agent as an image
}

export type ChatItem =
  | { type: "user"; id: string; text: string; mentions?: MentionRef[]; attachments?: ChatAttachment[]; time?: string }
  | { type: "assistant"; id: string; text: string; time?: string }
  | { type: "thinking"; id: string; text: string }
  | { type: "tool"; id: string; name: string; summary: string; status: "running" | "ok" | "error";
      /** What the tool did: shell | read | edit | write | search | fetch | sub_agent | plan | other. */
      kind?: string;
      /** File the tool read or changed (absolute or cwd-relative), for links to the asset. */
      path?: string;
      /** Detail shown when the row is expanded, each capped at a few KB: the input (command, query, URL) and the result (output, diff, content, error). */
      input?: string; output?: string }
  | { type: "todo"; id: string; items: { text: string; done: boolean; active?: boolean }[] }
  | { type: "permission"; id: string; requestId: string;
      /** "<tool>: <full input>" when the backend identifies the call, else just "<tool>". Never shortened. */
      summary: string;
      /** true once the request has been answered (the item is re-emitted with the same id) */ resolved?: boolean;
      /** the backend did not say which call this is: the card shows the tool only and says the details are unavailable */ detailsUnavailable?: boolean }
  | { type: "status"; id: string; status: ChatSession["status"]; /** why, for "error" */ message?: string };

/** One line of events.jsonl and one SSE message on /api/p/:pid/events. */
export interface StudioEvent {
  at: string;
  by: string;                 // "user" | "agent:<session id>" | "watch"
  action: string;             // "concept.pick" | "slot.status" | "entity.add" | "files.changed" | …
  entity?: string;
  detail?: Record<string, unknown>;
}

export interface EditorPluginManifest {
  id: string;
  names: Names;
  accepts: ("image" | "frames" | "audio" | "map" | "glb")[];
}

/** Result of checking a game folder against the standard storage layout (docs/import.md). */
export interface ImportReport {
  root: string;
  /** Folder the patterns are matched in, relative to root ("asset-studio" or "."). */
  base: string;
  /** Where the layout came from: the standard one, the repo's own asset-studio/project.yaml, or a mapping written by the import agent. */
  layoutSource: "standard" | "repo" | "mapping";
  /** true = import runs without an agent (coverage ≥ 0.9 and at least one asset found). */
  standard: boolean;
  rules: { id: string; ok: boolean; detail: string }[];
  counts: { entities: number; byKind: Record<string, number>; conceptImages: number; animVersions: number; models: number; audio: number; maps: number; ui: number };
  assetFiles: number;
  matchedAssets: number;
  coverage: number;
  unmatched: { count: number; sample: string[]; topDirs: { dir: string; files: number }[] };
  truncated: boolean;
  errors: string[];
  /** Agent brief (only on import with mode "agent"). */
  brief?: string;
  /** Absolute path the agent writes its mapping to. */
  mappingFile?: string;
}

// ---- plugins (docs/plugins.md) -------------------------------------------------

/** What a tool runs on. A slot version with several frames is "frames"; a single image is "image". */
export type ToolMedia = "image" | "frames" | "video" | "audio" | "glb";

export interface ToolParam {
  id: string;
  label: Names;
  type: "number" | "string" | "boolean" | "select";
  description?: Names | string;
  default?: unknown;
  min?: number; max?: number; step?: number;
  options?: Array<{ value: string; label: string | Names }>;
}

export interface PluginSettingDef {
  id: string;
  label: Names;
  description?: string;
  /** Saved values of secret settings never leave the server; the UI shows a password field. */
  secret?: boolean;
  /** Env var read when no value is saved. */
  env?: string;
  type?: "string" | "number" | "boolean" | "select";
  options?: Array<{ value: string; label: string | Names }>;
  default?: string;
}

/** `assetcrew-plugin.json` */
export interface PluginManifest {
  id: string;                 // [a-z0-9-]+, unique
  name: Names;
  version: string;
  description?: string;
  license?: string;
  /** semver range of the studio this plugin works with (">=0.1.0") */
  studio?: string;
  server?: string;            // "index.server.ts"
  web?: string;               // "index.web.tsx" (bundled plugins only)
  skills?: string[];          // folders holding a SKILL.md, relative to the plugin
  settings?: PluginSettingDef[];
  homepage?: string;
}

export type PluginStatus = "running" | "disabled" | "error";

/** A setting as the API returns it: secrets are masked. */
export interface PluginSettingInfo extends PluginSettingDef {
  /** where the effective value comes from */
  source: "saved" | "env" | "default" | "unset";
  /** the value (non-secret settings only) */
  value?: string;
  /** secrets: last 4 characters, e.g. "••••1a2b" */
  masked?: string;
}

export interface PluginInfo {
  id: string;
  name: Names;
  version: string;
  description?: string;
  license?: string;
  homepage?: string;
  /** "bundled" = plugins/ in the studio checkout; "external" = a folder added by the user */
  source: "bundled" | "external";
  dir: string;
  enabled: boolean;
  status: PluginStatus;
  error?: string;
  tools: string[];
  adapters: string[];
  routes: number;
  skills: string[];
  web: boolean;
  settings: PluginSettingInfo[];
  loadedAt?: string;
  /** id of the game this folder is inside of: not started until the person confirms it (POST /api/plugin-host/dirs {dir, allowInGame: true}) */
  inGame?: string;
}

export interface PluginLogLine { at: string; level: "info" | "error"; msg: string }

export interface PluginDirsInfo {
  /** folders from `.data/plugins.json` (editable in the UI) */
  dirs: string[];
  /** folders from `ASSETCREW_PLUGIN_DIRS` (read-only) */
  env: string[];
  /** the bundled `plugins/` folder */
  bundled: string;
}

/** A tool as listed to the web and the CLI. */
export interface ToolInfo {
  plugin: string;
  pluginName: Names;
  id: string;
  names: Names;
  description?: Names | string;
  accepts: ToolMedia[];
  params: ToolParam[];
  /** false = cannot run on this machine (`reason` says why, e.g. a missing binary) */
  available: boolean;
  reason?: string;
  /** the tool may add its first image output as a new studio-made version of the target */
  canSave: boolean;
}

/** What a tool runs on. Server resolves files from these ids; clients never send file paths outside the project. */
export interface ToolTarget {
  entity?: string;
  /** concept option */
  round?: number; roundId?: string; key?: string;
  /** animation slot version */
  slot?: string; version?: string;
  /** audio item and one of its takes */
  audio?: string; take?: string;
  /** any file of the project: repo-relative, or `~overlay/…` */
  path?: string;
}

export interface ToolRunOutput { file: string; url: string; label?: string; download?: boolean; media?: ToolMedia | "other"; bytes: number }
export interface ToolRunResult {
  runId: string;
  plugin: string; tool: string;
  media: ToolMedia;
  inputs: string[];
  outputs: ToolRunOutput[];
  note?: string;
  cost?: number;
  ms: number;
  /** set when the result was added as a new version (edit) of the target: every output frame of a slot version's frames
   * (`frames` = how many, the source's fps, loop and anchor, or the anchor the tool returned), else the first image output */
  saved?: { entity: string; target: string; key: string; frames?: number };
}
