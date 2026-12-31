# Showcase: four games in one studio

Four games in development, each with its own style and folder layout, reviewed in the same AssetCrew. The pictures and clips on this page are the studio itself, opened on the real projects.

[Watch the 30-second video](media/games.mp4), or play the games at [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=showcase).

<a href="media/games.mp4"><img src="media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines and One Sword Sect opened one after the other in AssetCrew, each with two versions compared or a 3D clip playing"></a>

| Game | Kind of game | In the studio | How it was added |
|---|---|---|---|
| [Titan Blood](#titan-blood) | tower defense | 83 characters, towers and effects, 251 sounds, 13 maps, 522 UI parts | a plugin that reads the game's own files |
| [Overcleave](#overcleave) | roguelike deckbuilder, pixel art | 57 characters and effects, 80 sounds, 283 UI parts and screen mockups | the standard `asset-studio/` layout |
| [Land of Twenty Shrines](#land-of-twenty-shrines) | slot-machine roguelite with castle defense | 33 units and enemies, 33 UI parts | a mapping from the folders the game already had |
| [One Sword Sect](#one-sword-sect) | wuxia action RPG, 3D | 33 characters with 3D models and clips, 61 sounds, 50 maps | a plugin that builds one 3D file per character |

The counts are from December 2026. The three ways to add a game are in [Bring your own game](guide/your-game.md).

These games are not part of this repo, and their art is not covered by its license. The demo you can click through is [Lanternwood](../examples/lanternwood).

## Titan Blood

**Out now, free:** [App Store](https://apps.apple.com/app/titan-blood-td/id6829691445) · [Google Play](https://play.google.com/store/apps/details?id=com.titanbloodtd.game)

The first idle of the boss Ashkar on the left, the redrawn one on the right. One clock plays both, and **Overlay** puts them on top of each other to show how much the size changed.

<img src="media/showcase-titan-blood.webp" width="100%" alt="Two versions of a boss's idle animation played side by side, then laid over each other">

Every boss on one page. The dots under each card are its concept and its animations: green is approved, amber waits for a person.

<img src="screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Nine bosses of Titan Blood as cards with their review state">

Three options of one concept round for the hero Doran. The chosen one is framed.

<img src="screenshots/showcase-titan-blood-hero.webp" width="100%" alt="Three concept options for Doran with different spear tips, option A chosen">

Tower tiers next to each other, where a step that looks too small is easy to see.

<img src="screenshots/showcase-titan-blood-towers.webp" width="100%" alt="Archer towers and mortars from level one to three as cards">

A map with its numbered build spots. The spots and the picture layers come from this game's plugin. A game in the standard layout shows the map picture.

<img src="screenshots/showcase-titan-blood-map.webp" width="100%" alt="A top-down battle map with ten numbered build spots, beside the list of the game's maps">

## Overcleave

**Playable now:** [play in your browser](https://overcleave.vizshots.dev/?utm_source=assetcrew&utm_medium=showcase), no account needed · [wishlist](https://2kages.com/?utm_source=assetcrew&utm_medium=showcase#list)

The Rat King changed completely between two versions of his attack.

<img src="media/showcase-overcleave.webp" width="100%" alt="A robed rat and a muscular rat with a cleaver attack side by side, then laid over each other">

Enemies grouped by where they appear in a run. Categories, features and tags are explained in [Organise assets](organize.md).

<img src="screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Pixel art enemies of Overcleave grouped under boss fight and waves">

The redrawn Rat King in his concept round, waiting for a decision.

<img src="screenshots/showcase-overcleave-rat-king.webp" width="100%" alt="The latest concept round of the Rat King with Approve and Send back buttons">

## Land of Twenty Shrines

**In development:** [play the test build](https://firstgame.lab.kiennt.com/?utm_source=assetcrew&utm_medium=showcase) · [wishlist](https://2kages.com/?utm_source=assetcrew&utm_medium=showcase#list)

Two takes of the same axe swing. The difference is in the timing, so it only shows when both play together.

<img src="media/showcase-twenty-shrines.webp" width="100%" alt="An orc with two axes, two versions of its attack side by side, then laid over each other">

<img src="screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Units of Land of Twenty Shrines as cards: an elf archer, an orc, a clockwork fighter, a crystal giant and others">

## One Sword Sect

**In development:** [wishlist](https://2kages.com/?utm_source=assetcrew&utm_medium=showcase#list)

A 3D character is reviewed in the same place as a sprite. In this game each clip in the model file is an animation slot, with its own **Approve** and note, and the model turns when you drag it.

<img src="media/showcase-one-sword-sect.webp" width="100%" alt="The attack clip of Zhao Yun playing on his 3D model in an animation slot">

The approved concept stays on the same page as the model that was built from it.

<img src="screenshots/showcase-one-sword-sect.webp" width="100%" alt="Zhao Yun's approved concept, with model and animation still waiting for review">

## Show your game

If you review your own game with AssetCrew, use the [issue form](https://github.com/2kages/assetcrew/issues/new/choose) to show it.
