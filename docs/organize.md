# Organise assets

A game collects hundreds of generated assets. Without a place for each one, a flat list of 180 UI parts mixes screen mockups with icons, explorations with shipped files, and shows the same part twice because two models drew it. This doc is the guideline (a small fixed taxonomy and naming rules) and the mechanism (where the classification lives, how the studio shows it, what checks it).

Code: `apps/server/src/organize.ts` (layers, merges, suggestions, lint), `apps/server/src/orgRoutes.ts` (routes), `apps/web/src/components/Organize.tsx` (tree, facets, Inbox, bulk). Routes and types: `docs/contract.md` § Organisation.

## The taxonomy

Three levels, the same shape everywhere:

| | Level 1 | Level 2 | Level 3 (the item) | Inside one item |
|---|---|---|---|---|
| **Game UI** | `category`: `screen` · `component` · `icon` · `background` · `font` · `fx` | `feature`: the screen or feature it belongs to (`shop`, `battle-hud`, `unit-popup`, `common`) | one component id `<group>/<name>` | **states** (normal, pressed, disabled…) and **candidates** (tries to pick from) |
| **Entities** | the `kind` (hero, enemy, tower…) | `feature` (`hero-roster`, `waves`, `boss-fight`) | the entity | concept rounds, animation versions (already in the entity) |
| **Audio** | the `kind`: `sound` · `music` · `voice` | `feature` (`combat`, `menus`, `base`) | the sound | versions and takes |

UI categories:

| Category | What belongs there |
|---|---|
| `screen` | a mockup of a whole screen or popup at device size |
| `component` | a reusable part: button, panel, frame, bar, cell, tab, badge, banner |
| `icon` | a symbol: currency, stat, skill, item, race, slot symbol |
| `background` | a backdrop a screen sits on |
| `font` | a font file or bitmap font |
| `fx` | a UI effect: glow, sparkle, particle sheet |

Rules, each with why:

1. **Level 1 is a fixed list; level 2 is the game's own words.** A fixed first level lets anyone find "all icons" in any game; features differ per game, so they are free (kebab ids).
2. **Every item has a level 1 and a level 2.** An item without them lands in the Inbox; a reviewer should never scroll a flat list to find the shop icons.
3. **States are variants of one item, never separate items.** `button/primary` with `normal`, `pressed`, `disabled` files is approved once and ships together; three items would be approved three times and drift apart.
4. **Candidates of the same item (other models, prompts, tries) are options of one item, never separate items.** The decision is "which one", so they belong side by side with one pick; `shop/chest_gpt` and `shop/chest_flux` as two items hide that they compete, and both could be approved.
5. **An item with candidates is approved only with a pick, and only the pick ships.** The approved manifest must never hand the game two versions of one part.
6. **Mark exploration and shipped work with `source:`** (`source:exploration`, `source:shipped`). Research mockups and engine assets need different reviews; the facet keeps them apart without moving files.
7. **Classification is metadata, not the path.** Moving an item to another feature in the studio must not rename files or break approvals, so ids stay stable and the place is stored next to them.
8. **Tags are free words or `facet:value`.** Use the shared facets so filters work across games: `screen:`, `feature:`, `style:`, `model:`, `source:`. Free tags (`currency`) are for anything else.

### Ids

- Lower-case kebab, one separator style: `button/primary-pressed`, not `Button/Primary_Pressed`. Why: ids are file names, URLs and overlay keys at once; mixed case and mixed separators make look-alikes that tools cannot match.
- One language per game, or language-neutral English. Why: `icon/bouclier` next to `icon/shield` reads as two things.
- No model, try or state words in an item id: put them in the candidate or state. Why: `chest_gpt` turns a candidate into an item (rule 4).
- Never reuse an id for a different thing. Why: the studio keeps review state by id.

`assetcrew lint` reports ids with upper case, spaces or mixed separators.

## Where the classification lives

The studio never writes the game repo (CLAUDE.md §5). A field is resolved in layers; the highest layer that sets it wins:

| Layer | Where | Written by | Origin shown in the UI |
|---|---|---|---|
| studio | the overlay `.data/<project>/overlay.json` (`org`) | the person in the studio, or an agent over HTTP | set in the studio |
| game | sidecar next to the asset, then the catalog index file, in the game repo | the agent that generated the asset | catalog / sidecar in the game repo |
| rule | `adapterConfig.organize.rules` in the project's `project.yaml` (the mapping) | whoever writes the mapping (import agent, person) | project rule |
| path | layout tokens `{category}` `{feature}` `{tag}` `{state}` `{candidate}` | the folder layout | folder layout |

Tags of the lower layers add up; tags set in the studio replace them. `null` (over HTTP) removes a studio override, so the item falls back to the layers below.

### In the game repo (agents write this)

**Catalog** `<base>/catalog.yaml` (or `.json`; `<base>` = `asset-studio/` in the standard layout, the layout's `base` otherwise):

```yaml
ui:
  button/primary: { category: component, feature: common, tags: [style:wood-amber] }
  button/primary-pressed: { item: button/primary, state: pressed }        # a state of another item
  icon/gem_gpt: { item: icon/gem, candidate: gpt }                         # a candidate of another item
entities:
  wolf: { feature: waves, tags: [tier:1] }
audio:
  ui-click: { feature: menus }
  hit:                                                                     # what the sound is for (docs/sync.md)
    feature: combat
    names: { en: Hit }
    description: { en: "An arrow lands on an enemy: a short, dull thump." }
    entity: wolf                                                           # or image: <repo-relative picture>
```

**Sidecars** next to the asset, for one item at a time:
- UI: `<file>.meta.json`, or `<item folder>.meta.json` next to a folder of state files (`ui/button/primary.meta.json`), with the same fields as a catalog entry.
- Entities: `category`, `feature`, `tags` in `entity.json`.
- Audio: `audio/<kind>/<id>/meta.json`. When two kinds share an id, the catalog key is `<kind>/<id>`. The same file carries what the sound is for: `names`, `description`, `image`, `entity` (`docs/sync.md`). When several sounds share one folder (`sfx/<id>.ogg`), these go into each sound's catalog entry instead.

**Layout paths** (standard layout) put states and candidates where the studio finds them without metadata:

```
ui/<group>/<name>.png                         one file, one state
ui/<group>/<name>/<state>.png                 states of one item: normal.png, pressed.png, disabled.png
ui/<group>/<name>/<candidate>/<state>.png     candidates of one item, each with its states: r2/normal.png, gpt/normal.png
```

A file next to a candidates folder (`ui/icon/moonstone.png` beside `ui/icon/moonstone/teal/normal.png`) is the candidate `original`.

### In the mapping (mapped layouts)

A mapped layout can capture the same tokens (`docs/import.md`): `{candidate}` for a folder that holds one try per item, `{state}`, `{feature}`, `{category}`, `{tag}`. Rules classify many items at once; they match the item id (`match`) and / or the path of its first file (`path`), `*` inside one folder name, `**` across folders, and may use `{group}`, `{name}`, `{id}` in values:

```yaml
adapterConfig:
  organize:
    rules:
      - { path: "docs/research/**", tags: [source:exploration] }
      - { match: "mock/*", category: screen, feature: "{name}" }
      - { match: "icon/*", category: icon, feature: common }
      - { match: "**", domain: audio, path: "audio/ui/**", feature: menus }   # domain: ui (default) | entity | audio
    words: { mock: screen, bouton: component }   # extra words the suggester understands (the game's own shorthand)
    models: [pixart]                         # extra model tokens for look-alike detection
    states: { sel: selected }                # extra state words
    catalog: [assets/catalog.yaml]           # where the catalog is, when not at <base>/catalog.yaml
```

Rules apply by themselves; `words`, `models` and `states` only feed suggestions. The import agent may put `organize:` next to `layout:` in its mapping; apply copies it into `project.yaml`.

### In the studio (the person decides)

Everything set in the UI goes to the overlay through `POST /api/p/<pid>/org/apply` (one call, one write, one event): `classify` (category, feature, tags), `merge` (into one item as candidates or states), `unmerge`, `pick`, `status`, `archive` / `restore`, `dismiss`. Merged components keep their old ids as aliases: status calls and @mentions of an old id reach the item. Review state stored under the old id is not carried over: the item is reviewed as a whole. Merging into an approved item, or taking a member out of it, sends it back to review, and so does a catalog entry or a new file in the game repo. Members taken out of an item that is not approved come back as `pending`, also when they were approved before the merge; the one that was sent back stays `redo` with its note. When the last member leaves an item that has no files of its own, its review state and pick go with it. `GET /api/p/<pid>/org/catalog?from=studio` returns what was decided in the studio in catalog shape, so an agent can copy it into the game's `catalog.yaml` and the decision survives a new studio.

## The studio

Game UI → UI components, entity lists and Audio share one mechanism:

- **Tree**: level 1 → level 2 with counts; *Unclassified* collects items without a place. Click a node to filter.
- **Facets**: one chip per `facet:` (`model`, `source`, `style`, `state`…) and free tags; AND across facets, OR inside one. Plus review state, **New** (generations newer than your last *Mark all seen*), Archived.
- **Generation date**: *Today*, *Yesterday*, *Last 7 days* chips with counts; the **Generated** facet lists every day something was made (with counts), *Last 30 days* and a from / to range. An item matches when any of its files was generated in the range, so a component first made on the 16th and retried today shows under both days. Days are the viewer's local days. *Group: generation day* turns the browse view into a timeline: newest day first, newest item first, each item on the day of its newest generation inside the filter.
- **Generation time** of a file: the `time` of its sidecar (`<file>.meta.json`, `<item folder>.meta.json`) or of the `meta.json` / `round.json` in its folder, else its modification time. Entities get one time per concept round, animation version, model file and studio edit. Items carry `time` (newest) and `times` (all, to the minute).
- **Inbox**: suggestions (look-alike sets to merge, groups of items to place, each with *Accept*, *Accept all n* and *Dismiss*), items without a place, items new since the last visit, items with a newer version than the approved one.
- **Bulk select**: checkbox on each card, then Approve, Redo with a note, Tag, Move, Merge, Archive. The toast says how many changed and why any failed ("pick one of the 2 candidates of … before approving it").
- **Compare**: an item with candidates opens them side by side with their states; *Pick this*, then *Approve pick*. Approve stays disabled until there is a pick. *Unmerge* undoes a merge.
- Every filter is in the URL, so a link shows the same view.

## Checks

- **Auto-classifier** (`GET /org/suggest`): suggests, never applies. It reads group, name and folder words (English defaults plus the project's `words`), design-system component specs (a spec id means `component`; spec `states` confirm state merges), the folder (`research`, `concepts`, `drafts`… → `source:exploration`; `assets`, `public`, `res`… → `source:shipped`), and look-alikes: names equal once a model token (`gpt`, `nb3`, `mj`, `flux`…), a try token (`v2`, `r3`, `alt`) or a trailing state word (`pressed`, `disabled`, only next to an existing base item) is removed. Dismissed suggestions do not come back.
- **`assetcrew lint`** (`GET /org/lint`): per domain, counts per category and feature, unclassified ids, look-alike duplicates (model / try / state, and the same name twice in one category and feature), bad ids, sounds with a take and no `description`, suggestions waiting. Exit 3 when anything is reported. For `native` projects it also warns about metadata that cannot be meant (docs/sync.md, "Rules"); warnings do not change the exit code. Run it after a generation batch.

## Checklist for an agent that generates assets

1. Pick the item id first: reuse the id the studio shows; a new id follows the id rules above.
2. A new try of an existing item is a **candidate** of it (`ui/<group>/<name>/<candidate>/…`, or `{item, candidate}` in the catalog), never a new item. A new state is a **state** of it.
3. Write the item's `category`, `feature` and `source:` tag into the catalog or the sidecar in the same change as the files.
4. Run `assetcrew lint`: no new unclassified items, no new look-alikes, no sound without a description.
5. Tell the person what to review (the item, and for candidates that a pick is needed).
