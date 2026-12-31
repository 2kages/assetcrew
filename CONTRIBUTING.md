# Contributing to AssetCrew

Thanks for helping. Small fixes can go straight to a pull request. For a new feature, a new route or a change to the file layout, open an issue first so we can agree on the shape before you write it.

Security problems go through [SECURITY.md](SECURITY.md), not a public issue. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Development setup

You need Node.js 22+ and pnpm. macOS and Linux are supported. On Windows the automated tests pass, but nobody has used it daily yet; WSL is the safe choice.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm dev
```

Open <http://127.0.0.1:8790>. The API restarts and the UI reloads when you save a file. The Vite server behind it uses port 5320, so that port must be free.

To keep your own review state out of the way while you test, use another data folder and port:

```sh
ASSETCREW_DATA=$(mktemp -d) PORT=8931 pnpm start
```

| Folder | What is there |
|---|---|
| `apps/server` | API, `native` adapter, review state, plugin host, chat bridge |
| `apps/web` | React UI |
| `packages/schema` | types shared by server and web |
| `packages/cli` | the `assetcrew` command |
| `packages/plugin-sdk` | types and helpers for plugins |
| `plugins` | bundled plugins |
| `skills/assetcrew` | the agent skill |
| `examples/lanternwood` | the demo game |

`apps/server` and `apps/web` each have their own lockfile. Add a dependency with `pnpm -C apps/server add <name>` or `pnpm -C apps/web add <name>`.

The web build lists the license text of every package in the bundle in `THIRD_PARTY_LICENSES.txt`. It warns when a package has no text, and `pnpm build:npm` stops. `apps/web/licenses.ts` says where a text for a library copied into another package goes.

## Tests

```sh
pnpm typecheck
pnpm test
pnpm -C apps/web build    # when you changed web code
```

`pnpm test` also runs the tests of the bundled plugins. Tests must pass on a computer with an empty home folder, without network, Paseo or other repos. Take fixtures from `examples/lanternwood` or make them in a temp folder.

One test reads every file in the repo for home folder paths, private host names, emails and keys. If it fails, fix the file it names. Do not loosen the patterns.

## How a change gets in

1. Read [CLAUDE.md](CLAUDE.md). It is short, and its rules apply to people as well as agents.
2. Branch from `main` and keep one topic per pull request.
3. Add a test that fails without your change, when the change can be tested.
4. Update the docs in the same pull request. A route or type change touches `docs/contract.md` and `packages/schema/src/index.ts`. A change to the agent rules touches `docs/sync.md` and `skills/assetcrew/SKILL.md`.
5. Put UI text in both `apps/web/src/i18n/en.json` and `vi.json`. If you do not speak Vietnamese, add your best attempt and say so in the pull request.
6. Open the pull request, fill in the template, and add a screenshot for anything visible. CI must pass, and a maintainer reviews and merges it.

A new feature has to work for a project in the standard layout and show up in the demo. Code for one particular game belongs in a plugin.

By contributing you agree that your code is released under the MIT license, and demo assets under CC0 1.0.

## Write a plugin, a skill or an adapter

### Plugin

[docs/plugins.md](docs/plugins.md) starts with a working plugin in three files. [`plugins/image-tools`](plugins/image-tools/) is a small real one to copy from. You do not need a pull request to use a plugin: keep it in your own repo and add its folder in **Settings → Plugins**.

To propose one for this repo:

- It works on Lanternwood and does not depend on one game.
- It loads without its optional programs and keys. A tool that needs one says so through `available()`.
- Its tests pass without network and skip what is not installed.
- Its README lists requirements, settings and what each call costs. A paid call has a dry run.

### Skill

A skill is a folder with a `SKILL.md`, usually inside a plugin at `plugins/<plugin>/skills/<name>/`. List the folder under `skills` in `assetcrew-plugin.json`. The front matter needs `name` and `description`; the description decides when an agent loads the skill, so name the requests it answers.

A skill that makes assets writes them at the paths in [docs/sync.md](docs/sync.md), as a new round or version, with the model, prompt and real cost next to them. It never approves its own work. Run every command in the skill once, from a game repo rather than from this one.

### Adapter

Most games do not need one: a path mapping covers other folder layouts ([docs/import.md](docs/import.md)). Write an adapter when a game keeps its state in its own files, such as picks inside one large JSON. It is a plugin that calls `ctx.addAdapter`, described under "Storage adapters" in [docs/plugins.md](docs/plugins.md). An adapter only reads. Keep the adapter of a private game in your own repo.

## Demo content

Lanternwood is the only bundled game, and everything in it is CC0. When you add to it:

- Use original work, or AI output you may release under CC0. Leave out other games' characters, artists' names in prompts, and logos.
- Record `model`, `prompt`, `cost` and `time` in `round.json` or `meta.json`. Write the cost you paid; when a subscription covered it, write 0 and say so.
- Add a new round or version. Do not replace a file the review state refers to.
- Look at every image and listen to every sound before you commit it.
- Keep files small: WebP for concepts and frames, Opus for audio. Everyone who clones the repo downloads them.
- Change the starting review state in `overlay.seed.json`, then run `pnpm test`, since tests use it.

## AI-assisted contributions

They are welcome; much of this repo was written that way. A person has to have run the change and understood it. Say in the pull request which parts an AI wrote and what you tested yourself, and be ready to answer questions about the code in your own words. We close pull requests that nobody has run.
