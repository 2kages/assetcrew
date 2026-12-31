# Settings and help

This guide covers finding out what is wrong, reviewing from a phone, backups, plugins, settings, and running a second studio.

> [!TIP]
> **Fastest: let your agent do it.** The agent finds out why something does not work and proposes a fix; you decide what it may change, and you enter keys and approve assets yourself.

```text
Something in AssetCrew does not work. Find the cause. Change nothing until I say yes.

What I see: <the message, the page, what I pressed>

Work in the AssetCrew folder (the one with scripts/start.mjs). The studio is at http://127.0.0.1:8790 unless I say otherwise; for another port or data folder, set PORT and ASSETCREW_DATA for every assetcrew command. Read "Troubleshooting" in docs/guide/settings-and-help.md first.

Check, read-only:
1. Versions: `node -v` (22 or newer), `pnpm -v` (8 or newer), `git rev-parse --short HEAD`.
2. Does http://127.0.0.1:8790/api/projects answer? If not, which program uses the port, if any? With the studio stopped you cannot do the log, chat and saved-key checks below: say so, and go on with the rest.
3. Plugins: `node packages/cli/bin/assetcrew plugin ls`. It also says "running" when the studio is stopped, so it does not prove that the studio runs. For each plugin with an error, and any plugin my problem is about, read /api/plugin-host/<plugin id>/logs from the running studio.
4. Missing programs: `node packages/cli/bin/assetcrew tool ls` names the reason when a tool cannot run. Also check python3 with numpy and pillow, ffmpeg and ffprobe.
5. Chat: /api/chat/status and /api/chat/agents from the running studio.
6. Keys: tell me only whether each one is set. /api/plugin-host/<plugin id>/settings has a `source` for each setting; print only `id` and `source` (saved, env or unset), never `masked` or `value`. For this shell, use a test such as `[ -n "$RUNWARE_API_KEY" ] && echo set`.

Never do this: print a key or part of one, open plugin-settings.json or the remote access key file, list all environment variables, edit or delete anything in .data, run git clean, or approve an asset.

Report the cause with the evidence, the fix, and what the fix changes. Wait for my yes before you install, stop, restart, switch or edit anything. After the fix, repeat the check that failed. If you cannot find the cause, write a bug report for me without keys and private paths. Do not send it.
```

- Paste it into your agent's terminal, started in the AssetCrew folder. Do not use the studio chat for this: it stops when the studio stops.
- The agent looks, reports and waits. Answer yes or no to the fix.
- If you started the studio with your own `PORT` or `ASSETCREW_DATA`, write them under "What I see".

## Ask your agent

Paste these into the agent's terminal in the AssetCrew folder too.

| Job | What to say |
|---|---|
| Update AssetCrew | Update AssetCrew in this folder. Ask me to stop the studio first. If `git status` shows changes to tracked files, tell me and stop; do not stash, reset or clean. Then run `git pull --ff-only` and `pnpm install`. If one fails, stop and show me the message. Do not touch `.data`. Report the old and new commit, and tell me to run `pnpm start`. |
| Review from my phone, safely | Read "Review from a phone or another device" in docs/guide/settings-and-help.md and set it up with `<tailscale serve or a Cloudflare tunnel>`. Ask before you install, start or expose anything. Create a key only if there is no key file; never replace or print a key. Never set `HOST` and never use a raw TCP forward such as `ssh -R` or `socat`. Run both lock tests on the new address. If one shows the studio or my projects, stop the proxy at once. Report the address, the test results and the path of the key file. |
| Add a plugin | I want to add the plugin in `/path/to/plugin`. Do not run, install or add it. Read its code and tell me which files it reads and writes, which programs it starts, what it sends over the network, and which keys it wants. Then give me the full path to enter under Plugin folders. |
| Back up the review data | Back up the studio's data folder (`.data` here, or `ASSETCREW_DATA`) to a new dated folder in `/path/to/backups`. Ask me to stop the studio first and check that it no longer answers. Do not overwrite a backup, do not put it in a git repo, and do not print file contents: it holds my API keys. Make the copy readable only by me, compare it with `diff -rq` and report the result. |
| Install a missing program | The Tools page says a program is missing: `<the text>`. Tell me the install command for this computer and wait for my yes. Then check it with `node packages/cli/bin/assetcrew tool ls`. |
| Find a missing asset | My new asset `<path>` does not show in the studio. Run `node packages/cli/bin/assetcrew project which --root /path/to/my-game`: it prints the layout the studio reads. Compare the path with that and with docs/import.md. Tell me the right path. Move nothing without my yes. |

After an update, start the studio and reload the page. After the phone setup, open the address on the phone without the key and check that it is refused. Then open it with the key, as in [step 4](#set-it-up-by-hand). After the plugin report, decide whether you trust it and [add it yourself](#plugins).

The safety rule for remote access: use only an HTTP proxy that adds a forwarding header, never a raw TCP forward, and never set `HOST` to a public address. [Why, and how to test it](#the-safety-rule).

## Contents

- With your agent: [find a problem](#settings-and-help), [other jobs](#ask-your-agent)
- [Troubleshooting](#troubleshooting)
- [Review from a phone or another device](#review-from-a-phone-or-another-device)
- [Your data](#your-data)
- [Plugins](#plugins)
- Reference: [settings pages](#settings-pages), [environment variables](#environment-variables), [weekly spending](#show-what-you-spend-per-week), [a second studio](#run-a-second-studio)
- [Report a bug](#report-a-bug)

## Troubleshooting

The [prompt at the top](#settings-and-help) has your agent go through these. Use the tables to look something up yourself.

### Start and connection

| What you see | Cause | What to do |
|---|---|---|
| "Port 8790 is already in use…" in the terminal | Another studio or program has the port | Use the one that runs, stop it, or start with `PORT=8791 pnpm start` |
| "cannot run pnpm: …" | The start script did not find pnpm | Install pnpm 8 or newer and check it with `pnpm -v`. npm alone is not enough, because the scripts call pnpm. |
| `pnpm -v` prints 8.15.9 although yours is newer | pnpm 10 and newer switch to the version set in `package.json` | Nothing, this is intended |
| **Server unreachable** | The studio was stopped or crashed | Look at its terminal and run `pnpm start` again |
| **No such project** | An old link, or a project that was removed | Open one of the listed projects, or import the game again |
| "… can't open right now", with "through a plugin" | The project needs a plugin that is off, broken or missing | Press **🧩 Open Settings → Plugins** and turn it on or add its folder |
| "… can't open right now", with "project.yaml cannot be used" | The file is not valid YAML, or `id` or `root` is missing. The page names the file, and the line of a YAML error. | Correct the file and restart the studio. Reviews are kept, and your other projects keep working. |
| "… can't open right now", with "game folder is not where project.yaml says" | The game folder was moved, renamed, or is on a drive that is not connected | Moved or renamed: stop the studio, correct `root` in `.data/projects/<id>/project.yaml`, start again. Only away: put it back and reload the page. Reviews are kept. Do not import the game again: that makes a new project without them. |

### Assets

The `assetcrew` command is there after `pnpm run link-cli`. Without that, write `node packages/cli/bin/assetcrew` in the AssetCrew folder.

| What you see | Cause | What to do |
|---|---|---|
| A list is empty | A filter, a search word or **Archived** is on | Clear them |
| "No assets here yet" | No file is at a path the studio knows | Compare your folders with the [standard layout](../import.md#standard-layout), or [write a mapping](your-game.md#write-a-mapping-yourself) |
| All assets of a game are gone | The game folder is there, but its asset folder (`asset-studio/`) was moved, renamed or emptied | Put it back, or correct the [layout](../import.md#standard-layout). Reviews are kept. |
| A new asset does not show up | Wrong folder or file type (`.gif` and `.mov` do not count), or the agent left the file in its scratch folder | Look at the path. In the standard layout, run `assetcrew import scan /path/to/my-game`; it lists folders it does not know (but not `.mov` files). Then reload the page. |
| An entity has the kind "Asset" | Its `entity.json` has no `kind`, or is not valid JSON | Correct the file |
| A new version is there, but the old one is still used | You approved the old one. A new version does not replace an approval. | Open the item, look at the new version and approve it |
| "Approved before, but its files were overwritten since." | A file of the approved version changed | Look again and approve, or put the old file back. Ask your agent to write a new version instead of changing one. |
| "Approved before, but files were added, removed or swapped since." | The same, with other files | The same. If the original files come back, so does the approval. |
| "Approved before, but its playback settings changed since." | For example `fps` in `meta.json` changed | The same |

### Agents, tools and generators

| What you see | Cause | What to do |
|---|---|---|
| **Chat needs an agent** | No agent CLI was found, or all are off | Press **Choose chat agents**. After installing a CLI, press **Check again**, then restart the studio if needed. The rest works without one. |
| **Needs an adapter** | Claude and Codex need a small extra program | Press **Install …**, then **Check** |
| **Needs sign-in** | The CLI is not signed in | Run the command on the card in a terminal, or sign in the CLI's own way if the card shows none, then **Check** |
| "It does not seem to speak the Agent Client Protocol…" | The CLI is too old, or the command is wrong | Update the CLI, or correct **Command and details** |
| "npm was not found; it comes with Node.js" | The adapter cannot be installed | Set `ASSETCREW_NPM_BIN` to your npm |
| "Can't run on this computer: …" on the **Tools** page | A program is missing. The text says which one and how to install it, for example pngquant. | Install it and reload the page |
| "… needs numpy and pillow" | Python packages are missing | `python3 -m pip install numpy pillow`, with the same `python3` that runs the script |
| "ffmpeg is needed…", "ffmpeg is not on PATH" or "ffmpeg and ffprobe are needed…" | ffmpeg is missing | macOS: `brew install ffmpeg`. Debian or Ubuntu: `apt install ffmpeg`. |
| "set RUNWARE_API_KEY in the environment…" or "RUNWARE_API_KEY is not set…" | No key for this plugin | Save it on that plugin's card, or export it in the shell |

### Another device

| What you see | Cause | What to do |
|---|---|---|
| `{"error":"remote access disabled (no key file)"}` | There is no key file, or it is empty | Create it, step 1 under [Set it up by hand](#set-it-up-by-hand) |
| `{"error":"unauthorized"}` | Wrong key, or the 30 days are over | Open the address with `/?key=` and the key from the file |
| "Plugins can only be changed on the computer that runs the studio…" | You are on another device, or came through a proxy | Open `http://127.0.0.1:8790` on that computer |

## Review from a phone or another device

The studio answers only on its own computer. To reach it from a phone you need a key, and a proxy on that computer. [Your agent can set both up](#ask-your-agent).

### The safety rule

Use only an HTTP proxy that adds a forwarding header, such as `tailscale serve` in HTTP(S) mode or a Cloudflare tunnel. The studio needs that header to see that a request comes from outside.

Never use a raw TCP forward such as `ssh -R` or `socat`, and never set `HOST` to a public address. With a raw forward, a visitor can look like a local user and the key is not asked for. The same is true of nginx without `proxy_set_header X-Forwarded-For`.

### Set it up by hand

1. Create the key on the computer that runs the studio. This replaces a key that is already there:

   ```sh
   mkdir -p ~/.config/assetcrew
   openssl rand -hex 24 > ~/.config/assetcrew/key
   chmod 600 ~/.config/assetcrew/key
   ```

   The studio reads the file at every request, so you do not have to restart it.
2. Start your proxy and point it to `http://127.0.0.1:8790`. It gives you an address for the phone.
3. Test the lock from another device, before you share the address. If your agent did the setup, repeat the first test on the phone. Both tests must fail to show anything of yours. If one shows the studio or your projects, stop the proxy.
   - Open the address without the key. You must see `{"error":"unauthorized"}`.
   - Run `curl -H 'Host: localhost' https://your-address/api/projects`. Any error is fine. A list of projects means the proxy does not add the header, and the first test does not find that.
4. Open the address again with `/?key=` and your key at the end. Read the key from the file yourself. The key leaves the address bar and the studio opens. The phone is remembered for 30 days.

### On the phone

<img src="../screenshots/guide-phone.webp" width="320" alt="The studio at phone width">

On a phone, the pages are in the bar at the bottom: **Overview**, **Entities**, **Audio**, **Chat** and **More**, which opens the full menu.

A device with the key can review, run tools, and start agents that work on your computer. Treat the key like a password. The device cannot change plugins or chat agents. To lock every device out, write a new key into the file. To switch remote access off, delete the file and stop the proxy.

## Your data

Your assets are in your game folders. Everything the studio itself writes is in one folder, `.data` in the AssetCrew folder, or where `ASSETCREW_DATA` points.

| In `.data` | What it is | Can you delete it? |
|---|---|---|
| `<project>/overlay.json` | Picks, approvals, notes, things added in the studio | No |
| `<project>/events.jsonl` | History | No, if you want to keep it |
| `<project>/edits/` | Images you edited and tool results you saved as a new version | No |
| `<project>/plugins/` | Tool results you did not save as a version | Yes, after you downloaded what you need |
| `<project>/chat-uploads/` | Files you attached in the chat | Yes, but old messages lose them |
| `sandbox/<project>/design/` | Design system and UI parts that agents made in the studio | No |
| `projects/`, `sandbox/<project>/layout.yaml` | Your imported games and their mappings | No |
| `plugins.json`, `plugin-settings.json`, `chat-agents.json` | Plugin folders, saved keys, agent settings | Only if you want to set them up again |
| `chat/` | Chats held through an agent CLI | Yes, but the chats are gone |
| `plugins/` | Data that plugins keep for themselves | Only if the plugin's README says so |
| `agents/` | Chat adapters | Yes, you can install them again |
| `thumbs/` | Small copies of images | Yes, they are made again |

To back up, use the message under [Ask your agent](#ask-your-agent). By hand: stop the studio with Ctrl+C and copy the whole `.data` folder. The copy holds your saved API keys, so keep it private. Your games need their own backup, for example git.

- Stop the studio before you delete or edit anything here. It keeps the review state in memory and writes the whole file again.
- Git ignores `.data`, so `git pull` leaves it alone. `git clean -fdx` deletes it, with all your reviews.
- Approvals are bound to the content of the files. A copy of the game or a fresh `git clone` keeps them.

To start the demo again, see [Reset the demo](getting-started.md#reset-the-demo).

## Plugins

A plugin adds tools, agent skills or a reader for a game's own file format. Six come with the studio. [Generate assets](generating.md) and [Export](exporting.md) show how to use them.

<img src="../screenshots/guide-plugins.webp" width="100%" alt="The Plugins tab in Settings with the installed plugins">

### Change plugins by hand

Plugins can be changed only on the computer that runs the studio.

Turn one off or on: use the **On** switch on its card. Its tools and skills leave the studio at once and come back when you turn it on. Links that `pnpm run install-skill` made in your agent's skill folder stay. Files it made before stay. If a project reads its files through that plugin, the project cannot open until the plugin is on again.

To enter a key or another setting (do this yourself, so the key does not go through a chat):

1. Find the plugin's card and type the value under **Settings**.
2. Press **Save settings**. A secret is never shown again; you see at most its last four characters.
3. To forget it, press **Clear**.

Enter a key for each plugin that needs it. `RUNWARE_API_KEY` saved for Concept art is not used by Game audio.

You can set the key as an environment variable instead. If you do both, the bundled generators use the variable, not the saved value, in a terminal and in the studio chat alike. (Only plugin code that runs inside the studio server uses the saved value first; no bundled plugin with a key has any.) So if an old key keeps being used, look for the variable in the terminal that started the studio or the agent.

To add a plugin from somewhere else:

1. Read its code first, or have your agent [read it and report](#ask-your-agent). A plugin runs with your rights: it can read your files and use the network.
2. Type the full path under **Plugin folders** and press **＋ Add folder**. The folder must hold `assetcrew-plugin.json`, or contain folders that do.
3. A line says which plugins were added and whether they run.

If the folder is inside a game you imported, the studio asks first. The plugin does not start until you press **I trust it, run it**.

**Remove** next to a folder, pressed twice, takes its plugins off the list. The files stay where they are.

If a plugin shows **Error**, the reason is on its card, and **Logs** has more. After you change a plugin's code, press **Reload**. To write your own, see [Plugins](../plugins.md).

## Settings pages

Open **⚙️ Settings** at the bottom of the sidebar. It has three tabs.

| Tab | What you set there | Where it is saved |
|---|---|---|
| **General** | **Language** (English or Tiếng Việt), **Theme** (**Dark** or **Light**), and **Default agent**: the agent, model, thinking and mode a new chat starts with | In this browser. Another browser or device has its own. |
| **Chat agents** | Which agent CLIs the chat may use. See [Chat with an agent](chat.md#set-up-an-agent). | In the studio's data folder |
| **Plugins** | Plugins on or off, their settings, and extra plugin folders | In the studio's data folder |

The settings are the same for every project, although each project has the link in its sidebar.

## Environment variables

You need none of these for normal use. Set them on the command line that starts the studio, for example `PORT=8791 pnpm start`. To change one, stop the studio and start it again. Write folders as full paths, because a relative path does not start at the folder you are in.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8790` | Port of the studio. The `assetcrew` command reads it too. |
| `HOST` | `127.0.0.1` | Address the server listens on. Leave it; see [the safety rule](#the-safety-rule). |
| `ASSETCREW_DATA` | `.data` in the AssetCrew folder | Folder for reviews, settings and chats |
| `ASSETCREW_REGISTRY` | `projects` in the data folder | List of imported games |
| `ASSETCREW_EXAMPLES` | `examples` in the AssetCrew folder | Folder with the demo. An empty folder hides Lanternwood. |
| `ASSETCREW_PLUGIN_DIRS` | none | More plugin folders, separated by `:` |
| `ASSETCREW_SKILL_DIRS` | none | More skill folders for the **Agent** page, separated by `:` |
| `ASSETCREW_KEY_FILE` | `~/.config/assetcrew/key` | File with the key for other devices |
| `ASSETCREW_WEEK_BUDGET` | no limit | Weekly amount in USD to show on the **Overview**; `off` or `0` hides it |
| `ASSETCREW_NPM_BIN` | `npm` | The npm that installs chat adapters |
| `ASSETCREW_PASEO_BIN` | `paseo` | The Paseo program |
| `ASSETCREW_PASEO_WORKSPACE`, `ASSETCREW_PASEO_WORKSPACE_MODE` | none | Run Paseo chats in a workspace you name. It counts only with the mode set to `workspace`. |
| `PASEO_HOME` | `~/.paseo` | Where Paseo keeps the pictures of a chat |
| `CLAUDE_CODE_EXECUTABLE`, `CODEX_PATH` | found by the studio | The CLI that the Claude or Codex adapter starts |

The generator scripts read these from the shell they run in:

| Variable | What it does |
|---|---|
| `RUNWARE_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) | Keys. OpenAI and Gemini work for Concept art only. |
| `ASSETCREW_COST_LOG` | Where paid calls are logged; default `costs.jsonl` in the game's asset folder. The **Overview** counts only logs inside the game folder. |
| `ASSETCREW_URL`, `ASSETCREW_PROJECT` | Studio address and project id for Concept art and Game audio, when they are not found by themselves |
| `CONCEPT_ART_PROVIDER` | `runware` (default), `openai` or `gemini` |
| `OPENAI_IMAGE_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_IMAGE_COST` | Model names for Concept art, and the price per Gemini image to log |
| `ASSETCREW_SERVER_DIR` | Folder that has `sharp`, for the sprite sheet script outside the clone |

`BIN_DIR` changes where `pnpm run link-cli` puts the command (default `~/.local/bin`). `API_PORT`, `WEB_DEV` and `WEB_DEV_URL` are only for people who work on AssetCrew itself with `pnpm dev`.

## Show what you spend per week

The **Overview** can show what your generators cost this week, Monday to Sunday:

- With `ASSETCREW_WEEK_BUDGET=20 pnpm start` you see **Weekly budget** with a bar, for example "$3.20 of $20 USD".
- Without a limit you see **Spent this week**, as soon as something was spent.

The number is the sum of the files named `costs*.jsonl` in the game folder. Paid calls of the bundled generators are written there. Money spent elsewhere, such as your agent's own account, is not included.

The number is refreshed about every five minutes, so a new cost does not show at once. This is a display. It does not stop anything when the limit is passed.

## Run a second studio

Give the second one its own port and its own data folder:

```sh
PORT=8791 ASSETCREW_DATA=/path/to/other-data pnpm start
```

Then open <http://127.0.0.1:8791>. It starts with Lanternwood only; import games as usual.

Never let two studios share a data folder. Each keeps the reviews in memory and writes the whole file, so one would erase what you did in the other.

Commands need the same two variables to reach the second studio: `PORT=8791 ASSETCREW_DATA=/path/to/other-data assetcrew redo --project lanternwood`.

## Report a bug

1. Try it in Lanternwood. If it happens there too, use that for the steps.
2. Open a [new issue](https://github.com/2kages/assetcrew/issues/new/choose) and choose **Bug**.
3. Fill in what happened, the steps, where it happens, and the version: `git rev-parse --short HEAD` in the AssetCrew folder, `node -v`, `pnpm -v` and your system.
4. Add what the terminal printed. For a plugin, copy **Logs** from its card.

Remove keys and private paths before you send it. If a stranger could use the problem to get into someone's computer or files, do not open an issue. Report it privately as described in [SECURITY.md](../../SECURITY.md).
