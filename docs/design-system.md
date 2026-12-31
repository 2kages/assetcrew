# Design system

Each game in AssetCrew has a design system: the style and the rules its UI is made by. People review it under **Game UI → Design system**. Agents read it before they draw any UI. Every `ui` @mention and every "with agent" brief carries a pointer to it.

Code: `apps/server/src/design.ts` (template, reading, tokens), `apps/server/src/designBrief.ts` (agent briefs), `apps/web/src/pages/GameUi.tsx`.

## Where it comes from

Three layers merge section by section. For each field, a later layer wins.

1. **Template.** The studio's standard sections (table below). Every game gets them, so nothing is forgotten. An empty section shows as *missing*, with a hint of what belongs there.
2. **Game file.** The game's own design file, read in place:
   - Standard layout: `asset-studio/design/design-system.yaml` (or `.json`). This is layout key `design`; a mapping can point it elsewhere.
   - Code adapters: `adapterConfig.design: <repo-relative path>`.
3. **Studio file.** `.data/sandbox/<project>/design/design-system.yaml`, written by agents from the studio chat (the sandbox is the agent's cwd). The brief gives the absolute path.

**Reference files, don't copy them.** Point at the game's token file, images and HTML pages by path, so the studio always shows the live version. A copied value drifts from the game.

Review state (approve / redo per section) lives in the overlay, like every other review. When the file has no `state:` and nobody has reviewed the section, the state is derived: empty means *missing*, anything else means *pending*.

## Standard sections

| id | type | holds |
|---|---|---|
| `style` | content | Art direction: mood, art style, materials, do / don't, reference images. `prompt:` holds the style prompt that agents put in front of every UI image prompt. |
| `principles` | content | Numbered UX / interaction rules, each with `why`. |
| `tokens` | tokens | Colors, fonts and type scale, spacing, radius, stroke, shadow / glow, motion. Values come from the token files in `tokens:`. |
| `layout` | content | Orientation, base size, safe areas, scale rule, fixed regions. |
| `components` | components | Specs: one item per component. Item `id` = component id `<group>/<name>`, with `states:`. A spec with no image shows as a missing component with a "Create with agent" button. |
| `icons` | content | One concept = one icon: concept → icon. |
| `screens` | content | Mockups at real device size (images or live HTML pages). |
| `motion` | content | Transitions, press feedback, shake / hit stop, and how rewards land. |
| `references` | content | What was learned from reference games (screenshot + rule). Learn layout and information; never copy art or names. |
| `checklist` | content | Questions every new screen or component must pass. The template ships generic defaults. |
| `decisions` | content | Owner decisions (date + quote) and open questions. |

A game adds its own sections the same way, with any id (for example `tutorial`, `menus`, `targeting`, `render`). They are listed after the standard ones.

## File format

```yaml
names: { en: Lanternwood UI, vi: UI Lanternwood }
version: "0.8"
tokens:                          # token files, read live (repo-relative, or ~design/…)
  - asset-studio/ui/tokens.json
sections:
  - id: style                    # standard id, or your own
    names: { en: Art direction, vi: Phong cách }   # optional for standard ids
    type: content                # content | tokens | components (default content)
    state: pending               # optional: missing | pending | approved | redo
    summary: One line.
    body: |                      # markdown
      Flat panels, small radius, thick dark outline…
    keywords: [flat, bold outline, warm gold accents]
    prompt: "mobile game UI, flat panels with 3px dark outline, …"
    images: [asset-studio/design/style-board.webp, { path: ~design/ref/a.png, caption: "Lobby mood" }]
    pages: [{ path: asset-studio/design/gallery/index.html, title: Gallery }]
    items:
      - { id: one-primary, title: "One primary button per screen", why: "the eye finds the next action", image: path.png }
  - id: components
    items:
      - { id: button/primary, title: Primary button, text: "Main action, bottom right", states: [normal, pressed, disabled] }
```

Paths:
- A plain path is relative to the game repo root.
- `~design/…` is a file in the studio design folder.
- `http(s)://…` is allowed for `pages` only, as a link.

A path that leaves the project is an error. A file that does not exist is a warning.

When several layers define the same token id, the later one wins: adapter, then game file, then studio file, then `~design/tokens.json`.

**Token files** can be any of these:
- A flat list `[{id, group, value, use?}]`.
- Nested JSON / YAML: W3C `$value` / `$description`, `{v, use}` or `{value, use}` leaves, or plain values.

In a flat list, a font token may carry `file` (repo-relative or `~design/…`), and the page then loads that font for its sample. The top-level key becomes the group. A small object whose children are all plain values becomes one token, so `{size: 30, weight: 800, use: …}` reads as `size 30 · weight 800`. A `note` on a group is kept as its own token.

## Components made in the studio

An agent saves new UI parts to `.data/sandbox/<project>/design/ui/<group>/<name>/<state>.png`, or `…/<group>/<name>.png` when the part has one state. They show at once in Game UI → Components as source *studio*, next to the parts the game repo already has. The game repo is never written.

## Agent loop

- Open a brief in the chat from Game UI:
  - "Build design system with agent", for every section.
  - The 🤖 button on a section, for that section only.
  - "New component with agent", or 🤖 on a component card.
- Check: `curl -s http://127.0.0.1:8790/api/p/<project>/design/check` returns `ok`, the problems, and what each section holds. Repeat until there are no errors.

HTTP:
- `GET /api/p/:pid/design`
- `GET /api/p/:pid/design/check`
- `POST /api/p/:pid/design/brief {section?} | {component: {id} | {group, name, text?}}` → `{brief}`
- `POST /api/p/:pid/design/:section/status {state, note?}`
- `GET /api/p/:pid/ui` → `{tokens, components, design}`
