// @assetcrew/plugin-sdk/web — what a plugin's web entry (`index.web.tsx`) gets. Types only.
// v1: web entries of bundled plugins (plugins/<id>/index.web.tsx) are compiled into the web app; external plugins are
// server-only. A web entry is active only while its plugin is running on the server.
import type { EditorPluginManifest, Lang, Names, ProjectInfo } from "../../schema/src/index.ts";

/** Props of a plugin page (and of anything else the host renders for a plugin). */
export interface PluginPageProps {
  project: ProjectInfo;
  lang: Lang;
  /** studio strings and the plugin's own (`addStrings`) */
  t(key: string, params?: Record<string, string | number>): string;
  /** same-origin JSON API (auth cookie included); errors throw with the server's message */
  api: {
    get<T>(url: string): Promise<T>;
    post<T>(url: string, body?: unknown): Promise<T>;
  };
}

/** A component; typed loosely so this file does not depend on React's types. */
export type PluginComponent<P> = (props: P) => unknown;

export interface PluginPageDef {
  id: string;                  // [a-z0-9-]+; route /p/<project>/x/<plugin>/<id>
  names: Names;
  /** emoji shown in the nav */
  icon?: string;
  Component: PluginComponent<PluginPageProps>;
}

/** What an editor gets when opened on an image (concept option, slot version frame, map). */
export interface EditorContext {
  project: string;
  entity: string;
  target: string;              // "concept" | "slot:<id>" | "map"
  baseUrl: string;             // image shown / edited
  basePath: string;            // repo-relative path of that image
  /** save a PNG as a new studio-made version of the target */
  save(pngDataUrl: string, note: string): Promise<void>;
  t(key: string, params?: Record<string, string | number>): string;
}

export interface EditorDef {
  manifest: EditorPluginManifest;
  /** render into `el` (plain DOM); return a cleanup */
  mount(el: HTMLElement, ctx: EditorContext): void | (() => void);
}

export interface PluginWebContext {
  id: string;
  addPage(def: PluginPageDef): void;
  addEditor(def: EditorDef): void;
  /** UI strings of this plugin, per language; `t(key)` finds them (use keys prefixed with the plugin id) */
  addStrings(lang: Lang, dict: Record<string, string>): void;
}

/** Default export of `index.web.tsx`. */
export type PluginWebEntry = (ctx: PluginWebContext) => void | (() => void);
