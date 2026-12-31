# game-audio

## Requirements

- Python 3.9+. No packages: standard library only.
- `ffmpeg` and `ffprobe` with libopus (macOS `brew install ffmpeg`, Debian/Ubuntu `apt install ffmpeg`, Windows
  `winget install ffmpeg`). Without libopus it falls back to Ogg Vorbis; without ffmpeg it stops with this message.
- `RUNWARE_API_KEY` (https://runware.ai), in the environment, or saved in the studio (Settings > Plugins, read from `plugin-settings.json` in the studio data
  folder: `ASSETCREW_DATA`, default `.data/`). Every model below runs through
  Runware, so no Google or other key is needed. `check` and `--from-file` need no key.
- Optional: the `assetcrew` CLI (finds the project id and server; otherwise pass `--project` and `--server`).

## What it does

AssetCrew plugin: sound effects, music loops and voice lines, written as new versions where the studio reads them:
`audio/<sound|music|voice>/<id>/v<NN>/<A|B|C…>.ogg` + `meta.json`.

- **Sound effects**: several takes per version; each take is trimmed to the sound (relative to its own peak and noise
  floor, so a hiss tail goes too), peak-normalized and encoded as mono Opus (a few KB).
- **Music loops**: a loop point search (onset + loudness envelopes; whole bars when you give `--bpm`), an equal-power
  crossfade of the tail into the head so the loop plays back to back without a seam, one constant gain to -16 LUFS (true
  peak about -1.5 dBTP; no dynamic loudness processing that would change the level across the seam), Opus 96 kb/s, and a
  seam check on the encoded file (sample jump and 50 ms level step at the loop point compared with the rest). The check
  catches clicks and level jumps only; a phrase or arrangement reset at the loop point needs a listen.
- **Voice lines**: text to speech with a voice and a delivery direction, trimmed, -16 LUFS, mono Opus.
- **meta.json** per version: `model`, `cost`, `prompt`, `note`, `time`, `settings` (bpm, key, voice…), and per take
  `seconds`, `lufs`, `truePeak`, `bytes`, `cost`, `seed`, `loop {start, length, bars, crossfade}`, `seam {ok, …}`.
- **Never overwrites**: each run claims the next free version (built in a temp folder, then renamed).
- **Re-cut for free**: raw downloads are kept with their provenance; `--from-file` runs them through the same processing
  into a new version (e.g. the best takes of several runs).
- **Checks the studio** lists the new takes (`GET /api/p/<pid>/audio`).

The agent skill is `skills/game-audio/SKILL.md`.

## Usage

```sh
game_audio() { python3 "/path/to/assetcrew/plugins/game-audio/scripts/game_audio.py" "$@"; }
cd /path/to/my-game
game_audio sfx arrow-shot --takes 4 --duration 1 --prompt "Bow release: bowstring snap and twang, fast arrow whoosh. Foley, close-up" --dry-run
game_audio music gloam-battle --model ace --takes 3 --bpm 132 --key "D minor" --gen-seconds 80 --skip 12 --max-seconds 40 \
    --prompt "Driving dark-folk battle music, full intensity from the first second: frame drums, cello ostinato, fiddle and flute"
game_audio music lanternwood-theme --takes 2 --bpm 80 --key "F major" --prompt "Gentle storybook forest theme at night: flute, fiddle, harp"
game_audio voice bramble-rally --takes 2 --voice Charon --style "deep, warm, brave" --text 'Hold the line, friends!'
game_audio check asset-studio/audio/music/gloam-battle/v02/A.ogg --preview /tmp/twice.ogg
game_audio music gloam-battle --bpm 132 --skip 12 --from-file /tmp/game-audio/gloam-battle-…/B.wav
```

`check` measures the seam and the loudness, and `--preview` writes the loop played twice. The last line cuts a raw take again,
at no cost. The first line defines a shell function (bash and zsh); define it again in every new shell. Outside the game folder,
add `--root /path/to/my-game` (not for `check`).

Common options: `--takes N`, `--model <preset or Runware id>`, `--lufs -16`, `--bitrate`, `--note`, `--raw-dir`,
`--root`, `--project`, `--server`, `--dry-run`, `--force`, `--cost-log <costs.jsonl>`.
Music: `--bpm`, `--key`, `--max-seconds 45`, `--min-seconds 16`, `--skip`, `--crossfade 1.5`, `--gen-seconds` (ACE-Step),
`--no-loop`, `--vocals`. Sound: `--duration`, `--stereo`. Voice: `--text`, `--voice`, `--style`.

## Models, prices, quality

Prices are what Runware returned with `includeCost` on 2026-12-10. Quality notes come from blind listening tests on the
Lanternwood demo (a multimodal model scored each take 1–10 as "would a studio ship this", with the old version as anchor).

| Kind | `--model` | Runware model | Price | What we heard |
|---|---|---|---|---|
| music | `lyria` (default) | Lyria 3 Clip (`google:lyria@3-clip`) | $0.04 per 30 s clip | Most reliable: theme takes 9 and 7–8/10; battle takes 7 and 4/10 (one drifted into rock). Loops of 18–26 s. |
| music | `ace` | ACE-Step v1.5 XL SFT (`runware:ace-step@v1.5-xl-sft`) | $0.009 per 60 s, $0.011 per 80 s | Cheapest; takes BPM, key and length. Uneven: of 8 battle takes one scored 8/10 twice (the demo's v02), others sounded synthetic or had a slow intro. Make 3–4 takes, use `--skip` past the intro. |
| music | `minimax` | MiniMax Music 2.6 (`minimax:music@2.6`) | $0.15 per track | Our one battle take scored 2/10 (toy-synth timbre, arrangement jump). Full songs; not the first choice for loops. |
| sound | `mirelo` (default) | Mirelo SFX 1.5 (`mirelo:1@1`) | $0.01 per second | Built for video-to-sound; from text about 1–2 good takes in 4 (best arrow takes 7–8/10 after trimming), the rest noise or the wrong sound. Always make 4 takes; foley-style prompts ("…, foley, close-up, silent background") worked better. |
| voice | `gemini-tts` (default) | Gemini 3.8 Flash TTS (`google:gemini@3.8-flash-tts`) | about $0.002 per line | Clear, natural; 7–8/10 for a deep heroic line with voice Charon and a style direction. |

Other Runware audio models work with `--model <id>` when they take the same request fields (see the Runware docs); the
API's error names the unsupported field.

## Cost log

Every paid take appends `{at, model, cost, out}` (`cost` is `null` when the provider gave no price), before its download, to `<game>/asset-studio/costs.jsonl`. The studio sums every `costs*.jsonl` under
the game folder for the weekly spend on its overview. `--cost-log` or `ASSETCREW_COST_LOG` picks another file; outside the game
folder the studio does not count it. Commit the log or add it to the game's `.gitignore`, as you prefer.

## Never in the repo

Keys come only from the environment / plugin settings. `meta.json` holds no absolute paths and no key. Raw downloads stay
in a temp folder (or `--raw-dir`).
