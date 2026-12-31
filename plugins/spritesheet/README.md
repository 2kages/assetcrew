# Sprite sheets

## Requirements

- `sharp`, which the studio's `pnpm install` puts in `apps/server`. For the skill without the studio repo: `npm install --prefix <any folder> sharp` and `ASSETCREW_SERVER_DIR=<that folder>`.
- The script needs Node 22.18+ (it loads `lib/pack.ts` with Node's built-in type stripping; on 22.6–22.17 run `node --experimental-strip-types`).
- No Python, ffmpeg or API key.

## What it does

Pack animation frames into one texture atlas and write the data file a game engine reads. Free (no paid calls).

- **Tool** "Export sprite sheet" (`index.server.ts`): runs on the frames of one slot version (or one image) from the studio. Outputs a preview, the atlas and the data file, all downloadable.
- **Script** `scripts/export-approved.mjs`: exports every *approved* animation of a project into a game folder for one engine, and keeps a record so reruns only redo changed picks.
- **Library** `lib/pack.ts`: MaxRects packing with trim (source offsets kept), padding, scale, power-of-two sizes, PNG / WebP; writers for each format.
- Agent skill: `skills/sprite-sheet/SKILL.md`.

## Formats
| `engine` | files | holds |
|---|---|---|
| `phaser` / `pixi` | `<name>.png` + `<name>.json` | TexturePacker JSON (hash): `frames` (`<slot>/0001`, frame rect, `trimmed`, `spriteSourceSize`, `sourceSize`, `pivot` + `anchor` = the feet point), `animations` (frame lists), `meta.anims` (fps, loop, anchor, frame count) |
| `godot` | `<name>.png` + `<name>.tres` | Godot 4 `SpriteFrames`: one `AtlasTexture` per frame (region; trimmed frames get a margin so they draw at source size), animations with `speed` = fps and `loop`; `metadata/offsets` per animation |
| `unity` | `<name>.png` + `<name>.unity.json` | sprite rects in Unity's bottom-left coordinates, a pivot per sprite that keeps the anchor through trimming, animations with fps and loop |
| `grid` | `<name>.png` + `<name>.grid.json` | uniform cells (largest frame), each animation starts on a new row: cell size, columns, padding, per animation start cell, count, fps, loop, anchor |

## Export approved animations
```sh
node scripts/export-approved.mjs --project lanternwood --engine phaser --out ../my-game/public/anim
node scripts/export-approved.mjs --project lanternwood --engine godot --out ../my-godot/art/anim --res-path res://art/anim/
assetcrew approved --json --type anim | node scripts/export-approved.mjs --manifest - --engine unity --out ../MyUnity/Assets/Art/Anim
node scripts/export-approved.mjs --url http://127.0.0.1:8790/api/p/lanternwood/approved --engine grid --out out --dry-run
```
Options: `--group entity|slot`, `--max-size 4096`, `--padding 2`, `--no-trim`, `--scale 0.5`, `--pot`, `--image png|webp --quality 90`, `--loop a,b` / `--once a,b`, `--force`. `--help` lists them all. An animation that does not fit the atlas on its own is left out and named at the end (exit code 1); the rest is exported.

Loop per slot: `meta.json` `loop` (written by the sprite-animation plugin), else the project's `animSlots[].loop` in `project.yaml`, else looping. Items whose approved files are missing stop the export.

## Import in the engine
### Phaser 3
```js
preload() {
  this.load.atlas("bramble", "anim/bramble.png", "anim/bramble.json");
  this.load.json("bramble-data", "anim/bramble.json");
}
create() {
  const anims = this.cache.json.get("bramble-data").meta.anims;
  for (const [slot, a] of Object.entries(anims))
    this.anims.create({ key: `bramble-${slot}`, frameRate: a.fps, repeat: a.loop ? -1 : 0,
      frames: this.anims.generateFrameNames("bramble", { prefix: `${slot}/`, start: 1, end: a.frames, zeroPad: 4 }) });
  this.add.sprite(400, 500, "bramble").play("bramble-idle"); // the frame pivot puts the feet on (400, 500)
}
```
### PixiJS (v8)
```js
const sheet = await Assets.load("anim/bramble.json");
const a = sheet.data.meta.anims.idle;
const s = new AnimatedSprite(sheet.animations.idle);
s.animationSpeed = a.fps / 60; s.loop = a.loop; s.anchor.set(a.anchor[0], a.anchor[1]); s.play();
```
### Godot 4
Copy the `.png` and `.tres` into the folder named by `--res-path`, then:
```gdscript
@onready var sprite: AnimatedSprite2D = $AnimatedSprite2D
func play(anim: String) -> void:
    sprite.offset = sprite.sprite_frames.get_meta("offsets")[anim]   # feet on the node's origin
    sprite.play(anim)
```
### Unity
Put the `.png` and `.unity.json` in `Assets/…`, add this editor script, select the `.unity.json` and run **Assets → Import AssetCrew sprite sheet**: it slices the texture (custom pivots) and writes one `.anim` clip per animation next to it.
```csharp
// Assets/Editor/AssetCrewSheetImporter.cs
using System.IO; using System.Linq; using UnityEditor; using UnityEngine;
public static class AssetCrewSheetImporter {
  [System.Serializable] class R { public float x, y, width, height; }
  [System.Serializable] class P { public float x, y; }
  [System.Serializable] class S { public string name; public R rect; public P pivot; }
  [System.Serializable] class A { public string name; public float fps; public bool loop; public string[] frames; }
  [System.Serializable] class Sheet { public string texture; public int width, height, pixelsPerUnit; public S[] sprites; public A[] animations; }

  [MenuItem("Assets/Import AssetCrew sprite sheet")]
  static void Import() {
    var jsonPath = AssetDatabase.GetAssetPath(Selection.activeObject);
    var dir = Path.GetDirectoryName(jsonPath);
    var sheet = JsonUtility.FromJson<Sheet>(File.ReadAllText(jsonPath));
    var texPath = Path.Combine(dir, sheet.texture);
    var ti = (TextureImporter)AssetImporter.GetAtPath(texPath);
    ti.textureType = TextureImporterType.Sprite; ti.spriteImportMode = SpriteImportMode.Multiple; ti.mipmapEnabled = false;
    ti.spritePixelsPerUnit = sheet.pixelsPerUnit; ti.maxTextureSize = Mathf.NextPowerOfTwo(Mathf.Max(sheet.width, sheet.height));
#pragma warning disable 618
    ti.spritesheet = sheet.sprites.Select(s => new SpriteMetaData { name = s.name, alignment = (int)SpriteAlignment.Custom,
      rect = new Rect(s.rect.x, s.rect.y, s.rect.width, s.rect.height), pivot = new Vector2(s.pivot.x, s.pivot.y) }).ToArray();
#pragma warning restore 618
    ti.SaveAndReimport();
    var sprites = AssetDatabase.LoadAllAssetsAtPath(texPath).OfType<Sprite>().ToDictionary(s => s.name);
    foreach (var a in sheet.animations) {
      var clip = new AnimationClip { frameRate = a.fps };
      AnimationUtility.SetObjectReferenceCurve(clip, EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite"),
        a.frames.Select((f, i) => new ObjectReferenceKeyframe { time = i / a.fps, value = sprites[f] }).ToArray());
      var st = AnimationUtility.GetAnimationClipSettings(clip); st.loopTime = a.loop; AnimationUtility.SetAnimationClipSettings(clip, st);
      AssetDatabase.CreateAsset(clip, Path.Combine(dir, $"{Path.GetFileNameWithoutExtension(sheet.texture)}_{a.name}.anim"));
    }
    AssetDatabase.SaveAssets();
  }
}
```

## Tests
```sh
apps/server/node_modules/.bin/vitest run --root plugins/spritesheet
```
They pack the demo's `bramble/anim/attack/v02` frames and check that every rect sits inside the atlas, no two overlap, trim offsets rebuild each source frame pixel for pixel, and the Phaser / Godot / Unity / grid writers agree on the rects.
