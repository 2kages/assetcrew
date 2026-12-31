# Plugins

A plugin adds to AssetCrew without changing its code:

- **tools** that run on an asset (a concept option, the frames of an animation version, an audio take, any file) and write results the studio shows, offers for download, or keeps as a new version;
- **storage adapters** for games that keep their assets in their own formats (`adapter: <name>` in `project.yaml`);
- **API routes** under `/api/plugins/<id>/…`;
- **agent skills** (`SKILL.md` folders) listed on the Agent page and linked by `pnpm run install-skill`;
- **web pages and image editors** (bundled plugins, see [Web entry](#web-entry-bundled-plugins)).

Plugins are **trusted code**. A plugin's server entry runs inside the studio server process with your user's access to files, network and programs. Add only folders you trust, and read the code of a plugin you got from someone else, as you would for any dependency.

## Where plugins come from

1. `plugins/` in the studio checkout: bundled, on by default.
2. Folders you add: **Settings → Plugins → Add folder** (saved in `.data/plugins.json`), or the env var `ASSETCREW_PLUGIN_DIRS` (path-separated) when you start the server.

A folder is either one plugin (it holds `assetcrew-plugin.json`) or a folder of plugins (each sub-folder with an `assetcrew-plugin.json` is one). A folder that still has the manifest under its former name, `astudio-plugin.json`, is listed as an error that says what to rename. `.data/plugins.json`:

```json
{ "dirs": ["/path/to/my-plugins"], "disabled": ["some-plugin"], "allowInGame": [] }
```

**Folders inside a game.** A game repo is content someone else may have written, so a plugin inside one never starts by itself. Adding a folder that is inside a game, or that holds one, asks for a confirmation. The confirmation is for the plugin folders found at that moment and is kept in `allowInGame` (real paths). Any other plugin inside a game gets the status `error` and does not run: one that arrives later with a `git pull`, one named by `ASSETCREW_PLUGIN_DIRS`, or one whose folder was imported as a game after you added it. To run it, read its code, add that exact folder in Settings → Plugins and confirm. Removing the folder takes the confirmation back.

Each plugin has a status: `running`, `disabled` (switched off), or `error` (with the message: bad manifest, an import that fails, `contribute()` throwing, a duplicate id, a `studio` range this version does not meet, a folder inside a game that was not confirmed). A plugin in `error` never stops the studio; the rest keeps working.

## Quickstart: a tool in five minutes

Make a folder anywhere, for example `/path/to/my-plugins/hello-tools`, with three files.

`assetcrew-plugin.json`:

```json
{
  "id": "hello-tools",
  "name": { "en": "Hello tools", "vi": "Công cụ mẫu" },
  "version": "0.1.0",
  "description": "Makes a grayscale copy of an image.",
  "license": "MIT",
  "studio": ">=0.1.0",
  "server": "index.server.ts",
  "settings": [{ "id": "GREETING", "label": { "en": "Greeting" }, "default": "hello" }]
}
```

`package.json` (plugin code loads as ES modules):

```json
{ "name": "hello-tools", "private": true, "type": "module" }
```

`index.server.ts`:

```ts
import { definePlugin, sharp } from "@assetcrew/plugin-sdk";

export default definePlugin((ctx) => {
  ctx.addTool({
    id: "grayscale",
    names: { en: "Grayscale copy", vi: "Bản đen trắng" },
    accepts: ["image", "frames"],
    canSave: true,
    params: [{ id: "contrast", label: { en: "Contrast" }, type: "number", default: 1, min: 0.5, max: 2, step: 0.1 }],
    async run(input, out) {
      const outputs = [];
      for (const f of input.files) {
        const name = f.split("/").pop()!.replace(/\.\w+$/, ".png");
        await sharp(f).grayscale().linear(Number(input.params.contrast), 0).png().toFile(out.path(name));
        outputs.push({ file: name });
      }
      ctx.log(`${ctx.settings.get("GREETING")}: ${outputs.length} file(s)`);
      return { outputs };
    },
  });
  return () => ctx.log("bye"); // cleanup: runs on disable, reload and shutdown
});
```

Then:

1. In the studio, **Settings → Plugins → Add folder** → `/path/to/my-plugins` (or start with `ASSETCREW_PLUGIN_DIRS=/path/to/my-plugins pnpm start`).
2. `hello-tools` shows as **running**. Open **Tools**, pick *Grayscale copy*, pick an asset, Run. Or open any concept option or animation version and use its **Tools** button.
3. Edit the code, then **Reload** on the plugin row (no server restart). **Logs** shows the loader lines, your `ctx.log`, every tool run and any error with its stack.

From a terminal (agents use this too):

```sh
assetcrew plugin ls                      # status of every plugin
assetcrew tool ls                        # every tool with its params
assetcrew tool run hello-tools/grayscale --project lanternwood --entity bramble --param contrast=1.4 --save
```

`tool run` asks the running studio server to run the tool, so review state has a single writer.

## The SDK by package name

Plugins import `@assetcrew/plugin-sdk` (types and helpers), `@assetcrew/plugin-sdk/web` (web entry types) and `@assetcrew/plugin-sdk/testing` (test harness). Nothing is published to npm: the studio resolves these names to its own `packages/plugin-sdk`.

- When the studio loads a plugin, it links `<plugin>/node_modules/@assetcrew/plugin-sdk` to its SDK (a symlink; replaced when it points to another checkout, left alone when the plugin installed the SDK itself). Editors, `tsc` and test runners in the plugin folder then find it. Run `assetcrew plugin link /path/to/plugin` to make the link before the first load. Add `node_modules/` to the plugin's `.gitignore`.
- In the server process a module resolve hook (Node ≥ 22.15 `module.registerHooks`) also maps the names, so a plugin in a read-only folder loads too.

Dependencies: the SDK re-exports what most plugins need from the studio's own install (`sharp`, YAML/JSON readers, `run` for programs). Anything else goes in the plugin's own `package.json`, installed in the plugin folder (`pnpm install`); the plugin's imports resolve from there.

Type check from the plugin folder with the studio's TypeScript (or your own `typescript` + `@types/node`):

```json
{
  "compilerOptions": {
    "target": "ES2023", "module": "ESNext", "moduleResolution": "Bundler", "strict": true, "noEmit": true,
    "skipLibCheck": true, "allowImportingTsExtensions": true, "types": ["node"]
  },
  "include": ["*.ts", "test/*.ts"]
}
```

```sh
<studio>/apps/server/node_modules/.bin/tsc -p . --typeRoots <studio>/apps/server/node_modules/@types
```

## Testing a plugin

`@assetcrew/plugin-sdk/testing` starts an in-process studio (no port, no browser) with the demo project and your plugin; studio data goes to a temp folder.

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { testStudio } from "@assetcrew/plugin-sdk/testing";

test("grayscale runs on a demo concept", async () => {
  const t = await testStudio({ plugins: [import.meta.dirname + "/.."] });
  try {
    const r = await t.call("POST", "/api/p/lanternwood/tools/hello-tools/grayscale/run", { target: { entity: "bramble" } });
    assert.equal(r.status, 200, r.text);
  } finally { t.cleanup(); }
});
```

```sh
ASSETCREW_DATA=$(mktemp -d) <studio>/apps/server/node_modules/.bin/tsx --test test/*.test.ts
```

`testStudio({ plugins, bundled?, registry?, projects?, env? })`: `registry: ["<id>"]` adds a project registered on this machine (`registryProject(id)` returns it, or `undefined` so you can skip the test where the game is absent); `env` is what `ctx.settings.get` reads from. `call(method, url, body?)` → `{status, json, text, headers}`; `call` sends JSON and, on changes under `/api/plugin-host/`, the plugin token. `host` is the loader (`host.list()`, `host.reload(id)`). The folders in `plugins` run even when a project under test holds them.

## Contract reference (v1)

### Folder

```
<plugin>/
  assetcrew-plugin.json    manifest (required)
  package.json           { "type": "module" } (+ the plugin's own dependencies)
  index.server.ts        optional: server entry
  index.web.tsx          optional: web entry (bundled plugins)
  skills/<name>/SKILL.md optional: agent skills
  scripts/…              optional: CLIs the skills call (node .mjs/.ts or python3; no global installs)
  README.md              what it does, settings, cost, examples
```

### Manifest `assetcrew-plugin.json`

| Field | | |
|---|---|---|
| `id` | required | `[a-z0-9][a-z0-9-]*`, unique among loaded plugins |
| `name` | required | `{en, vi?}` (a string is taken as `en`) |
| `version` | required | the plugin's version |
| `description`, `license`, `homepage` | | shown in Settings → Plugins |
| `studio` | | semver range of the studio (`>=0.1.0`, `^0.1.0`, `>=0.1 <1`); not met → `error` |
| `server` | | server entry, relative to the folder |
| `web` | | web entry (bundled plugins) |
| `skills` | | folders holding a `SKILL.md`, relative to the folder |
| `settings` | | `[{id, label, description?, secret?, env?, type?, options?, default?}]` |

### Server entry

```ts
export default function contribute(ctx: PluginServerContext): void | (() => void) | Promise<…>
```

The default export runs once per start (server start, enable, reload) and may return a cleanup. Import and `contribute()` each have 20 s. Contributions made during `contribute()` become live only when it returns without throwing; a throw leaves the plugin in `error` with nothing registered.

`PluginServerContext`:

| | |
|---|---|
| `id`, `dir`, `manifest`, `studioVersion` | |
| `dataDir` | `.data/plugins/<id>/`, created on first use: the plugin's own state (caches, job lists). Never write into game repos |
| `log(...args)`, `error(...args)` | to the plugin's log (Settings → Plugins → Logs, `GET /api/plugin-host/<id>/logs`) and the server console |
| `settings.get(id)` | saved value (Settings → Plugins), else the env var named in the manifest, else `default` |
| `addTool(def: ToolDef)` | see below |
| `addAdapter(name, factory)` | storage adapter for `adapter: <name>`; `native` is reserved; a name another running plugin uses is refused |
| `addRoute(method, path, handler)` | mounted at `/api/plugins/<id><path>`; `path` may use `:param` and a trailing `*`; `handler(c)` gets `c.req.param / query / header / json()` and returns `c.json(data, status?)` or a `Response`. Same auth as every route |

Errors a plugin throws later (from a timer or an event handler) are logged to that plugin and do not stop the server.

### Tools

```ts
interface ToolDef {
  id: string;                                   // unique inside the plugin
  names: { en: string; vi?: string };
  description?: { en: string; vi?: string } | string;
  accepts: Array<"image" | "frames" | "video" | "audio" | "glb">;
  params?: ToolParam[];
  available?(): boolean | string | Promise<boolean | string>;   // a string = why it cannot run here
  canSave?: boolean;                            // the form offers "save as a new version"
  run(input: ToolInput, out: ToolOutput): Promise<ToolResult>;
}
interface ToolParam {
  id: string; label: { en: string; vi?: string }; type: "number" | "string" | "boolean" | "select";
  description?: …; default?: unknown; min?: number; max?: number; step?: number;
  options?: Array<{ value: string; label: string | { en: string; vi?: string } }>;
}
interface ToolInput {
  project: { id: string; root: string; dataDir: string };
  files: string[];          // absolute, inside the project root or its studio data; frames in play order
  media: "image" | "frames" | "video" | "audio" | "glb";
  target: ToolTarget & { fps?: number; anchor?: [number, number]; loop?: boolean };  // how a slot version plays, when known
  params: Record<string, unknown>;              // defaults filled in, numbers clamped, selects checked
}
interface ToolOutput { dir: string; path(name: string): string; url(file: string): string }
interface ToolResult {
  outputs: Array<{ file: string; label?: string; download?: boolean }>;   // files in out.dir
  note?: string;            // shown with the results ("120 KB → 40 KB")
  cost?: number;            // USD spent by this run
  saveAs?: "edit-version";  // save the result as a new version of the target (see below)
  anchor?: [number, number]; // the feet point in the output frames, when the tool moved it (a crop)
}
```

- The server turns the target into files; a client never sends a path outside the project. Targets: concept option `{entity, roundId, key}`, slot version `{entity, slot, version?}` (one frame = `image`, several = `frames`; no version = the picked one), audio take `{audio, take?}` (`"<version>:<take>"`), any project file `{path}`, or `{entity}` alone (the picked concept).
- A tool only gets media it `accepts`. Outputs must stay in `out.dir` (`.data/<project>/plugins/<plugin>/<run-id>/`); they are served at `/files/<project>/~overlay/plugins/…`.
- "Save as a new version" (the user's checkbox, or `saveAs` in the result) adds the result (converted to PNG) as a studio-made version, exactly like the image editor. On a slot version whose input was `frames` and that gave several image outputs, every image output becomes one frames version, in the order of `outputs`, with the source's fps, anchor and loop (`saved.frames` = how many). A tool that crops returns the `anchor` of its output frames, which then replaces the source's. Otherwise the first image output becomes a new concept round or a new one-image slot version. The game repo is never written.
- A tool that needs a program (`pngquant`, `ffmpeg`) checks it in `available()` with `which()`; the UI shows the reason instead of failing. Paid tools put the key in a `secret` setting and report `cost`.
- Each run is logged in the plugin's log and as a `tool.run` event in the project's history.

### Storage adapters

`addAdapter(name, (cfg: ProjectConfig) => StorageAdapter)`. The interface is the one the core `native` adapter implements (`packages/plugin-sdk/src/types.ts`): `entities()`, `detail(id)`, `audio()`, `maps()`, `ui()`, `watchFiles()`, optional `watchDirs` (asset folders watched recursively), `changed(path)` (drop caches before a watched change is announced; `""` = all of them, before an approval is compared with the disk), `childDetail`, `conceptThumb`, `entityFiles`, `designFile`. Adapters only read: every review write goes to the studio overlay. A map may carry a `state` and `note` of the game's own; they show until the person decides on that map in the studio. Caches go under `cfg.dataDir`. Helpers: `readJson`, `readJsonl`, `readYaml` (cached by mtime), `ls`, `exists`, `natural`, `worst`, `safeJoin`.

A project whose adapter is missing (plugin disabled, broken, or not added on this machine) stays in the project list with `unavailable` and the reason; it opens as soon as the plugin runs (enable or reload rebuilds every project that uses the adapter).

A private game keeps its adapter plugin outside the studio repo, in a private folder or repo, and registers that folder on the machines that have the game. The studio repo never names a private game.

### Settings

Declared in the manifest, edited in Settings → Plugins, saved in `.data/plugin-settings.json` (mode 600, gitignored). `secret: true` settings are never sent back to the browser: the API returns `masked` (`••••` + last 4) and `source` (`saved`, `env`, `default`, `unset`). Clearing a saved value lets the env var or default apply again.

Server code reads a setting with `ctx.settings.get(id)`. Scripts a skill runs (in a terminal or a studio chat session) read the env var named by `env`, else the saved value from `<data>/plugin-settings.json` (`{<plugin id>: {<setting id>: value}}`; `<data>` = `ASSETCREW_DATA`, default the studio's `.data/`), as the bundled `concept-art`, `game-audio` and `sprite-animation` scripts do. A chat session gets `ASSETCREW_DATA` in its environment and a sandbox `CLAUDE.md` / `AGENTS.md` that names the running plugins' settings and that file; it never gets a value, because Paseo stores a session's env vars in plain text in its agent record. So a secret lives only in the env of the shell that started the studio or in `plugin-settings.json`.

### Skills

`"skills": ["skills/<name>"]`: each folder holds a `SKILL.md` with `name` and `description` front matter. Skills of enabled plugins appear on the Agent page with scope *plugin*, and `pnpm run install-skill` (`scripts/link.mjs skill`) links them into `~/.claude/skills` and `~/.agents/skills` next to the studio's own skill (`assetcrew`; a link under its former name `asset-studio` that points into this repo or nowhere is removed). A folder that does not exist (`~/.claude` or `~/.agents`) is skipped and named; when neither exists the command fails. Scripts a skill calls live in the plugin's `scripts/`.

### Web entry (bundled plugins)

In v1 the web app compiles the web entries of bundled plugins (`plugins/<id>/index.web.tsx`) with `import.meta.glob`; a web entry is active only while its plugin is `running`. External plugins are server-only (tools need no web code: forms come from `params`).

```tsx
import type { PluginWebContext } from "@assetcrew/plugin-sdk/web";

export default function contribute(ctx: PluginWebContext) {
  ctx.addStrings("en", { "my-plugin.title": "Atlas preview" });
  ctx.addStrings("vi", { "my-plugin.title": "Xem atlas" });
  ctx.addPage({ id: "atlas", names: { en: "Atlas", vi: "Atlas" }, icon: "🧩", Component: AtlasPage });
}
```

- `addPage({id, names, icon?, Component})`: a nav item and a route; `Component` gets `{project, lang, t, api}`.
- `addEditor({manifest: {id, names, accepts}, mount(el, ctx)})`: an editor offered on images (`ctx.save(pngDataUrl, note)` adds a new version).
- `addStrings(lang, dict)`: the plugin's own UI strings (prefix keys with the plugin id), in English and Vietnamese.

## Lifecycle

| Action | What happens |
|---|---|
| server start | every enabled plugin loads in folder order (bundled first); then projects are built |
| disable | cleanup runs, tools / adapters / routes leave, saved in `.data/plugins.json` |
| enable | the manifest is re-read and the plugin starts |
| reload | cleanup, re-read the manifest, import the current source (the plugin's own files are re-evaluated; its `node_modules` stay cached), start. A failed reload stays `error` with the message |
| add / remove folder | its plugins start / stop and leave the list |

Changing plugins (add folder, enable, reload, settings) is allowed only from the computer the studio runs on; a remote client (tunnel with the key cookie) can list plugins and run tools, not change them. A script that changes them reads `GET /api/plugin-token` and sends the token as `x-studio-token` (`docs/contract.md`).

## Publishing

A plugin is a folder, so publishing is sharing a folder:

1. Put it in a git repo (one plugin, or a repo of several plugins as sub-folders). Include a `README.md` that says what each tool does, the settings it needs, what it costs (paid APIs) and the programs it needs.
2. Set `studio` to the range you tested with, and bump `version` when you change behaviour.
3. Users clone it and add the folder in Settings → Plugins (or `ASSETCREW_PLUGIN_DIRS`). Updating is `git pull` + Reload.

Never commit keys: declare a `secret` setting with an `env` name. Keep generated files out of the plugin folder (use `ctx.dataDir` or the tool's `out.dir`).

To propose a plugin for `plugins/` in this repo: it must follow `CLAUDE.md` (portable, generic, English code, en + vi strings), work on the demo project, and ship tests that pass on a fresh clone (no network, optional programs skipped when absent).

## Bundled plugins

| Plugin | What it adds |
|---|---|
| [`concept-art`](../plugins/concept-art/) | skill: concept rounds, turnaround sheets, maps and UI parts in the game's style (Runware, OpenAI or Gemini), written with model, cost and prompt |
| [`concept-match`](../plugins/concept-match/) | skill: an animation next to its concept, with the differences an agent found shown beside Approve |
| [`game-audio`](../plugins/game-audio/) | skill: sound effect takes, seamless music loops and voice lines (Runware), encoded to Opus as new versions |
| [`image-tools`](../plugins/image-tools/) | tools: WebP, pngquant, resize and trim for images and whole animations. Read it as the example plugin |
| [`sprite-animation`](../plugins/sprite-animation/) | skill: character image → image-to-video clip (or your own mp4) → transparent, looped frames with a feet anchor and quality gates |
| [`spritesheet`](../plugins/spritesheet/) | tool + skill: frames → atlas and data for Phaser, PixiJS, Godot, Unity or a grid; exports every approved animation |
