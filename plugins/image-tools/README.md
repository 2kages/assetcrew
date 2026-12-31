# Image tools

Bundled AssetCrew plugin, and the reference example for writing one (`docs/plugins.md`).

## Requirements

- `sharp`, installed by the studio's `pnpm install`.
- Optional: `pngquant` on PATH, for `png-quantize` only.
- No API key, no cost.

## Tools

| Tool | Runs on | What it does | Needs |
|---|---|---|---|
| `webp` | image, frames | Convert to WebP (quality, lossless), reports the size change | nothing (sharp) |
| `png-quantize` | image, frames | Palette compression with pngquant, usually 60–80% smaller | `pngquant` on PATH; shown as unavailable otherwise |
| `resize` | image, frames | Scale by a percentage, smooth or nearest (pixel art). Can save the result as a new version | nothing |
| `trim` | image, frames | Crop empty borders; all frames of an animation get the same crop. Can save as a new version | nothing |

Outputs go to `.data/<project>/plugins/image-tools/<run-id>/` and are offered for download; the game repo is never written.

Run from the studio: **Tools** page, or the **Tools** button on a concept option or slot version.
From an agent: `assetcrew tool run image-tools/resize --entity <id> --slot idle --param scale=50`.

No settings.
