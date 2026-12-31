# AssetCrew

[English](README.md) · [Tiếng Việt](README.vi.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

选中素材，告诉智能体要改什么。只交付你批准过的内容。

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="在聊天中提及一段行走循环并指出问题，智能体修好后，新版本经过对比并获得批准。随后同时提及两个角色，智能体画出其中一个骑着另一个的画面"></a>

可以先[试用在线演示](https://assetcrew.2kages.com/)（你的改动只保存在自己的浏览器里），也可以直接看[快速开始](#快速开始)，或者阅读[指南](docs/README.md)。

> [!TIP]
> **最快的方式：让智能体替你安装。** 把下面这段话粘贴到 Claude Code、Codex、Antigravity 或任何能执行命令的智能体里。你只需要查看和批准。

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

智能体产出游戏美术的速度，比任何人看图的速度都快。但判断好坏仍然要靠人：脚有没有打滑？这个 Boss 放在这款游戏里合不合适？十个版本里到底选哪一个？在很长的聊天记录里，这些答案很快就被新消息顶走了，一周后谁也说不清当初批准的是哪个文件。

AssetCrew 是一个在本地运行的 Web 应用，你和智能体在这里处理同一批素材。所有版本都在同一个页面上，旁边就是与 Claude Code、Codex、Antigravity 或其他智能体 CLI 的聊天面板。你的批注、选择和批准记录都跟着素材走。

## 它能做什么

**在聊天中提及一个或多个素材。** 在任意概念图、动画、音频、地图或 UI 部件上按 `@`，智能体就会收到文件路径、评审状态、你的批注，有图片的还会附上图片。如果是概念图方案或动画，它还会知道你当时看的具体是哪个版本。你也可以提及两个素材，提一个两者都要用到的要求，比如“画 Fennick 骑着 Thornhound”。不用粘贴路径，也不用说“昨天那批里的第二张”。

<img src="docs/screenshots/chat.webp" width="100%" alt="智能体画的两个方案，内容是狐狸弓箭手骑着暗影狼，其中一个已批准；下面是一条提及了两个素材的后续消息">

**评审只有人才能判断的东西。** 让一段动画的两个版本并排播放，时间轴保持同步。把动画叠在概念图上，或者让两者交替显示，看看设计丢了哪些细节。概念图的各个方案可以并排看，重画的图也可以和你退回的那张对比。音频的多个备选可以逐条试听。工具测出的结果（比如哪些帧的画面被裁掉了一部分）会显示在 Approve 按钮旁边，但绝不会替你做决定。看完后可以批准，也可以写上批注退回。批注会一直留在素材上，直到你批准某个版本。`assetcrew redo` 可以把它交给任何智能体，新版本会出现在你退回的版本旁边。

<img src="docs/media/clip-overlay.webp" width="100%" alt="一段待机动画先与概念图并排，再叠在概念图上，最后两者交替显示">

**直接用上专为游戏素材准备的技能和工具。** 它们随仓库一起提供。[安装技能](#在智能体的终端里使用)只需一次，之后你的智能体在聊天和终端里都能使用它们：

- [`concept-art`](plugins/concept-art/)：按你的游戏风格绘制角色、敌人、道具、地图和 UI 部件，提供 A、B、C 三个方案，也能画转面图
- [`sprite-animation`](plugins/sprite-animation/)：从一张角色图生成透明背景的待机、行走或攻击序列帧，并检查脚底漂移、循环接缝和抠像残边
- [`game-audio`](plugins/game-audio/)：音效备选、循环音乐和语音台词
- [`concept-match`](plugins/concept-match/)：由智能体列出动画保留、改动或丢失了哪些设计细节
- [`spritesheet`](plugins/spritesheet/)：为 Phaser、PixiJS、Godot 和 Unity 生成图集和数据
- [`image-tools`](plugins/image-tools/)：WebP 转换、PNG 压缩、缩放、裁边

`concept-art`、`sprite-animation` 和 `game-audio` 使用你自己的密钥调用付费 API 来生成内容。一张概念图的费用从不到 1 美分到约 0.07 美元不等，一个短动画片段约 0.08 到 0.40 美元。其他插件免费，在本地运行；`concept-match` 会用到你的智能体。

**只交付批准过的文件。** `assetcrew approved` 会列出这些文件，供你的导入脚本使用；`export-approved` 只把已批准的动画打包成精灵表。智能体收到的指示是绝不批准任何素材，这一步由你来点。

工作台在你自己的电脑上运行，不需要账号。游戏仓库里的新文件来自你的智能体，而不是工作台；工作台把评审状态存在它自己的文件夹里。除非你使用聊天功能，或使用会调用在线 API 的生成工具，否则不会上传任何内容。没有智能体 CLI 时，聊天面板是空的，其余功能照常可用。

## 同一个工作台里的四款游戏

一款塔防、一款像素风卡牌构筑、一款老虎机 Roguelite 和一款 3D 动作 RPG，都在开发中，也都在这里评审素材。

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="依次打开 Titan Blood、Overcleave、Land of Twenty Shrines 和 One Sword Sect，每款游戏都在对比两个版本或播放一个 3D 动画片段"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Titan Blood 的 Boss 卡片，附带评审状态"><br><b>Titan Blood</b>：角色、防御塔和特效共 83 个</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Overcleave 的像素风敌人，按出现地点分组"><br><b>Overcleave</b>：按出现地点分组的敌人</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Land of Twenty Shrines 的单位卡片"><br><b>Land of Twenty Shrines</b>：单位素材，直接从游戏原有的文件夹读取</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="One Sword Sect 的一个角色，包含概念图、模型和动画阶段"><br><b>One Sword Sect</b>：概念图、3D 模型和动画片段在同一页</td>
</tr>
</table>

更多图片和片段见[案例展示](docs/showcase.md)。这些游戏由 2kages 制作，可以到 [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme) 游玩或加入愿望单。

## 演示项目中的三个成果

演示游戏 Lanternwood 是用 AI 工具制作的。下面每段提示词都是描述主体的部分，复制自图片旁边的 `round.json`。实际生成时，前面会加上游戏统一的风格提示词，每个方案再各加一行自己的描述。

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="披着秋叶斗篷的狐狸弓箭手，桦木弓的弓梢挂着一盏灯笼">
<br><b>Fennick</b>，第 1 轮，方案 B
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="由活的暗影化成的雄鹿，宽大的鹿角上挂着未点亮的灯笼">
<br><b>The Hollow Stag</b>，第 1 轮，方案 A
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="空心树桩做成的塔，圆窗透出光亮，周围有萤火虫">
<br><b>Firefly Hive</b>，第 1 轮，方案 A
</td>
</tr>
<tr>
<td valign="top"><sub>Fennick, the Fox Archer: an anthropomorphic red fox ranger standing upright, in a hooded cloak made of layered autumn leaves, holding a pale birch longbow; quiver of arrows whose tips glow like fireflies; alert, clever expression, bushy tail.</sub></td>
<td valign="top"><sub>The Hollow Stag: a towering boss creature, a stag made of living shadow with enormous branching antlers hung with dead, unlit lanterns and cobwebs; a hollow ribcage with a faint violet ember inside; long thin legs; ancient and majestic, the lord of the Gloam.</sub></td>
<td valign="top"><sub>Firefly Hive: a defense tower made from a hollow tree stump with round windows, a swarm of glowing fireflies circling it, mushroom shelves on the side, a little wooden lookout platform on top.</sub></td>
</tr>
<tr>
<td valign="top"><sub>Option B: hood down showing large ears, a lantern hanging from the bow tip, a short cape, one arrow nocked.</sub></td>
<td valign="top"><sub>Option A: head lowered, antlers spreading wide like a dead tree canopy.</sub></td>
<td valign="top"><sub>Option A: short and wide stump, many small round windows glowing amber.</sub></td>
</tr>
<tr>
<td><sub>模型：<code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>模型：<code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>模型：<code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## 快速开始

用智能体安装：粘贴[页首的提示词](#assetcrew)。手动安装：

你需要 Node.js 22 或更高版本，以及 pnpm。支持 macOS 和 Linux。在 Windows 上自动化测试可以通过，但还没有人日常使用过，稳妥的选择是 WSL。

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

打开 <http://127.0.0.1:8790>，会看到 Lanternwood 的评审正进行到一半：英雄角色已经批准，一段行走循环的新版本在等你看，一段攻击动画已带着批注退回，还有一些音频待评审。演示不需要密钥，也不需要账号。

![在 Lanternwood 演示中评审一个敌人的概念图方案](docs/screenshots/review.webp)

## 向智能体提要求

安装好之后，大部分工作一句话就能交代清楚。可以在工作台的聊天里提及素材（`@`）再说，也可以在智能体的终端里说。

| 你想要 | 可以这样说 |
|---|---|
| 处理完你的批注 | 运行 `assetcrew redo`，给每一项做一个新版本。先告诉我要花多少钱。 |
| 一个新角色 | 给一个会扔灯笼的苔藓魔像做三个概念图方案。 |
| 一段动画 | 根据已批准的概念图做一段行走循环。检查脚部和循环衔接。 |
| 准备好一次评审 | 把所有等我看的内容过一遍，加上检查结果，然后告诉我先打开哪个。 |
| 导入你的游戏 | 把 /path/to/my-game 导入 AssetCrew。不要移动任何文件。 |
| 把批准的文件放进引擎 | 把所有已批准的动画导出为 Godot 精灵表，放到 art/ 里。 |

查看和批准始终由你来做。每篇指南开头都有一段更长的提示词，可以直接粘贴。

## 指南

以下指南均为英文。

| 指南 | 内容 |
|---|---|
| [入门](docs/guide/getting-started.md) | 安装、界面介绍、一步步完成演示项目的首次评审 |
| [评审素材](docs/guide/reviewing.md) | 方案、版本、对比、叠加、检查、批注、音频、地图、UI |
| [与智能体聊天](docs/guide/chat.md) | 配置 CLI、`@` 提及的用法示例、权限 |
| [在智能体的终端里工作](docs/guide/agent-workflow.md) | 技能、`assetcrew redo`、从批注到新版本的流程 |
| [生成素材](docs/guide/generating.md) | 概念图、动画和音频：做法、密钥、价格 |
| [导出](docs/guide/exporting.md) | 把批准的文件交给 Phaser、PixiJS、Godot、Unity 或你自己的脚本 |
| [导入你自己的游戏](docs/guide/your-game.md) | 新游戏，或已有自己文件夹结构的游戏 |
| [设置与帮助](docs/guide/settings-and-help.md) | 配置、手机访问、备份、故障排查 |

## 在工作台里与智能体聊天

聊天面板运行的是你电脑上的智能体 CLI，用的是你自己的账号。输入 `@` 就能把素材连同路径和评审状态交给智能体，你在该素材上写的批注也会一并发过去。

工作台会自动找到已安装的 CLI。在 **Settings → Chat agents** 中可以启用或停用、检查它们，修改启动命令，也可以添加其他支持 [Agent Client Protocol](https://agentclientprotocol.com) 的 CLI。

| | 智能体 |
|---|---|
| 已通过真实聊天测试 | Claude Code、Codex、Antigravity、Grok、OpenCode |
| 已列出，尚未测试 | Gemini、Cursor、Copilot、Qwen、Kimi、Goose、Kiro、Factory Droid、Auggie、Cline、Mistral Vibe、Amp |

Claude Code 和 Codex 需要一个小型适配器，设置页面会替你安装。也可以使用 [Paseo](https://paseo.sh)，支持 Claude（可用多个账号）、Codex 和 Antigravity。在这里使用某个 CLI 之前，请先在终端里登录一次；如果检查提示它不支持该协议，请更新它。

除非你选择其他模式，Claude Code、Antigravity 和 OpenCode 的会话默认会在操作前先询问。Codex 默认使用 **Work in its folder**（在自己的文件夹内工作）：在该文件夹内操作不会询问；涉及文件夹以外的任何内容（包括你的游戏）时，操作会被拦截，或先征求你的同意。其他 CLI 按各自的默认模式启动。工作台从不提供完全访问模式。不过，CLI 自身的设置仍可能允许它不经询问就操作。

[与智能体聊天](docs/guide/chat.md)介绍了配置方法、示例消息，以及智能体会收到哪些内容。

## 在智能体的终端里使用

先安装技能，让智能体知道文件该放在哪里。在你的游戏仓库里运行下面其中一种命令。

任何能读取技能的智能体：

```sh
npx skills add 2kages/assetcrew
```

它会列出六个技能：`assetcrew` 是必需的，其他的用于生成、对比或导出素材。加上 `--skill assetcrew` 就只安装这一个。

Claude Code，通过它的插件市场安装：

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

`assetcrew` 命令来自你克隆的仓库。在 AssetCrew 文件夹里运行：

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

如果 `~/.local/bin` 不在 PATH 中，`link-cli` 会提示你。`install-skill` 会在 `~/.claude/skills` 和 `~/.agents/skills` 中创建链接，前提是 `~/.claude` 或 `~/.agents` 已经存在。

然后在你的游戏仓库里运行：

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

智能体从 `assetcrew redo` 开始工作。每次修改都会另存为新的轮次、版本或候选，绝不覆盖旧文件。之后该项会从列表中移除，在工作台里等你评审。批准不由智能体来做。

地图和 3D 模型目前还没有批准功能，所以 `assetcrew approved` 不会列出它们。

[在智能体的终端里工作](docs/guide/agent-workflow.md)完整演示了这个流程。智能体要遵守的全部规则见 [docs/sync.md](docs/sync.md)，HTTP API 见 [docs/contract.md](docs/contract.md)。

## 导入你自己的游戏

把素材放在游戏仓库的 `asset-studio/` 下，导入时就不需要任何配置：

```
asset-studio/
  entities/<id>/entity.json                 {kind, names{en,vi}, group?, level?, fields{}}
  entities/<id>/concept/r<N>/<KEY>.png      concept round N, options A/B/C  (+ round.json: prompt, model, cost)
  entities/<id>/anim/<slot>/v<NN>/0001.png  frames, or one .mp4 / .webm / .glb  (+ meta.json: fps, anchor, model, cost)
  entities/<id>/model/<name>.glb
  audio/<sound|music|voice>/<id>/v<NN>/<take>.ogg
  maps/<id>.png
  ui/<group>/<name>.png  ·  ui/tokens.json  ·  design/design-system.yaml
```

在项目切换器中选择 **Import game**（导入游戏），选好文件夹，然后依次点击 **Check**（检查）和 **Import**（导入）。也可以在终端里检查文件夹：

```sh
assetcrew import scan /path/to/my-game
```

采用其他目录结构的游戏会先添加为草稿，再由智能体编写映射，把你的文件夹对应到工作台。你的文件不会被移动。具体步骤见[导入你自己的游戏](docs/guide/your-game.md)，确切规则见 [docs/import.md](docs/import.md)。[`examples/lanternwood`](examples/lanternwood) 是标准目录结构的完整示例。

素材很多的游戏可以按类别、功能和标签整理，新增内容会进入 Inbox（收件箱）。详见 [docs/organize.md](docs/organize.md)。

<img src="docs/screenshots/organize.webp" width="720" alt="按类别和功能分组的游戏 UI 部件，带有标签和 Inbox">

## 插件

插件可以添加处理素材的工具或智能体技能，也可以为采用自有文件格式的游戏添加适配器。以下插件随仓库提供：

| 插件 | 添加的功能 |
|---|---|
| [`concept-art`](plugins/concept-art/) | 技能：按游戏风格生成多轮概念图、细化稿、转面图、地图和 UI 部件 |
| [`game-audio`](plugins/game-audio/) | 技能：音效备选、循环音乐和语音台词 |
| [`sprite-animation`](plugins/sprite-animation/) | 技能：把一张角色图或你自己的视频片段变成透明背景的序列帧，并检查脚底漂移、循环接缝和抠像残边 |
| [`concept-match`](plugins/concept-match/) | 技能：对比动画和它的概念图，差异显示在 Approve 旁边 |
| [`spritesheet`](plugins/spritesheet/) | 工具和技能：把序列帧打包成图集，并生成 Phaser 3、PixiJS、Godot 4、Unity 或普通网格所用的数据 |
| [`image-tools`](plugins/image-tools/) | 工具：WebP 转换、PNG 压缩、缩放、裁边 |

`concept-art`、`game-audio` 和 `sprite-animation` 可以用你的密钥调用付费 API。它们的 README 列出了价格；加上 `--dry-run` 会打印请求内容和费用估算，但不会发送请求。

可以在 **Tools** 页面运行工具，也可以在工作台运行期间从终端运行：

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

要一次导出所有已批准的动画，请在 AssetCrew 文件夹里运行：

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

通过 **Settings → Plugins → Add folder** 添加你自己的插件。插件以你的用户权限运行，所以添加之前请先读一遍代码。[docs/plugins.md](docs/plugins.md) 介绍了如何编写插件，从三个小文件开始。

## 环境要求

工作台本身只需要前两行。

| | 用于 | 说明 |
|---|---|---|
| Node.js 22+ | 全部功能 | `spritesheet` 的导出脚本需要 22.18+ |
| pnpm 8+ | 全部功能 | 较新的 pnpm 会切换到 `package.json` 中锁定的版本 |
| Python 3.9+ | `concept-art`、`concept-match`、`game-audio`、`sprite-animation` | `concept-art` 和 `game-audio` 只用标准库 |
| `numpy`、`pillow` | `sprite-animation`、`concept-match` | `python3 -m pip install numpy pillow`；`scipy` 可选 |
| ffmpeg | `game-audio`、`sprite-animation` | `brew install ffmpeg` 或 `apt install ffmpeg` |
| pngquant | PNG 压缩工具 | 可选 |
| `RUNWARE_API_KEY` | 生成图像、视频和音频 | `concept-art` 也可以使用 OpenAI 和 Gemini 的密钥，但这两种未经过真实调用测试 |
| 一个智能体 CLI，或 [Paseo](https://paseo.sh) | 聊天面板 | 可选 |

密钥可以放在环境变量里，也可以保存在 **Settings → Plugins** 中。

## 配置

所有变量都是可选的。下面是常用的几个，完整列表见[设置与帮助](docs/guide/settings-and-help.md)。

| 变量 | 默认值 | 用途 |
|---|---|---|
| `PORT` | `8790` | 工作台的端口，CLI 也会读取它 |
| `ASSETCREW_DATA` | `.data` | 评审状态、沙箱、缓存 |
| `ASSETCREW_PLUGIN_DIRS` | | 额外的插件文件夹，分隔方式与 `PATH` 相同 |
| `ASSETCREW_WEEK_BUDGET` | 无限制 | 每周金额（美元），显示支出时用作对照；它不会阻止生成工具运行 |

支出是游戏仓库中所有 `costs*.jsonl` 文件的合计。这些文件由自带的生成插件写入。

## 安全

服务器绑定在 `127.0.0.1`。只有当连接来自本机、`Host` 为 localhost 且没有代理请求头时，服务器才会把请求视为本地请求。其他网站无法调用它。

如果要在其他设备上评审，请把密钥写入 `~/.config/assetcrew/key`，在前面运行一个 HTTP 代理，例如 `tailscale serve` 或 Cloudflare 隧道，然后打开一次 `/?key=<key>`。绝不要使用 `ssh -R` 这类原始 TCP 转发：它会让远程请求看起来像本地请求。

[SECURITY.md](SECURITY.md) 说明了游戏文件、插件和智能体的安全事项，以及如何报告漏洞。

## 工作原理

```
 game repo                        AssetCrew                              you
 ─────────                        ─────────                              ───
 asset-studio/… or own layout ──▶ adapter reads the files          ──▶ web UI
                                  .data/<project>/                 ◀── picks, approvals, notes
        ▲                          overlay.json + events.jsonl
        │ new versions            assetcrew redo ──────────────────▶ your agent
        └──────────────────────────────────────────────────────────────┘
                                  assetcrew approved ──────────────▶ your game's import script
```

- `apps/server` 是基于 Node 和 Hono 的 API，包含 `native` 适配器、评审状态、文件服务、聊天桥接和插件加载器。
- `apps/web` 是 React 界面，提供英语和越南语，在手机上也能使用。
- `packages/` 包含 CLI、共享类型和插件 SDK。
- `skills/assetcrew` 是供智能体安装的技能。

实体类型、动画槽位和阶段都是 `project.yaml` 中的数据，因此同一个工作台可以适应不同类型的游戏。

删除 `.data/lanternwood` 并重启，就能让演示恢复到初始状态。

## 参与贡献

欢迎提交 bug 报告、插件和 pull request。[CONTRIBUTING.md](CONTRIBUTING.md) 介绍了环境搭建和改动的合入流程。如果你在用 AssetCrew 评审自己的游戏，可以通过 issue 表单[展示出来](https://github.com/2kages/assetcrew/issues/new/choose)。

## 许可证

代码采用 [MIT 许可证](LICENSE)。`examples/lanternwood` 中的演示素材采用 [CC0 1.0](examples/lanternwood/LICENSE)。案例展示中的四款游戏不属于本仓库：它们的名称和美术归其所有者所有，不在上述任一许可证的覆盖范围内。
