# AssetCrew — rules for agents working on this repo

AssetCrew is an **open-source** tool. Strangers clone it onto their own machines and point it at their own games. Nothing in this repo may assume one person, one machine, one account, or one game. Every rule below comes from a mistake that already happened here once; don't make it twice.

`AGENTS.md` is a symlink to this file (Codex, OpenCode, Gemini read that name).

## 1. Portable: no machine, no person
- No absolute paths into a home folder (`/Users/<name>/...`, or `~/` plus the author's own folder names), no host names, IPs, Tailscale names, account names, emails or API keys in code, docs, tests, fixtures, examples or generated metadata (`round.json`, `meta.json`, `overlay.seed.json`).
- A path the code needs is repo-relative (`STUDIO_ROOT`, `DATA_DIR`, `EXAMPLES_DIR` in `apps/server/src/util.ts`), relative to its `project.yaml`, or comes from an env var with a sane default (`PORT`, `ASSETCREW_DATA`, `ASSETCREW_REGISTRY`, `ASSETCREW_EXAMPLES`, `ASSETCREW_SKILL_DIRS`, `ASSETCREW_PLUGIN_DIRS`).
  - Past mistakes: the chat sandbox guide pointed at the author's own checkout of `docs/sync.md`; upscayl was looked up in the author's work folder; server tests read a private game repo from the author's home.
- Optional tools stay optional: agent CLIs and Paseo (chat), cwebp, pngquant, ffmpeg. A plugin tool that needs a missing binary reports it through `available()`, it does not fail to load. When one is missing, the UI shows an empty or unavailable state and the rest of the studio still works. Never make the server fail to start because a personal tool is absent.
- Skills are looked up in both `.claude/skills` and `.agents/skills` (project and home), because people use different agents.
- `apps/server/test/public.test.ts` greps every tracked file for these leaks. Keep it green. Never weaken its patterns to get a commit through; fix the file.

## 2. Generic: no game is special
- Entity kinds, animation slots and stages are **project data** (`project.yaml`), never ids hard-coded in server or web code.
- The only bundled project is the demo `examples/lanternwood` (original art, adapter `native`). A person's own games are imported in the UI or registered under `.data/projects/<id>/project.yaml`, which is gitignored. Never add a private game to `examples/`.
  - Past mistake: `examples/` held configs for two private games whose roots existed only on the author's machine, so every fresh clone showed two broken projects.
- Game-specific code lives only in plugins (`docs/plugins.md`): a game with its own formats gets a plugin that adds a storage adapter (`ctx.addAdapter`). Core keeps only `native`. A private game's plugin lives outside this repo (its own folder or git repo) and is registered on that machine through `.data/plugins.json` or `ASSETCREW_PLUGIN_DIRS`; its tests live with it. Core code, tests and docs never name a private game. The one exception is the showcase (`docs/showcase.md`, its pictures and clips, and the README section that links to it): it shows the owner's games with the owner's permission, under their public names, with no paths, repo names or ids.
- New features must work for a `native` project first. The demo must show them; add demo content when a feature needs it.

## 3. Tests pass on a fresh clone
- `pnpm test` at the root runs server and web tests. They must pass on a machine with an empty home folder: no other repos, no Paseo, no network.
- Fixtures come from `examples/lanternwood` or temp dirs made by the test.
- Done means: `git clone` into a temp dir → `pnpm install` → `pnpm test` → `pnpm start` shows the demo with its seeded review state.

## 4. Safety (this server opens files and runs agents)
- The server binds `127.0.0.1`. Vite also binds `127.0.0.1`: binding `0.0.0.0` once let LAN clients reach `/api` as "local" through the dev proxy.
- "Local" is decided by the TCP peer first: a loopback peer, a localhost `Host` and no forwarding header. `Host` alone never makes a request local. Remote access goes through the key cookie (`apps/server/src/auth.ts`).
- Redirect targets (`next=`) are resolved with `URL` and must be same-origin. Leading `//` after normalisation and tab / backslash tricks have each been open redirects once.
- File routes resolve inside the project root or the studio data dir only. Keep the traversal tests.
- User-supplied path patterns are bounded (wildcard counts, length caps) to avoid regex backtracking (ReDoS).
- Chat never offers bypass / full-access modes.

## 5. The studio never writes a game repo
- Review state (picks, approvals, redo, notes) lives in the overlay `.data/<project>/`. Change it over HTTP only, never by editing `overlay.json`.
- Agents on `native` projects write generated files at the layout paths, a new round / version each time, never overwriting.
- `skills/assetcrew/SKILL.md` is the agent-facing summary of `docs/sync.md`. Change both together.

## 6. Repo conventions
- English for code, comments, docs and commit messages. UI strings go through i18n (`apps/web/src/i18n/en.json` + `vi.json`); add both.
- pnpm. Each app has its own `package.json` and `pnpm-lock.yaml` (no workspace), so two agents never fight over one lockfile. The root `package.json` only holds scripts.
- Docs describe the final state. No round-by-round changelogs, review briefs, evidence screenshots or handoffs in the repo; put those in an issue / PR or keep them out of git (`.scratch/` is ignored). Images tracked under `docs/` are the screenshots in `docs/screenshots/` and the clips in `docs/media/` that the README, the guides (`docs/guide/`, always the demo game) and the showcase use; delete one when nothing links to it.
- Contract changes are additive where possible. Update `docs/contract.md` and `packages/schema/src/index.ts` in the same commit.
- Checks before a commit: `pnpm typecheck && pnpm test`, and `pnpm -C apps/web build` when web code changed.
