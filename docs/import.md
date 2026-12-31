# Import a game into AssetCrew

Two paths:

1. **Standard layout**: the game keeps its studio assets as described below. Import is automatic: give the folder and the studio checks the rules and adds the project. No config needs writing.
2. **Not standard**: the studio adds the game as a **draft** and an agent writes a *mapping* (path patterns) that tells the studio where this game keeps each kind of file. The agent never moves, renames or writes game files; the mapping is data stored by the studio.

Code: `apps/server/src/adapters/native.ts` (patterns and adapter), `apps/server/src/importer.ts` (rules, routes). CLI: `assetcrew import scan <folder> [--mapping layout.yaml]`.

## Standard layout

Everything lives under `asset-studio/` in the game repo. If the repo has no `asset-studio/` folder but has `entities/` at its root, the root is used instead.

```
asset-studio/
  project.yaml                          optional: names, kinds (slots, stages), layout overrides
  entities/<id>/entity.json             {kind, names{en,vi}, group?, level?, upgradeOf?, parent?, fields{}}
  entities/<id>/concept/r<N>/<KEY>.png  concept round N, options A/B/C (png | webp | jpg)
  entities/<id>/concept/r<N>/round.json optional {prompt, model, cost, note, time}
  entities/<id>/anim/<slot>/<vNN>/<frame>.png   frames 0001.png … (or one .mp4 / .webm / .glb)
  entities/<id>/anim/<slot>/<vNN>/meta.json     optional {fps, model, note, cost, anchor:[x,y], loop}
  entities/<id>/model/<name>.glb        3D model (stage "model")
  audio/<sound|music|voice>/<id>/<vNN>/<take>.ogg   (ogg | mp3 | wav | m4a)
  audio/<sound|music|voice>/<id>/<vNN>/meta.json    optional {model, cost, prompt, note, time, takes{<take>: {model, cost, seconds}}}
  audio/<sound|music|voice>/<id>/meta.json          what the sound is for {names, description, image | entity} (docs/sync.md)
  maps/<id>.png
  maps/<id>.meta.json                   optional sidecar {model, cost, prompt, note, time}
  ui/<group>/<name>.png                 one UI part (or <name>/<state>.png, <name>/<candidate>/<state>.png: docs/organize.md)
  catalog.yaml                          optional: category / feature / tags, merges; what each sound is for when it has no folder of its own (docs/organize.md)
  ui/tokens.json                        optional: flat [{id, group, value, use?}] or nested JSON (see design-system.md)
  design/design-system.yaml             optional: the game's design system (docs/design-system.md)
```

### Rules the import checks

| Rule | Passes when |
|---|---|
| `layout` | every pattern is valid and stays inside the repo |
| `base` | `asset-studio/` exists (or `entities/` at the root) |
| `found` | at least one entity, sound, map or UI part was found |
| `coverage` | at least **90 %** of the image / audio / video / 3D files under the base match a pattern |
| `ids` | ids use letters, digits, `_ . -` and start with a letter or digit |
| `kinds` | every entity has a kind (`entity.json` `kind`, or `{kind}` in the pattern). Advisory: entities without one get kind `asset` |

`layout`, `base`, `found`, `coverage` and `ids` must pass for an automatic import. Folders called `node_modules`, `.git`, `dist`, `build`, `target` and dot-folders are skipped. A scan stops after 60 000 files.

Kinds and animation slots need no config: each new `kind` value becomes a kind, and its slots are the slot folders found. Page kinds (`sound`, `music`, `map`, `ui`, and `voice` when voice files exist) are added too. To name kinds, set icons or mark slots as required, declare `kinds` in `asset-studio/project.yaml` (same shape as `examples/*/project.yaml`).

Review state (picks, approvals, notes) is kept in the studio overlay (`.data/<id>/`), so the game repo is only read. After the import, how new assets keep showing up and how the game takes approved ones back: `docs/sync.md`.

A plugin folder inside an imported game does not run until you confirm it, also when it was added before the import (`docs/plugins.md`).

## Import in the UI

Project switcher → **＋ Import game** → folder path → **Check**. The report lists each rule, the counts per kind and the folders whose files were not matched.
- Standard → **Import**: the project opens right away.
- Not standard → **Import with agent**: the project is added as a draft and the chat opens with a brief already written. Send it with any model. Or choose **Import as is** to keep only what the standard layout finds.

HTTP: `POST /api/import/scan {root}` · `POST /api/import {root, id?, names?, mode: auto|force|agent}` · `GET /api/import/:id/check` · `POST /api/import/:id/apply` · `DELETE /api/import/:id` (see `contract.md`).

## Import by agent

Write the mapping to `.data/sandbox/<id>/layout.yaml` (the brief gives the absolute path). Each value is a pattern, or a list of patterns, matched against paths relative to `base`. Keys you leave out keep the standard pattern.

```yaml
layout:
  base: .                         # folder inside the repo the patterns start from
  entity: art/{kind}/{id}         # entity folder; must contain {id}
  entityMeta: '{entity}/info.json'
  concept: ['{entity}/concept_{round}_{key}.{img}', '{entity}/sheet.{img}']
  anim: '{entity}/anim/{slot}/{version}/{frame}.{media}'
  model: '{entity}/*.glb'
  audio: sfx/{kind}/{id}.{audio}
  map: levels/{id}/bg.{img}
  ui: ui/{group}/{name}.{img}
  design: docs/ui/design-system.yaml   # the game's design-system file, if it keeps one
  kindMap: { chars: hero, mobs: enemy, sfx: sound, bgm: music }
  defaultKind: prop
organize:                         # optional: classification rules and words (docs/organize.md)
  rules: [{ match: "icons/*", category: icon, feature: common }]
kinds:                            # optional: names, icons, required slots
  - { id: hero, names: { en: Heroes, vi: Nhân vật }, icon: "🗡️", representation: frames, stages: [concept, animation], cardFields: [], animSlots: [{ id: idle, names: { en: Idle }, required: true }] }
```

Pattern tokens: `{id} {kind} {round} {key} {slot} {version} {frame} {take} {group} {name} {file} {variant}` capture one path part, and so do the organisation tokens `{category} {feature} {tag} {state} {candidate}` (`docs/organize.md`: a folder per try of a UI part is `{candidate}`, not `{variant}`); `{entity}` pastes the `entity` pattern; `{img}` = png/webp/jpg, `{audio}` = ogg/mp3/wav/m4a, `{video}` = mp4/webm, `{media}` = img + video + glb; `*` = anything inside one folder name, `**` = any number of folders. A token may appear once per pattern. Missing `{round}` → round 1, missing `{version}` → `v01`, missing `{key}` / `{take}` → the file name.

Loop: write the mapping → `GET /api/import/<id>/check` (or `assetcrew import scan <root> --mapping <file>`) → repeat until coverage ≥ 90 % or every unmatched folder is explained (raw source art, evidence screenshots, third-party packs, build output) → `POST /api/import/<id>/apply`. Apply needs valid patterns and at least one asset; it turns the draft into an active project and writes the layout into `.data/projects/<id>/project.yaml`.

Moving or renaming the game folder later: stop the studio, correct `root` in `.data/projects/<id>/project.yaml`, start it again. Reviews stay with the project id, so do not import the folder a second time. Until then the project is listed with the reason it cannot open, as it is when `project.yaml` has an error.

When patterns cannot express where the game keeps its state (for example picks stored inside one big JSON), map the files with patterns anyway and say so in the reply: such a game needs a code adapter: a plugin that adds a storage adapter (`ctx.addAdapter`, see `docs/plugins.md`).
