---
name: game-audio
description: >-
  Generate game audio for a game in AssetCrew and put it where the studio shows it for review. Sound effect takes ("make 4 takes of an arrow sound"), seamless music loops ("make a short battle music loop"), voice lines; each run is a new version audio/<sound|music|voice>/<id>/v<NN>/<take>.ogg (Opus) with model, cost, prompt, loudness and loop data in meta.json; music is cut into a crossfaded seamless loop and loudness-normalized. Triggers: "sound effect", "sfx", "takes of a sound", "music loop", "battle music", "theme music", "voice line", "TTS", "seamless loop", "âm thanh", "nhạc nền", "lồng tiếng".
---

# Game audio

Script: `scripts/game_audio.py` in this skill's folder. Needs Python 3.9+ and `ffmpeg` + `ffprobe` with libopus; `RUNWARE_API_KEY` in the environment, or saved
in the studio (Settings > Plugins; the script reads `<studio data>/plugin-settings.json` when the env var is unset).
Never print the key or write it to a file.

```sh
game_audio() { python3 "<skill folder>/scripts/game_audio.py" "$@"; }
cd "<game repo>"
```
- The first line defines a shell function (bash and zsh). Define it again in every new shell.
- Outside the game repo, pass `--root <game repo>` (not for `check`).
- `<skill folder>` is the folder of this SKILL.md. The skill also works without the AssetCrew repo: files land at the
  layout paths in the game repo, and the check at the end is skipped when no studio runs. A key saved in the studio is
  found when `assetcrew` is on PATH or `ASSETCREW_DATA` is set; otherwise put the key in the environment.

## 1. Prompt, dry run
- Short prompt: what it is, instruments / materials, tempo and key (music), mood, what to avoid. No artist, composer or
  game names (the gate stops "in the style of …").
- Follow the game's setting and its design notes (instruments, era, mood). Name what to avoid ("no drum kit, no electric
  guitar, no synths" for an acoustic setting): models drift to generic epic or rock.
- `--dry-run` prints the full prompt, the target version folder and the estimated cost.

## 2. Generate
```sh
game_audio sfx arrow-shot --takes 4 --duration 1 \
   --prompt "Bow release: a sharp bowstring snap and twang, then a fast arrow whoosh. Foley, close-up, silent background"
game_audio music gloam-battle --model ace --takes 3 --bpm 132 --key "D minor" --gen-seconds 80 --skip 12 --max-seconds 40 \
   --prompt "Driving dark-folk battle music, full intensity from the first second: pounding frame drums, staccato cello ostinato, fierce fiddle and wooden flute"
game_audio music lanternwood-theme --takes 2 --bpm 80 --key "F major" \
   --prompt "Gentle storybook theme for an enchanted forest at night: solo wooden flute and warm fiddle over harp and nylon guitar"
game_audio voice bramble-rally --takes 2 --voice Charon --style "deep, warm and brave, rallying friends over battle" \
   --text 'Hold the line, friends! The lanterns still burn!'
```
- Music (default model `lyria`, a 30 s clip): the script searches a loop point (whole bars when `--bpm` is given),
  crossfades the tail into the head (equal power, `--crossfade 1.5`), sets -16 LUFS with one constant gain, encodes Opus
  96 kb/s and checks the seam on the encoded file. `--skip` avoids a slow intro; `--max-seconds` caps the loop (default 45).
  `--no-loop` makes a one-shot cue instead.
- Sound effects: trimmed to the sound (relative to its own peak and noise floor), peak-normalized, mono Opus 64 kb/s.
  Takes with nothing clear left are dropped.
- Voice: trimmed, -16 LUFS, mono Opus 48 kb/s. Voices: Gemini TTS names (Charon, Fenrir, Orus deep; Kore, Aoede, Puck…).
- Raw downloads (WAV + a `.json` with model, cost, prompt, seed) are kept in the printed folder: re-cut them for free with
  `--from-file <raw.wav>` (repeatable; their provenance goes into meta.json), e.g. a better loop or the best takes of
  several runs as one version.
- Every paid call is logged in `<game>/asset-studio/costs.jsonl`, which the studio sums for its weekly spend (another file: `--cost-log <costs.jsonl>` or `ASSETCREW_COST_LOG`). A price the provider does not give is `null`.
- When one take errors, the finished ones are kept. A take that was paid but could not be downloaded is logged and its URL
  printed: download it later and pass it with `--from-file` instead of paying for a new one.

Models and prices (Runware, measured 2026-12-10): music `lyria` Lyria 3 Clip $0.04 per 30 s clip (most reliable),
`ace` ACE-Step v1.5 XL SFT $0.009 per 60 s ($0.011 per 80 s; cheap, uneven: make 3–4 takes), `minimax` MiniMax Music
2.6 $0.15 per track; sound effects `mirelo` Mirelo SFX 1.5 $0.01 per second (about 1 good take in 4: always make 4);
voice `gemini-tts` Gemini 3.8 Flash TTS about $0.002 per line.

## 3. Listen, check, report (do not skip)
- Loudness and a doubtful seam or peak are written into the take's `checks`, which the studio shows beside it. For an existing file: `game_audio.py check <take> [--one-shot] --write`.
- The script prints per take: seconds, KB, LUFS, true peak, loop start + length and the seam check; then checks the
  studio lists the takes (`check ok`; `check FAILED` means the path does not match the layout). The seam check only
  catches clicks and level jumps, not a phrase or arrangement reset at the loop point: only listening catches those.
- Listen to every take. For a loop, listen to it played twice: `game_audio check <take.ogg> --preview /tmp/twice.ogg`.
  If you cannot listen, ask a model that can (for example a multimodal CLI) to score each take blind (no hint which is
  new; include the previous version as an anchor) and to say whether the seam is audible.
- Keep only good takes: make a new version from the best raws with `--from-file`; never delete or overwrite a version the
  person may have heard.
- Describe the item for the reviewer once (and when its purpose changes) in `audio/<kind>/<id>/meta.json`, next to the
  version folders: `names` `{en, vi?}`, `description` (when it plays in the game and what it should sound like, in the
  person's language), and `image` (repo-relative concept / screenshot of that moment) or `entity` (id whose concept is
  shown). Keep the item's other keys (`category`, `feature`, `tags`) when you add these. The script says so after a run when the
  studio shows no description.
- Tell the person what to review (id, version, takes), the scores and the cost. Agents never approve; review state is the
  person's (docs/sync.md).
