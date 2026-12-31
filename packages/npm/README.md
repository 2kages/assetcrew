# AssetCrew

One place to review, approve and regenerate every asset of your games, with an AI agent chat. It runs on your computer and reads your game folders in place.

> **Not on npm yet.** Until it is, install from the clone: see the [quick start](https://github.com/2kages/assetcrew#quick-start). Do not run the `npx` and `npm install` commands below before this note is gone.

```sh
npx assetcrew
```

Needs Node.js 22 or newer. The studio opens on <http://127.0.0.1:8790> with **Lanternwood**, a small demo game with a review in progress. Add your own with **Project switcher → Import game**.

| | |
|---|---|
| `npx assetcrew --port 8791` | another port (or set `PORT`) |
| `npx assetcrew --no-open` | do not open the browser |
| `npx assetcrew redo --project lanternwood` | what was sent back, with the notes |
| `npx assetcrew approved --json` | inside a game folder: what the game may import |
| `npx assetcrew --help` | every command |

`npm install -g assetcrew` puts the `assetcrew` command on your PATH, which is what AI agents call.

## Your data

Review state, chats, plugin settings and the demo game are kept in one folder, so they survive updates:

- macOS: `~/Library/Application Support/AssetCrew`
- Linux: `$XDG_DATA_HOME/assetcrew`, by default `~/.local/share/assetcrew`
- Windows: `%LOCALAPPDATA%\AssetCrew`

`ASSETCREW_DATA=/some/folder` chooses another one, for the studio and for the commands. The demo is copied there once and never overwritten: delete `examples` in that folder to get the current one.

## Plugins

Image tools, sprite sheets, sprite animation, concept art and game audio are included. Your own plugins, in JavaScript or TypeScript: **Settings → Plugins → Add folder**. Some tools use programs you install yourself (pngquant, ffmpeg, Python) and say so when one is missing.

Source, docs and issues: <https://github.com/2kages/assetcrew>. MIT license.
