# concept-art

## Requirements

- Python 3.9+. No packages: standard library only.
- To generate: one API key (none for `--from-file`), in the environment, or saved in the studio (Settings > Plugins, read from `plugin-settings.json` in the studio data
  folder: `ASSETCREW_DATA`, default `.data/`):
  - `RUNWARE_API_KEY` (https://runware.ai): the default provider and the only one tested live.
  - `OPENAI_API_KEY` for `--provider openai`: **untested live**.
  - `GEMINI_API_KEY` for `--provider gemini`: **untested live**.
- Optional: `ffmpeg` (contact sheets: `sheet`), `cwebp` or an ffmpeg built with libwebp (exact crops when a size is not a
  multiple of 16), the `assetcrew` CLI (finds the project id and server; otherwise pass `--project` and `--server`).

## What it does

AssetCrew plugin: generate concept art for a game and land it where the studio shows it for review.

- **Concept rounds**: N options (A, B, C…) for an entity (character, enemy, prop, building, map, UI part), one line of
  variation per option, or N seeds of one prompt.
- **Refine**: use an option (`r1/A`) or any image as reference; the new round keeps its design and changes what you ask.
- **Pictures you already have**: `--from-file` files them as the options of a new round, without a provider, a key or a cost.
- **Turnaround sheets**: one character drawn front, three-quarter, side and back on one sheet.
- **Maps and UI parts**: `maps/<id>.webp` (+ sidecar `maps/<id>.meta.json` with model, cost, prompt), `ui/<group>/<name>.webp` (one file per id; replacing needs `--replace`).
- **The game's style**: the design system's style prompt (`GET /api/p/<pid>/design`, else
  `asset-studio/design/design-system.yaml`) is put in front of every prompt; `--no-style` for pure edits.
- **Prompt gate** before anything is sent: subject prompts stay short, no artist / "in the style of" names, no request for
  text, logos or signs when the design system forbids text, and a warning when the prompt touches one of the style's
  "Don't" / "never" rules. After generation the same rules are printed to check the outputs against.
- **Never overwrites**: each run claims the next free round `r<N+1>` (written to a temp folder, then renamed).
  `round.json` records `prompt`, `model`, `cost`, `note`, `time`, `refs`, `size`, per-option seed and cost.
- **Checks the studio** lists the new round / file (`GET /api/p/<pid>/entities/<id>`, `/maps`, `/ui`).

The agent skill is `skills/concept-art/SKILL.md`.

## Usage

```sh
concept_art() { python3 "/path/to/assetcrew/plugins/concept-art/scripts/concept_art.py" "$@"; }
cd /path/to/my-game
concept_art rules
concept_art concept fennick --prompt "Fennick, the fox archer: leaf-cloak ranger with a birch longbow" \
   --option "hood up, moss scarf" --option "hood down, lantern on the bow tip" --option "old fox, bark eyepatch" --dry-run
concept_art concept fennick --prompt "Fennick drawing an arrow, focused" --ref r1/B --n 2
concept_art concept fennick --prompt "Fennick, the fox archer" --turnaround --n 1 --ref r2/A
concept_art concept fennick --from-file hood.png --from-file scarf.png --prompt "Fennick, the fox archer" --model "my paint app"
concept_art map gloam-marsh-night --prompt "a misty marsh at night, a winding boardwalk lane, 10 round build spots" --size 1920x1080
concept_art sheet fennick --out /tmp/fennick.jpg
```

`rules` prints the style prompt and the rules, `sheet` puts the newest round into one image. The first line defines a shell
function (bash and zsh); define it again in every new shell. Outside the game folder, add `--root /path/to/my-game`.

`--kind` and `--name` go with a new entity. The kind must be one the project has for entities (not a map, UI or audio kind): the script stops before it sends or writes
anything and names them. A project that declares no kinds takes a new one. The framing text comes from the kind; `--frame` picks another.

`--from-file` (only for `concept`, repeatable, one per option in order) takes PNG, WebP or JPEG files up to 50 MB and copies them unchanged. It refuses the same
picture twice, or a copy of a `--ref`. `round.json` gets `provider: "local-file"`, cost 0, the real pixel size, the `--model` name you
give and the `--prompt`, if any, with the game's style in front (`--no-style --frame none` records only your words). It never holds the path of the source file.

When some options of a round fail, the others are still written, under their own letters. The script then names the missing ones,
says how to continue and exits with code 4.

Common options: `--root <game repo>`, `--project <id>`, `--server <url>` (default `http://127.0.0.1:8790`, or
`ASSETCREW_URL`), `--provider runware|openai|gemini`, `--model <preset or id>`, `--size WxH`, `--seed N`, `--dry-run`,
`--force` (send despite a failed gate), `--cost-log <costs.jsonl>`.

## Providers and prices

Runware (default). Prices are what the API returned with `includeCost` on 2026-12-10 for one 1024×1024 image; reference
images add input cost (FLUX 3 Klein: $0.0059 at 1024² with one reference, $0.0083 for a 1600×900 map edit).

| `--model` | Runware model | $ / image | Notes from our test (same prompt, Lanternwood style) |
|---|---|---|---|
| `default` | FLUX 3 Image Klein (`bfl:flux@3-image-klein`) | 0.0024 | Painterly gouache look, clean silhouette; edits with a reference keep the design and composition well (used for the demo map). |
| `fast` | FLUX.2 [klein] 9B (`runware:400@2`) | 0.0013 | Good storybook look; reads ideas loosely (moth-wing cloak became fairy wings). |
| `best` | Nano Banana 2 (`google:4@3`) | 0.069 | Best costume reading and detail; use for final refinements. |
| `nano-lite` | Nano Banana 2 Lite (`google:nano-banana@2-lite`) | 0.034 | Painterly, good. |
| `seedream` | Seedream 4.0 (`bytedance:5@0`) | 0.03 | Bold, more cartoon; once left a signature-like mark in a corner. |
| `z-image` | Z-Image Turbo (`runware:z-image@turbo`) | 0.0023 | Clean, plainer. |

Any other Runware image model id works with `--model <id>` (sizes must suit the model: Seedream 4.5 needs at least
3.7 MP, for example; the API error says so).

**OpenAI, untested live** (`--provider openai`, `OPENAI_API_KEY`, model `gpt-image-1` or `OPENAI_IMAGE_MODEL`): text-to-image through
`/v1/images/generations`, references through `/v1/images/edits`; sizes snap to 1024², 1536×1024 or 1024×1536. The cost in
`round.json` is an estimate from the returned token usage at gpt-image-1 list prices (`costEstimated: true`).

**Gemini, untested live** (`--provider gemini`, `GEMINI_API_KEY` or `GOOGLE_API_KEY`, model `gemini-2.5-flash-image` or
`GEMINI_IMAGE_MODEL`): `generateContent` with image output, references as inline images, aspect ratio from the size.
The API returns no price: `GEMINI_IMAGE_COST` (default 0.039 USD per image) is recorded; set it to 0 on a free tier.

The OpenAI and Gemini providers follow the public API docs but were **not run live** by the authors (no keys at hand).
If one fails, the error message from the API is printed as is.

## Cost log

Every paid call appends `{at, model, cost, out}` to `<game>/asset-studio/costs.jsonl`, also when its picture did not arrive. `cost` is
`null` when the provider gave no price; the weekly sum leaves such a line out. The studio sums every `costs*.jsonl` under
the game folder for the weekly spend on its overview. `--cost-log` or `ASSETCREW_COST_LOG` picks another file; outside the game
folder the studio does not count it. Commit the log or add it to the game's `.gitignore`, as you prefer.

## Never in the repo

Keys come only from the environment / plugin settings. `round.json` holds repo-relative paths, never absolute ones, and
never a key.
