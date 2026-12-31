---
name: concept-match
description: >-
  Compare a finished animation (or a redrawn image) with the concept it was made from, and list the design details that were kept, changed or lost, shown beside Approve in AssetCrew. Use for "does this match the concept", "compare with the concept", "what changed from the concept", "design drift", "so với concept", "có giống concept không", "mất chi tiết gì".
---

# Concept match: did the result keep the design?

You point at differences, the person decides whether they matter. Never approve, send back or give a match score: a painted concept and a frame in motion never line up pixel for pixel, so one number would say nothing.

Script: `scripts/concept_match.py` in this skill's folder: call it by its full path, and keep the pictures in a temp folder, not in the game or the skill (python3 with numpy and pillow; ffmpeg only for video versions).

## 1. Get the two files
An `@` mention gives absolute paths: the concept option (`…/concept/r1/B.webp`) and the version folder (`…/anim/walk/v02`). Only the animation given: use the chosen concept (`pick: concept r1/B` in the entity's mention, or `GET /api/p/<pid>/entities/<id>`).

## 2. Make the board and look at it
```sh
python3 scripts/concept_match.py board <concept image> <version folder> --out <temp folder>/board.jpg [--mirror]
```
Look at the concept and one frame first: when they face opposite ways, add `--mirror` (it flips the concept, not the frames). Then open:
- `board.jpg`: the concept, then four frames, each cut to the subject and drawn at the same height. A raised tail or arm changes that height, so judge proportions inside one figure, not between two.
- `board-details.jpg`: the top, middle and bottom of the concept and of the first shown frame, large. `--frames 12` puts frame 12 there.
- `board-frames.jpg`: every frame, small (at most 48, spread out), for what comes and goes.

Open the original concept or a single frame when a detail is unclear or a tip may be cut off.

## 3. Compare part by part
Write down the concept's design features first (8 to 12: head, face, headgear, clothes, armour, weapon and which hand, held or hanging items, tail / wings, glows, main colours, proportions), then look for each one in the frames.
- A part that turns away or is covered by the pose is not lost. Say "not visible", do not report it.
- Left and right swap on a mirrored figure. Check which hand holds what after mirroring.
- Report a change only when you can say what it was and what it is now.
- Something that comes and goes between frames is worth reporting, with the frames.
- The concept's backdrop does not count: loose sparks, ground shadow, fog. A glow that belongs to the character (eyes, a lantern, thorns) does.

## 4. Put the findings where the person decides
`native` projects, a version folder (`v01`, `v02`…). `findings.json`, at most six, the most visible first:
```json
[{ "id": "cape-colour", "text": { "en": "The cape is green; in the concept it is orange autumn leaves.", "vi": "Áo choàng màu xanh; trong concept là lá thu màu cam." }, "frames": [1, 8] }]
```
```sh
python3 scripts/concept_match.py write <version folder> --findings <temp folder>/findings.json
```
It writes only `checks` in that version's `meta.json`, in place of your earlier findings; frames and other data stay as they are. The studio shows each one beside Approve with **Show frame** and **Send back for this**. `frames`: where it shows best; when it is in every frame, name one or two. `"level"`: `look` (the default) for a design feature that is lost or reads differently, `info` for a difference that pose or lighting may explain. Nothing to report: write `[]`.
Any other target (a studio edit, a game with its own adapter, a single image): report in the chat only.

## 5. Report
Two or three lines: what was kept, what changed or was lost, what you could not judge.
