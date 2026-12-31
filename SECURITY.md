# Security

AssetCrew opens files on your computer, runs plugins and starts AI agents. A web page that got the same access as you could do all three. Please report anything that gets around the rules below.

## Report a vulnerability

Report it privately on GitHub: open the repository's Security tab and choose Report a vulnerability. Do not open a public issue for it. Say what an attacker needs (a web page, a game repo, a network position), the steps, and the version or commit you used. Fixes go to the latest version on `main`.

## What the server trusts

- This computer. The server binds `127.0.0.1`. A request is local when its TCP peer is loopback, its `Host` is localhost and it carries no forwarding header. Local programs need no key: any program you run can use the API.
- The studio's own pages. A browser request must come from the same host and port. Other websites, and pages on other local ports, cannot read, write or frame the studio. A plain link to it works.
- Remote devices with the key. Everything else needs the key file and its cookie (see the README). A device with the key can review, run tools and start agents. It cannot change plugins.

## What it does not trust

- Game repos. HTML and SVG files of a game open in a sandbox on their own origin. They run scripts but cannot call the studio. Such a page can load images, audio, fonts, styles and scripts of its own game, and data files (JSON, YAML, text, HTML) from its own folder only. Dotfiles are refused, and a link is judged by the file it ends at. The page can load from the studio only, so web fonts and scripts from other hosts do not work, and neither does browser storage. One leak remains: a page can navigate its own frame to an address that carries what it read. Look at a page from a stranger before you open it.
- Chat uploads. Everything except raster images downloads instead of opening.

## Plugins are trusted code

A plugin runs inside the server with your user's rights: it can read your files and use your keys. There is no sandbox. Read a plugin before you add it. Adding, reloading or configuring plugins works only from this computer, and a plugin folder inside an imported game needs an extra confirmation: without it, the plugin does not start.

## Agents

New chat sessions of Claude and Antigravity start in the mode that asks before it acts (Always Ask, Default). Codex starts in "Work in its folder": it works inside that folder without asking, and anything outside it, your game included, is blocked or asked first. Through Paseo, Codex starts in Default Permissions. Other CLIs start in their own default mode, which may ask less. You can choose a mode that asks less often. The chat never offers bypass or full-access modes. An agent works with your account and your rights, and it reads the files of the game, so read a permission request before you allow it.

## Remote access

Only an **HTTP proxy that adds a forwarding header** (`X-Forwarded-For`, `Forwarded` or `CF-Connecting-IP`) may sit in front of the server, for example `tailscale serve` in HTTP(S) mode or a Cloudflare tunnel. The header is how the server knows the request is not local.

**Never use a raw TCP forward** (`ssh -R`, `socat`, a TCP tunnel): it adds no header, the client can claim to be localhost, and the key is skipped. The same goes for an HTTP proxy that adds none, such as nginx without `proxy_set_header X-Forwarded-For`. Do not set `HOST` to a public address.
