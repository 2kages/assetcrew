# AssetCrew — contract

Types: `packages/schema/src/index.ts` (source of truth; names below refer to it).

## Processes and ports

- Server: `apps/server` (Node + Hono), port **8790**, serves the API, files, and the built web app.
- Web dev: `apps/web` (Vite + React), port **5320**, proxies `/api` and `/files` to 8790.
- Each app has its **own** `package.json` and `pnpm-lock.yaml` (no pnpm workspace), so two agents never touch the same lockfile. Both import the schema by relative path (`../../packages/schema/src`).

## Projects

`examples/<id>/project.yaml` describes a project: names, adapter, root, kinds (representation, stages, card fields, default animation slots), paseo defaults. Kinds and animation slots are **data**; no kind id is hard-coded in server or web code.

A relative `root` is resolved against the folder of its `project.yaml`. The bundled demo `examples/lanternwood` (adapter `native`, root `.`) ships its game files next to its config and an `overlay.seed.json`: review state a project starts from when it has no overlay yet.

Adapters: `native` (standard layout or a path mapping, `docs/import.md`) covers any game. Code adapters for games that keep their state in their own formats come from plugins (`ctx.addAdapter`, `docs/plugins.md`); a project whose adapter's plugin is missing, disabled or broken stays listed with `unavailable` (the reason) and opens once the plugin runs.

A project that cannot open for another reason is listed the same way and never stops the others: its `project.yaml` is not valid YAML, lacks `id` or `root`, repeats another project's id, or has a `root` in the studio's own data folder (`config`); its game folder is not there (`root`); opening it failed (`error`). `project.yaml` is read once, at start: correct it and restart. A game folder that comes back while the studio runs opens the project again on the next request. While a project is closed its overlay is not read or written.

**The studio server never writes inside a game repo.** (Agents on `native` projects write generated files at the layout paths: `docs/sync.md`.) Every write (pick, status, note, added entity / slot / sound, archived items, edit versions) goes to the overlay `.data/<project>/` in the studio checkout (`ASSETCREW_DATA` moves it) (`overlay.json`, `events.jsonl`, `edits/…`). Reads = adapter data merged with the overlay.

## HTTP API

All JSON. `:pid` = project id. Errors are `{error}`.

**Every write** (`POST`, `PUT`, `DELETE`):
- A body must be sent as `Content-Type: application/json`, else 415. A write without a body needs no content type. The one exception is `POST /api/chat/uploads` (raw file).
- A browser request must come from the studio's own page: an `Origin` with another host or port, or `Sec-Fetch-Site: cross-site` / `same-site`, gets 403. `localhost` and `127.0.0.1` are different origins. Scripts and `curl` send neither header and pass.
- Changes under `/api/plugin-host/` also need a token: see "Plugins and tools".

| Method · path | Body → result |
|---|---|
| GET `/api/projects` | → `ProjectInfo[]`. A project that cannot open is listed with `unavailable` (the reason, with the file or folder to correct), `unavailableWhy` (`adapter` = no running plugin adds its adapter, `config`, `root`, `error`: see above) and `counts: {}`; its other routes answer 404 until it opens. With `config`, `root` may be empty |
| GET `/api/p/:pid/overview` | → `Overview`. `budget` = this week's spend from `costs*.jsonl` lines under the project root against `ASSETCREW_WEEK_BUDGET` (USD). Absent when that is `0` or `off`, when it is unset and nothing was spent (unset with spend: `weekLimit` is `null`), and until the first scan finishes |
| GET `/api/p/:pid/entities?kind=&state=&archived=` | → `EntitySummary[]`. `state` matches a stage or any single animation slot (the animation stage shows the worst of its slots, so a redo slot can hide behind a missing one); each entity then carries `matches` (`ReviewTarget[]`: target, state, version, note, path, and `redoOn` / `answeredBy` / `newer` / `stillApproved`). `newer` = the parts (`concept`, `slot:<id>`) with a new version beside an approved one. `archived`: absent = active only; `true` or `yes` = archived only; `all` = both |
| GET `/api/p/:pid/entities/:id` | → `EntityDetail`. Child ids `<owner>.<name>` (bullet, hero skin) also work (read-only, no writes) |
| POST `/api/p/:pid/entities` | `{id, kind, names, group?, level?, upgradeOf?, parent?}` → `EntitySummary` |
| DELETE `/api/p/:pid/entities/:id` | archive (restorable) → `{ok}` |
| POST `/api/p/:pid/entities/:id/restore` | → `{ok}` |
| POST `/api/p/:pid/entities/:id/concept/pick` | `{roundId, key}` (preferred), `{round, key}` (only when `round` matches one round, else 400) or `{clear:true}` → `EntityDetail`. **Picking does not approve**: the concept becomes `pending`; only `…/status` sets `approved`. A pick read from game data (`status.json`, `chosen-*`) stays `approved` |
| POST `/api/p/:pid/entities/:id/status` | `{target:"concept" \| "slot:<id>", state?:ReviewState, note?, addNote?, version?, files?, rev?, seen?}` → `EntityDetail`. `version` = what was on screen: a slot version (`v04`), a concept option (`r2/A` or `r2A`) or, with `redo`, a whole round (`r2`); 400 when it does not exist. With `approved` it becomes the pick in the same write, and `files` and `rev` are required: those of the version (`VersionInfo`), or `[path]` and `rev` of the option. `seen` (optional, on every `…/status` route, read only with `approved`) = the ids of all versions the page listed. `note` without `state` changes only the note. See "What an approval covers" and "Notes and redo" |
| POST `/api/p/:pid/entities/:id/slots` | `AnimSlotDef` → `EntityDetail` (adds a custom slot) |
| DELETE `/api/p/:pid/entities/:id/slots/:sid` | → `EntityDetail` |
| POST `/api/p/:pid/entities/:id/slots/:sid/pick` | `{version}` → `EntityDetail`. Picking does not approve: another version on an `approved` slot sets it to `pending`. `AnimSlot.defaultPick: true` in a reply = nobody picked in the studio: `pick` is the game's own or the newest version |
| POST `/api/p/:pid/entities/:id/edits` | `{target:"concept" \| "slot:<id>", base, png:<data URL>, note?}` → `EntityDetail` (new option / version with `model:"edit"`, stored in the overlay; the base file is never changed). `base` = repo-relative path of the image that was edited (for a frame: that frame's path; the web may also send a version id); the server only records it (`events.jsonl`, overlay `edits[].base`), it never reads or changes it. Concept edit → a new round `edit-<n>` with one option `E<n>`; slot edit → a new version `e<nn>` |
| GET `/api/p/:pid/audio` | → `AudioItem[]`. `versions[]` (`Provenance`: `id`, `model`, `cost`, `prompt`, `note`, `time`) = how each version was made, from its `meta.json` (native: `audio/<kind>/<id>/<version>/meta.json`; per-take `model` / `cost` / `seconds` from its `takes{}`). From the item's own `meta.json` (`meta.json` in the folder named after the sound, next to its version folders or takes; not read when other sounds share that folder), then for the fields it leaves out from the item's `audio:` entry in the catalog (any layout or adapter): `names` `{en, vi?}` (over the generated name), `description` (`Names` or string: when it plays, what it should sound like), `entity` (id it belongs to) and `image` (URL of the item's `image`, a repo-relative path inside the project root; else the picked concept thumb of `entity`). Two sounds of different kinds with one id (`audio/music/boss`, `audio/sound/boss`) are listed as `music/boss` and `sound/boss`, and every route takes that id (URL-encoded); the shared id alone is unknown (404). An approval made before the second one existed stays with the sound whose file it was about; a request or note stays on both |
| POST `/api/p/:pid/audio` | body `{id, kind:"sound"\|"music"\|"voice", category?, names:{en,vi?}\|string}` → `AudioItem` (201); `id` matches `[A-Za-z0-9][A-Za-z0-9_.-]{0,80}`, 409 if it exists |
| DELETE `/api/p/:pid/audio/:id` · POST `…/:id/restore` | archive / restore |
| POST `/api/p/:pid/audio/:id/status` | `{state?, pick?, note?, addNote?, version?, files?, rev?, seen?}` → `AudioItem`. `version`: the take or version sent back (`v02:A` or `v02`), or the take to approve (same as `pick`; `files: [path]` and `rev` of the take are required then). `note` alone changes only the note. `pick`: absent = unchanged; `null` (or `""`) = clear; string = `"<version>:<take>"` of a real take (e.g. `v07:A`; bare id for items without versions), else 400 |
| GET `/api/p/:pid/approved` | → `ApprovedManifest` (`apps/server/src/approved.ts`): approved picks only, with absolute `files`, plus `notApproved` counts; anim items carry `media`, `fps`, `anchor`, `clip` and `loop` (the version's `meta.json` `loop`, else the slot's `loop` from the kind; absent when neither says). `rev` identifies the approved content: it changes when the same pick is approved again with other files. `changed[{type, id, slot?, pick?, why, files}]` lists what was approved before and waits for review again because its files changed (absent when empty). A map has `pick: "current"`. An approved pick whose files are gone stays in `items` with `files: []` and the path in `missing`; an item with no files left at all leaves the manifest. What a game imports (docs/sync.md) |
| GET `/api/p/:pid/maps` | → `MapItem[]`. `made` (`Provenance`) = how the image was made (native: optional sidecar `maps/<id>.meta.json`). `files` and `rev` = what an approval covers: the image (or the tiles) and the layers. `state` and `note` are those of the studio once the person has decided on the map, else what the adapter gives; `RedoInfo` as for other items |
| POST `/api/p/:pid/maps/:id/status` | `{state?, note?, addNote?, files?, rev?}` → `MapItem`. `files` and `rev` (required with `approved`): as `MapItem` gave them; 409 when the files are others by now, with `redo` also when a `rev` is sent and is another one. `note` alone changes only the note. A map has no versions: a `version` → 400. The id may contain `/`: send it raw or URL-encoded |
| GET `/api/p/:pid/ui` | → `UiKit` (`tokens`, `components`, `design`) |
| GET `/api/p/:pid/design` | → `DesignSystem` (template ← game file ← studio file; docs/design-system.md) |
| GET `/api/p/:pid/design/check` | → `{ok, problems, sections[], tokens, components}`: what agents loop on |
| POST `/api/p/:pid/design/brief` | `{section?}` or `{component: {id} \| {group, name, text?}}` → `{brief}` (chat composer text) |
| POST `/api/p/:pid/design/<section id>/status` | `{state?, note?}` → `DesignSystem`. `note` alone changes only the note |
| POST `/api/p/:pid/ui/<component id>/status` | `{state?, note?, addNote?, version?, files?, rev?, seen?}` → `UiComponent`. `version`: the candidate sent back or approved. `files` and `rev` (required with `approved`): every studio path on screen, and the `rev` of those variants, sorted and joined with `.`; 409 when the item has other files or other content by now. `note` alone changes only the note. The id contains `/` (`<group>/<name>`): send it raw or URL-encoded. The id of a component merged into an item addresses that item. Approving an item with more than one candidate and no pick → 400 |
| GET `/api/p/:pid/org/suggest?domain=ui,entity,audio` | → `OrgSuggestion[]`: auto-classifier suggestions (category / feature / `source:` tag from words, paths and design-system specs; merges of look-alikes into one item with candidates or states). Pure read, never applied by itself; dismissed ones are left out |
| GET `/api/p/:pid/org/lint` | → `OrgLint`: per domain, counts per category / feature, unclassified ids, look-alike duplicates, bad ids, suggestions waiting; for audio also `undescribed`: ids with a take and no `description`. `ok` is false when any of them but the suggestions is not empty (`assetcrew lint`). `native` projects also get `metadata[]` (`MetaWarning`: `path`, `domain?`, `field`, `problem`) when a `meta.json`, `round.json` or sidecar holds a value that cannot be meant; it does not change `ok`, nor what any other route returns |
| GET `/api/p/:pid/org/catalog?from=studio` | → the effective classification in catalog-file shape `{ui, entities, audio}`; `from=studio` = only what was decided in the studio (what an agent copies into the game's `catalog.yaml`) |
| POST `/api/p/:pid/org/apply` | `{ops: OrgOp[]}` (≤ 100 ops, ≤ 2000 ids) → `OrgApplyResult` `{done, failed, results[{op, id, ok, error?}]}`. One overlay write and one `org.apply` event for the whole call. A malformed op (unknown op, bad domain, invalid tag / target id) rejects the call with 400 and changes nothing; a missing id fails only that id. Ops: `classify` (`category` / `feature`: string sets, `null` removes the studio override; `tags` replaces, `addTags` / `removeTags`), `merge` (UI: `ids` join `into` as `candidate` (default) or `state`, `labels` per id), `unmerge` (a member id, or an item id = all its members), `pick` (UI item candidate; a new pick on an approved item sets it back to `pending`), `status` (`ui` / `audio`; `on: {<id>: {version?, files, rev, seen?}}` names what was on screen and is needed to approve, as in the single routes; an item with an answered redo is refused, and one with a `newer` version unless `on` names the version), `archive` / `restore` (any domain), `dismiss` / `undismiss` (suggestion ids) |
| GET `/api/p/:pid/skills` | → `{id, description, scope:"project" \| "plugin" \| "global", plugin?}[]` (project `<root>/.claude/skills` and `.agents/skills`, then skills of enabled plugins, then `~/.claude/skills`, `~/.agents/skills`; front-matter only; first id wins) |
| GET `/api/p/:pid/events` | SSE of `StudioEvent` (overlay writes + file watcher) |
| GET `/api/p/:pid/history?entity=` | → `StudioEvent[]` (latest first) |
| GET `/files/:pid/<repo-relative path>?w=<px>` | file from the project root or the overlay; `w` returns a resized copy (cache in `.data/thumbs`). Must reject paths that escape the root. HTML and SVG are served with a `sandbox allow-scripts` CSP. Opened as a page (by `Sec-Fetch-Dest`, or by `Accept: text/html` when the browser sends no such header, as on plain HTTP) they redirect to `/files/~page/…` |
| GET `/files/~page/<grant>/:pid/<path>` | the same file for a sandboxed page: its relative URLs load without the cookie, from any origin. The grant covers the game and its `~design` folder, or one folder of `~overlay`, until the server restarts. Web file types only, no dotfiles, 403 otherwise; a symlink is judged by the file it ends at |

**What an approval covers.** Only what a person looked at ships.
1. An approval names what was on screen: `version` (slot version, concept option, audio take, UI candidate), its `files` and its `rev`, both as the API gave them. `rev` changes when a file is overwritten (also with the same size and time) or plays differently. The server looks at the disk again and answers 409 when files were added, removed or overwritten since the page was loaded, or when `files` or `rev` is absent. Media URLs carry a file's revision (`?v=`), so a page that reloads its data shows the new picture. An approval is stored that way: the version becomes the pick, and the entry keeps the studio path, size, times and content hash of every file that ships, plus `fps`, `anchor`, `clip` and `loop` of an animation (`ok` in `overlay.json`).
2. Without a `version` it stands for the version picked in the studio. The server never takes the newest one: 409 when nothing is picked, when a newer version answers the redo and the pick is not that one, when a `newer` version stands beside the approved one, or when a note comes with it and the item is not approved (a page loaded earlier that saves its note).
3. The files are compared on every read. When some were added, removed, swapped or overwritten in place, or the playback settings changed, `state` reads `pending` everywhere (lists, stages, overview, manifest, CLI) and `stale: {why: "files" | "content" | "playback" | "gone", files}` says why. Nothing is written: the same files coming back (a branch switched back) bring the approval back. New file times alone mean nothing, so a git clone or a copied data folder keeps every approval; they only make the server read the whole file again. Nor does another folder: when the asset folder moves, files with the same names and content in the same order stay approved under their new paths.
4. A new version, round, sound version or candidate next to the approved one does not touch it: it ships as before, with the same `pick` and `rev`. Nobody has looked at the new one, so `state` reads `pending`, `newer` is the newest such version and `stillApproved` the approved one. It is no request: it is in neither list of `assetcrew redo`. An approval records the versions there were (`ok.seen`) and the content of the first file of each (`ok.seenAs`). What is not in the record is new, and so is other content under a recorded id: a version that was deleted and its number used again. A page sends the ids it listed as `seen`; one that landed after the page was loaded then still waits, also when the older one is approved. Approving any version ends it (the approved one again keeps that one and its remark), and so does deleting the new one. The `note` is the remark on the approved version until the person changes it; then it is about the new one, `noteFor` names that one and `approvedNote` keeps the remark. A version is approved or sent back only with a text about itself: the remark does not become the request for a `newer` version. Sending back without a `version` is about the new one. `state:"pending"` takes the approval back. When the whole approved version is gone, the approval stays and the manifest reports it under `missing`; a UI item whose picked candidate is gone reads `pending` (`gone`), since its other files were not approved.
5. Picking something else, merging into an approved item and unmerging from one end the approval. Setting an item with merged members to `redo` or `pending` also ends the approvals its members had before the merge, and when they are unmerged from an item that is not approved they come back as `pending`; the one that was sent back stays `redo` with its note. An item, slot, entity or sound that is made again under an old id starts without the old one's review state. A UI item that a merge or the catalog creates counts as approved without a decision of its own only while every member is approved.

Approvals without `ok`, `ok.seen` or `ok.seenAs` (a seed file, an overlay from before this was recorded) are completed when the server opens the project: the content it finds then is taken as approved, the versions it finds beside the approved one as looked at, and an approval without a pick gets the version that shipped at that moment. This is saved, so later changes count. One whose files are missing at that time stays listed under `missing`, and what is written there later waits for review; one without a version to point at becomes `pending`. While the game folder itself has no assets nothing is recorded yet. Design sections are not compared: they never ship.

**Notes and redo.** A `note` is the open request on an item. Approving (any `…/status` route, or `org/apply` `status`) closes it: the note becomes `""` unless the same call sends a new one. The history keeps both: status events carry `note` (sent), `closedNote` (closed) and `version` (sent back or approved) in `detail`, and an `org.apply` event carries `closedNotes[{domain, id, note}]`. `addNote` (with `state`, instead of `note`) puts a line after what is written now, so it cannot overwrite a note saved a moment before; after an answer it replaces the finished request, unless the person has changed that text since.

`VersionInfo.checks` and `AudioItem.takes[].checks` (`Check[]`: `id`, `level: "look"|"info"`, `text`, `frames?`, `by?`) = what a tool measured or an agent noticed, from the version's `meta.json` (`docs/sync.md` "Checks"). They are shown beside Approve and never change a state or refuse a call. Adapters of plugins pass them through `readChecks` of the SDK.

The redo loop is the same for animation slots, concepts, audio and UI items with candidates (`RedoInfo` on `AnimSlot`, `EntityDetail.concept`, `AudioItem`, `UiComponent`, `ReviewTarget`; for maps see below):
1. `state:"redo"` stores the version it is about as `redoOn`: the `version` of the call, else the one that answered the last request, else the pick, else the newest. It also stores which versions existed then, whatever the call sends as `seen`: a version that landed after the page was loaded counts as known. To change only the note, send `note` without `state`; `redo` sent again without `version` while the item is still open does the same.
2. While nothing newer has been made, `state` is `redo`. A version that was already there when the person sent the item back is not an answer.
3. Once a new version, round, sound version or candidate exists (a studio edit counts), the API answers `state:"pending"`, the `note` stays as the request it answers, and `answeredBy` is that newest version. `noteFor` is the same version when the person has changed the note since: the text is then their remark on it. Filters, stages, the overview and the lists all use this state. Saving a note or picking keeps the link.
4. `approved` closes the note and drops `redoOn` and `answeredBy`; `redo` starts a new request.
5. A request about another version than the approved one (also about a `newer` one) leaves that approval alone: `stillApproved` names the approved version, `GET …/approved` keeps listing it, and `state` follows the request (`redo`, then `pending`). Its files are compared like those of any approval (3. and 4. above): changed ones give `stale` beside the request, a version that is gone is listed under `missing`. The `note` is about the other version, so the manifest gives the remark on the approved one instead (`approvedNote`), and approving that one again makes it the `note` again. The approval ends when any version is approved, another one is picked, the approved one itself (or its whole round or sound version) is sent back. A UI item without several candidates has one set of files, so sending it back always ends its approval.

A map has one set of files and no versions. Sending it back ends its approval and records the content of its files; `redoOn` is absent. Once those files have other content the request is answered: `state` reads `pending`, the `note` stays, and `answeredBy` is an id of the new content (`file-<hash>`).

In overlays written without `redoOn` a redo item stays `redo` until the person decides. An entry with `redoOn` but no list of existing versions (a seed file) is answered by whatever comes after that version. Design sections have no versions: they stay `redo` until their state is set.

`assetcrew redo [--answered] [--json]` lists what still needs work, across types, as `RedoItem[]` (concept, anim, other stages, audio, maps, UI items, design sections), with the version that was sent back. `--answered` adds the items a newer version has answered (`answeredBy` set, `path` of the new version): they wait for the person.

A `files.changed` event also comes from a layout folder that did not exist when the project was opened: missing folders are looked for every 2 s and watched from then on.

### Plugins and tools (docs/plugins.md)

| Method · path | Body → result |
|---|---|
| GET `/api/plugins` | → `PluginInfo[]` (status `running` \| `disabled` \| `error` + `error`, tools, adapters, skills, settings with secrets masked) |
| GET `/api/plugin-host/:id` | → `PluginInfo` |
| POST `/api/plugin-host/:id/enabled` | `{enabled: boolean}` → `PluginInfo` (saved in `.data/plugins.json` `disabled`) |
| POST `/api/plugin-host/:id/reload` | → `PluginInfo`: cleanup, re-read the manifest, import the current source, start. A failed reload stays `error` |
| GET `/api/plugin-host/:id/logs` | → `PluginLogLine[]` (last 400: loader lines, `ctx.log` / `ctx.error`, tool runs, uncaught errors from the plugin's files) |
| GET · PUT `/api/plugin-host/:id/settings` | PUT `{values: {<setting id>: string \| null}}` (null / "" clears the saved value) → `PluginSettingInfo[]`. Saved in `.data/plugin-settings.json` (mode 600). Secret values are never returned: `masked` = `••••` + last 4 |
| GET `/api/plugin-host/dirs` | → `PluginDirsInfo` (`dirs` from `.data/plugins.json`, `env` from `ASSETCREW_PLUGIN_DIRS`, `bundled`) |
| POST · DELETE `/api/plugin-host/dirs` | `{dir, allowInGame?}` (absolute) → POST `{added: PluginInfo[], dirs}`, DELETE `PluginDirsInfo`. 400 when the folder holds no `assetcrew-plugin.json`. POST answers 409 when the folder is inside a game or holds one: ask the person, then send it again with `allowInGame: true`. That confirms each plugin found inside a game now (`allowInGame` in `.data/plugins.json`) |
| GET `/api/plugin-token` | → `{token}`, new on every server start. Local requests from the studio's own origin only, else 403 |
| GET `/api/tools` · `/api/p/:pid/tools` | → `ToolInfo[]` (every tool of every running plugin, `available` + `reason`, `params`, `canSave`) |
| POST `/api/p/:pid/tools/:plugin/:tool/run` | `{target: ToolTarget, params?, saveAs?: "edit-version"}` → `ToolRunResult`. Target → files on the server: `{entity, roundId \| round, key}` concept option, `{entity, slot, version?}` slot version (several frames = media `frames`; no version = the pick), `{audio, take?}` (take = pick id `"<version>:<take>"`; none = the pick), `{path}` (repo-relative or `~overlay/…`), `{entity}` alone = the picked concept. Outputs are written to `.data/<pid>/plugins/<plugin>/<run-id>/` and served at `/files/<pid>/~overlay/plugins/…`. `saveAs` (or the tool returning it) adds the result as a new studio-made version (same as `…/edits`): on a slot version given as `frames` with several image outputs, all of them in order as one frames version with the source's `fps`, `loop` and `anchor` (a tool that crops, like trim, gives the new `anchor`; `saved.frames` = count); otherwise the first image output, as a concept option or a one-image slot version. 400 bad target / media / params, 404 unknown plugin or tool, 409 tool unavailable here, 422 the tool failed (`error` = its message) |
| any `/api/plugins/:id/<path>` | routes a plugin added (`ctx.addRoute`); 404 when it is not running |

Every `POST` / `PUT` / `DELETE` under `/api/plugin-host/` runs or reconfigures code. It needs the header `x-studio-token: <token>` from `GET /api/plugin-token` (403 without it) and is local-only (403 for remote key-cookie clients). Remote clients can list plugins and run tools.

A plugin folder inside a game that the person has not confirmed does not start, however it was registered and also when the game gained the plugin or was imported later: `status: "error"`, `inGame` = the game's id. The CLI follows the same rule.

### Organisation (docs/organize.md)

UI components, entities and audio items carry `OrgFields` (additive): `category` (level 1), `feature` (level 2), `tags` (free and `facet:value`), `orgFrom` (origin of each field), `time` (newest generation time; UI, entities and audio), `times` (every generation time of the item's files, ISO, oldest first, to the minute; the date filters match any of them). A generation time is the `time` of the file's sidecar / `meta.json` / `round.json`, else the file's modification time. A field is resolved in layers, highest wins: **studio** (overlay `org`) > **game** (sidecar `<file>.meta.json` / `entity.json` / audio `<item>/meta.json`, then the catalog `<base>/catalog.yaml|json`) > **rule** (`adapterConfig.organize.rules` in project.yaml) > **path** (layout tokens `{category}` `{feature}` `{tag}`). Tags of the lower layers add up; studio tags replace them.

UI items: variants carry `state` and `candidate` (layout tokens `{state}` `{candidate}`, or a merge). An item whose variants hold more than one candidate lists `candidates` (`model` read from the label) and may have a `pick`; components merged into it are listed in `members`; status calls and mentions of an old id reach the item (review state stored under an old id is not carried over). `GET /approved` ships only the picked candidate's files (`pick` = candidate id); an approved item with candidates but no pick is counted under `notApproved.ui`. Archived UI items (`archived: true`) are never in the manifest.

### Import a game (docs/import.md)

| Method · path | Body → result |
|---|---|
| POST `/api/import/scan` | `{root}` → `ImportReport & {suggestedId, suggestedNames, existing?}` (read-only, nothing registered) |
| POST `/api/import` | `{root, id?, names?, mode?: "auto" \| "force" \| "agent"}` → 201 `{project: ProjectInfo, report: ImportReport}`. `auto` (default): 422 `{error, report}` when the folder is not standard. `agent`: project registered with `importState:"draft"`, `report.brief` + `report.mappingFile` returned. 400 bad root, 409 id or folder already a project, also one that cannot open |
| GET `/api/import/:id/check` | → `ImportReport & {hasMapping, importState, mappingFile, brief?}` (with the agent's `.data/sandbox/<id>/layout.yaml` when present) |
| POST `/api/import/:id/apply` | → `{project, report}`; 422 when there is no mapping, it is invalid, or it finds nothing |
| DELETE `/api/import/:id` | registry entry moves to `.data/projects/.removed/`; game files and overlay stay. 400 for projects under `examples/` |

Imported projects are `.data/projects/<id>/project.yaml` (adapter `native`, `adapterConfig.layout`), loaded with `examples/` at start and registered at runtime without a restart. Roots are refused when they are, or contain, the home folder, are inside `~/.config`, `~/.ssh`, `~/Library`, `~/.claude`, `~/.paseo`, or overlap the AssetCrew repo.

### Chat

Two things can run an agent: a CLI the studio starts itself over [ACP](https://agentclientprotocol.com) (`apps/server/src/chat/cli.ts`), and Paseo (`paseo.ts`). `multi.ts` joins them behind one interface, `ChatBackend` (`backend.ts`). A provider id says which: `cli:<agent>` is a CLI, anything else is Paseo's. A session belongs to the one that made it (`cli-…` ids are the studio's).

| Method · path | Body → result |
|---|---|
| GET `/api/chat/status` | → `{state: "ready" \| "missing" \| "down", message?}`: `missing` = no agent CLI and no Paseo was found or switched on, `down` = Paseo does not answer and no CLI can be used |
| GET `/api/chat/providers` | → `ChatProvider[]`: CLIs that are found and switched on (`via: "cli"`; starts nothing, `unchecked` until one has told its models), then Paseo's (`paseo provider ls --json`, `paseo provider models <id> --json`; cache 5 min) |
| GET `/api/chat/sessions?project=` | → `ChatSession[]` (the studio's own, and Paseo agents labelled `studio=<project>`; `updated` = last activity when the backend reports it) |
| POST `/api/chat/sessions` | `{project, provider, model, thinking?, mode?, title?, text, mentions: MentionRef[]}` → `ChatSession` |
| POST `/api/chat/sessions/:id/messages` | `{text, mentions, behavior?: "queue" \| "steer" \| "interrupt"}` → `{ok}` (default `queue`) |
| GET `/api/chat/sessions/:id/stream` | SSE of `ChatItem` (history first, then live). `tool` items carry `kind` (`shell` \| `read` \| `edit` \| `write` \| `search` \| `fetch` \| `sub_agent` \| `plan` \| `other`), the file `path` when there is one, and `input` / `output` (≤ 4 KB each) for the expanded row; `todo` items are the agent's task list |
| POST `/api/chat/sessions/:id/stop` | → `{ok}` |
| POST `/api/chat/sessions/:id/permissions/:requestId` | `{allow: boolean}` → `{ok}` |
| GET `/api/chat/agents` | → `ChatAgentsInfo`: Paseo and every CLI with its state, command, version. Starts nothing |
| PUT `/api/chat/agents/paseo` | `{enabled}` → `ChatAgentsInfo` |
| PUT `/api/chat/agents/:id` | `{enabled?, command?}` → `ChatAgentsInfo`; `command: ""` goes back to the built-in one |
| POST `/api/chat/agents` | `{label, command}` → `ChatAgentsInfo`: adds a CLI that speaks ACP |
| DELETE `/api/chat/agents/:id` | → `ChatAgentsInfo`; only one that was added |
| POST `/api/chat/agents/:id/install` | → `ChatAgentsInfo`: installs the CLI's adapter (package and version fixed in `catalog.ts`) with npm into `<data>/agents`, without install scripts |
| POST `/api/chat/agents/:id/check` | → `ChatAgentsInfo`: starts the CLI, reads its models and modes, stops it. No prompt is sent |
| POST `/api/chat/mentions/resolve` | `{mentions}` → `{text, images: string[]}` (what the agent will receive; the web shows it as a preview) |

When nothing can run an agent, the chat routes that need one answer 503 with a readable `error`; `providers` and `sessions` return `[]` for `missing`. With a usable CLI, a Paseo that does not answer only takes its own sessions with it.

Changes under `/api/chat/agents` name programs to run, so they follow the rule for plugins: a local request with the `X-Studio-Token` header, else 403. `check` needs neither: like a message, it only starts what is switched on.

Rules for CLIs run by the studio:
- Settings are in `<data>/chat-agents.json`; sessions, transcripts and what each CLI last said about itself in `<data>/chat/cli/`. The transcript is the studio's own, so opening a session starts nothing.
- A command is a list of arguments, never a shell line. The program is a bare name (looked up in `<data>/agents`, `PATH` and the usual install folders) or a full path.
- Claude Code and Codex go through an adapter from npm, which runs the installed `claude` / `codex` (`CLAUDE_CODE_EXECUTABLE`, `CODEX_PATH`). A full path to the CLI as `command` says where it is; any other command replaces the adapter.
- Switching a CLI off or removing it stops its sessions. A changed command counts from the next message on.
- One process per open session, stopped after 10 idle minutes and with the studio; the next message resumes the session (`session/resume`, else `session/load`, whose replay is dropped).
- Order at start: model, thinking, mode, and only then the first prompt. A CLI may start in the person's own mode, so a prompt is never sent before the mode is known to be an allowed one.
- `catalog.ts` lists the modes the studio may set per CLI. Bypass, full access and yolo modes are on none of the lists; a CLI without a list is offered only modes known to ask or to change nothing, and is not started in one that sounds like acting unasked. A CLI that switches itself into any other mode is stopped. CLIs that act unasked by default get an env var that makes them ask (OpenCode, Goose).
- A CLI's own settings can still allow more than its mode says (`asks: "own"`); the settings page says so.
- The consent card shows the whole input of the call: the command, every other field, and the change when there is one.
- Consent is one-time: Allow answers with the CLI's `allow_once` option, Deny with `reject_once`. "Always" options are never used.
- ACP runs one prompt at a time: `queue` waits for the turn, `steer` and `interrupt` cancel it and go next. While the CLI is still starting they go along with the first message instead.
- The client offers no file or terminal access (`fs`, `terminal` are false), and account details a CLI reports are dropped.

Rules for the Paseo bridge:
- Call the `paseo` CLI with `PASEO_AGENT_ID` (and other `PASEO_*` agent-scope variables) removed from the environment.
- New session: `paseo run --no-wait --json --provider … --model … --thinking … --mode … --cwd <sandbox> --label studio=<project> --title …`. `<sandbox>` = `.data/sandbox/<project>` in the studio checkout and the session goes into the Paseo workspace given in `ASSETCREW_PASEO_WORKSPACE`. `--env ASSETCREW_DATA=<data dir>` tells plugin scripts where `plugin-settings.json` is; no setting value is ever passed (Paseo keeps `--env` values in plain text in its agent record). The sandbox `CLAUDE.md` / `AGENTS.md` lists the running plugins' setting names and that file, never values.
- A message with mentions is sent as: the user's text, then one block per mention:
  ```
  [@<label>]
  project: <id> (<root>)
  kind: <kind> · id: <id> · slot: <slot> · version: <version>
  state: <state> · pick: <pick>
  review note on <version> (sent back, not answered yet | answered by <version>, which waits for the person | written after this version came, waits for the person): <note>
  paths: <absolute paths, one per line>
  ```
  plus one thumbnail per mention (long edge ≤ 1280 px) passed with `--image`.
- The `review note` line is there when the person left a note on the item, or sent it back without one (`(none)`). An `entity` mention has one line per part (`review note on walk v01 …`). Line breaks in a note are indented; a note is cut at 4,000 characters.
- A `concept` mention with a `version` (`r2/A`, `r2A`, or `r2` for the whole round) is about that option; without one it is about the pick. Unknown → 400.
- A `slot` or `version` mention is about the `version` it carries (unknown → 400); a `slot` mention without one is about the pick. The `pick:` line always names the pick.
- Verified against the real CLI (2026-12-04): `paseo logs --json` items are `user_message | assistant_message | reasoning | tool_call | todo` (`--tail N` for the last N); `logs -f --json` prints replayed entries, then (marker on stderr) **deltas** — one chunk per line, same `messageId`. The server merges them, so `/stream` sends **cumulative** items and the web must **upsert by `id`** (assistant/thinking/tool/status/permission all repeat ids while they change). Status comes from polling `paseo inspect <id> --json` (`Status`, `PendingPermissions: [{id, tool}]`) → `status` item (id `status`) and `permission` items (`requestId` = Paseo permission id). A permission's `summary` is `<tool>: <input>` only when Paseo identifies the call (the payload carries the input, or a call id of a running tool), in full; otherwise just `<tool>` with `detailsUnavailable: true` (the card says so). The input is never taken from another call by name.
- `--workspace <id>` makes the agent's cwd the workspace root, so the server creates / reuses one Paseo workspace rooted at the sandbox (`AssetCrew · <project>`) instead; `ASSETCREW_PASEO_WORKSPACE` is used only with `ASSETCREW_PASEO_WORKSPACE_MODE=workspace`. Only Paseo's Claude, Codex and Antigravity (`antigravity-cli`) agents are listed; each offers only its allowed modes (`apps/server/src/chat/agents.ts`: Claude plan/default/acceptEdits/auto, Codex auto = "Default permissions"/auto-review, Antigravity default/accept-edits/auto/plan). Bypass and full access are never offered and are refused. Default when nothing is picked, per agent: the first listed model of the family in `defaults.model` (`opus`, `sol`, `neon`), else its first model; thinking `medium`; the mode that asks before acting (Claude `default`, Codex `auto` = "Default Permissions", Antigravity `default`). The user's settings and the project's `paseo:` config win over it. `POST /api/chat/sessions/:id/mode {mode}` changes the mode of an existing session, also while it runs (`paseo agent mode`).

## Auth

- Local requests: accepted only when the TCP peer is loopback, `Host` is localhost / 127.0.0.1 and no forwarding header is present. `Origin` (when present) must match host and port.
- Remote (tunnel): key in `~/.config/assetcrew/key`; `?key=` once sets an HttpOnly cookie. Applies to **every** route including chat and files.

## Plugins

Contract v1, manifest, server and web contexts, settings, tools: `docs/plugins.md`. Types: `packages/plugin-sdk/src/types.ts` (server), `packages/plugin-sdk/src/web.ts` (web), JSON shapes in `packages/schema/src/index.ts`.

Editors (web) are registered with `ctx.addEditor({manifest: EditorPluginManifest, mount(el, ctx)})`; `ctx = {project, entity, target, baseUrl, basePath, save(pngDataUrl, note), t}`. `save` calls `POST …/edits`. The host lists editors whose `accepts` matches the opened media.
