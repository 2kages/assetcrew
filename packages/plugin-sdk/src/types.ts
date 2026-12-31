// Types of the AssetCrew plugin contract v1 (docs/plugins.md). Types only: the server imports this file too.
import type {
  AudioItem, EntityDetail, EntitySummary, KindDef, MapItem, Names, PluginManifest, ProjectInfo, ReviewState, ToolMedia, ToolParam, ToolTarget, UiKit,
} from "../../schema/src/index.ts";

// ---- projects and storage adapters ----------------------------------------------

/** A project as the server holds it (`project.yaml` + where its studio data lives). */
export interface ProjectConfig extends Omit<ProjectInfo, "counts" | "kinds" | "root"> {
  /** absolute path of the game folder */
  root: string;
  kinds: (KindDef & { match?: Record<string, string[]> })[];
  /** `adapterConfig:` of project.yaml, free-form for the adapter */
  adapterConfig: Record<string, any>;
  skills?: Record<string, string[]>;
  /** studio data of this project (`.data/<id>`): overlay, edits, caches. Adapters may write caches here, never in `root`. */
  dataDir: string;
  /** project.yaml this config was read from */
  file?: string;
}

/** Summary as the adapter sees it, before the overlay: carries per-slot base states so the overlay can recompute stages. */
export interface RawSummary extends EntitySummary {
  slotStates: Record<string, ReviewState>;
}

/** What an adapter reads; the studio adds the design system and the studio-made components on top. */
export type AdapterUiKit = Omit<UiKit, "design">;

/** Read-only view of a game folder. Writes never go through an adapter (they go to the studio overlay). */
export interface StorageAdapter {
  entities(): RawSummary[];
  detail(id: string): EntityDetail | undefined;
  audio(): AudioItem[];
  maps(): MapItem[];
  ui(): AdapterUiKit;
  /** Repo-relative path of the game's own design-system file, if it keeps one (see docs/design-system.md). */
  designFile?(): string | undefined;
  /** Detail of a child entity (bullet `<owner>.<name>`, skin) that is only listed in its owner's `children`. Read-only. */
  childDetail?(id: string): EntityDetail | undefined;
  /** URL of the concept image for `pick` (null = no pick → the adapter's default thumbnail). Used to rebuild thumbnails after the overlay changes the pick. */
  conceptThumb?(id: string, pick: { round: number; key: string } | null): string | undefined;
  /** Repo-relative files whose change should raise a `files.changed` event. */
  watchFiles(): string[];
  /** Repo-relative folders watched recursively: a file added, changed or removed under them raises `files.changed` (e.g. an
   * agent writing a new animation version). Keep them to the asset folders, never a whole work tree. */
  watchDirs?(): string[];
  /** Called with the repo-relative path before a watched change is announced, so the adapter can drop its caches. "" = all of them: an approval is about to be compared with the disk. */
  changed?(rel: string): void;
  /** Repo-relative files that hold the state of one entity (e.g. its picks.json); watched while that entity is open. */
  entityFiles?(id: string): string[];
}

export type AdapterFactory = (cfg: ProjectConfig) => StorageAdapter;

// ---- tools ------------------------------------------------------------------------

export interface ToolInput {
  project: { id: string; root: string; dataDir: string };
  /** absolute paths, inside the project root or its studio data; frames in play order */
  files: string[];
  media: ToolMedia;
  /** what the files were resolved from; how a slot version plays (`fps`, `anchor`, `loop`) when known */
  target: ToolTarget & { fps?: number; anchor?: [number, number]; loop?: boolean };
  /** values of `ToolDef.params`, defaults filled in, numbers clamped to min / max */
  params: Record<string, unknown>;
}

export interface ToolOutput {
  /** empty folder for this run: `.data/<project>/plugins/<plugin>/<run-id>/` */
  dir: string;
  /** absolute path of a file named `name` in `dir` */
  path(name: string): string;
  /** URL the browser can load for a file in `dir` */
  url(file: string): string;
}

export interface ToolResult {
  /** files written in `out.dir` (name relative to it, or absolute inside it) */
  outputs: Array<{ file: string; label?: string; download?: boolean }>;
  note?: string;
  /** USD spent by this run (paid APIs) */
  cost?: number;
  /** save as a new studio-made version of the target (like the image editor): all image outputs, in order, as one frames
   * version when the target is a slot version's frames; else the first image output */
  saveAs?: "edit-version";
  /** the anchor (feet point, fraction of the output frame) when the tool moved it, e.g. by cropping; a saved version gets it instead of the source's */
  anchor?: [number, number];
}

export interface ToolDef {
  id: string;                                   // [a-z0-9-]+, unique inside the plugin
  names: Names;
  description?: Names | string;
  accepts: ToolMedia[];
  params?: ToolParam[];
  /** true / undefined = can run; a string = why it cannot on this machine (shown to the user) */
  available?(): boolean | string | Promise<boolean | string>;
  /** the run form offers "save as a new version" (image outputs only) */
  canSave?: boolean;
  run(input: ToolInput, out: ToolOutput): Promise<ToolResult>;
}

// ---- routes -------------------------------------------------------------------------

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** The request context a route handler gets (a Hono `Context`; only this subset is part of the contract). */
export interface RouteContext {
  req: {
    raw: Request; method: string; url: string; path: string;
    param(name: string): string | undefined;
    query(name: string): string | undefined;
    header(name: string): string | undefined;
    json<T = any>(): Promise<T>;
  };
  json(data: unknown, status?: number): Response;
  text(text: string, status?: number): Response;
}
export type RouteHandler = (c: RouteContext) => Response | Promise<Response>;

// ---- the plugin's server entry -----------------------------------------------------

export interface PluginServerContext {
  id: string;
  /** absolute path of the plugin folder */
  dir: string;
  manifest: PluginManifest;
  studioVersion: string;
  /** studio data folder of this plugin (`.data/plugins/<id>/`), created on first use */
  dataDir: string;
  /** lines go to the plugin's log (Settings → Plugins → Logs) and to the server console */
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
  settings: {
    /** saved value (Settings → Plugins), else the env var named in the manifest, else its default */
    get(id: string): string | undefined;
  };
  /** storage adapter for `adapter: <name>` in project.yaml */
  addAdapter(name: string, factory: AdapterFactory): void;
  addTool(def: ToolDef): void;
  /** mounted at `/api/plugins/<plugin id><path>` (same auth as every route); path starts with "/" and may use `:param` */
  addRoute(method: HttpMethod, path: string, handler: RouteHandler): void;
}

/** Default export of `index.server.ts`. May return a cleanup function (run on disable / reload / shutdown). */
export type PluginServerEntry = (ctx: PluginServerContext) => void | (() => void) | Promise<void | (() => void)>;
