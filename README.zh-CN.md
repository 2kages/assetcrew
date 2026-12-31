[English](README.md) · [Tiếng Việt](README.vi.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew，评审 AI 智能体制作的游戏美术、动画和音频的工作台。狐狸弓箭手被框选并已批准，苔藓骑士正被 @ 提及，暗影狼被退回，批注写着：脚在打滑">
</p>

<p align="center">
  <b>选中素材，告诉智能体要改什么。只交付你批准过的内容。</b><br>
  一个在本地运行的 Web 应用，供你和 Claude Code、Codex、Antigravity 或其他智能体 CLI 一起使用。免费、开源。<br>
  演示不需要账号，也不需要 API 密钥。
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>试用在线演示</b></a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#它能做什么">它能做什么</a> ·
  <a href="#同一个工作台里的四款游戏">游戏</a> ·
  <a href="#向智能体提要求">可以怎么说</a> ·
  <a href="#指南">指南</a> ·
  <a href="#已知限制">已知限制</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="狼的行走动画，两个版本并排播放。接着回放修改过程：在聊天中提及这段行走动画并指出问题，智能体修好后，新版本出现在旧版本旁边并获得批准">

<p align="center">
  这是一次真实的会话，只发了一条消息：<i>“脚在打滑。每只爪子都要踩实。”</i><br>
  大约七分半钟后，新版本就出来了。智能体是在已有的帧上修的，所以没有重新生成任何内容，也没有花钱。
</p>

<p align="center">
  AssetCrew 原本是为我们自己的游戏做的：<a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a> 可以直接在浏览器里玩，<b>Titan Blood</b> 可以在 <a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a> 或 <a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a> 下载，<br>
  One Sword Sect 和 Land of Twenty Shrines 可以<a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>加入愿望单</b></a>。
</p>

## 快速开始

**让智能体替你安装。** 把下面这段话粘贴到 Claude Code、Codex、Antigravity 或任何能执行命令的智能体里。你只需要查看和批准。

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top:
install it, link the `assetcrew` command and the skills, start the studio in the
background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md
says. Do not move or rename anything in my game, do not approve anything, and ask
before you spend money.
At the end give me the address and tell me what to look at first.
```

**或者手动安装。** 你需要 Node.js 22 或更高版本，以及 pnpm。

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

打开 <http://127.0.0.1:8790>，会看到演示游戏 Lanternwood 的评审正进行到一半：英雄角色已经批准，一段行走循环的新版本在等你看，一段攻击动画已带着批注退回，还有一些音频待评审。

## 它能做什么

智能体产出游戏美术的速度，比任何人看图的速度都快。但判断好坏仍然要靠人：脚有没有打滑？这个 Boss 放在这款游戏里合不合适？十个版本里到底选哪一个？在很长的聊天记录里，这些答案很快就被新消息顶走了。AssetCrew 把所有版本放在同一个页面上，旁边就是聊天面板，你的批注和批准记录都跟着素材走。

### 在聊天中提及一个或多个素材

在任意概念图、动画、音频、地图或 UI 部件上按 `@`，智能体就会收到文件路径、评审状态、你的批注，有图片的还会附上图片。你也可以提及两个素材，提一个两者都要用到的要求。

<img src="docs/screenshots/chat.webp" width="100%" alt="智能体画的两个方案，内容是狐狸弓箭手骑着暗影狼，其中一个已批准；下面是一条提及了两个素材的后续消息">

<p align="center"><i>“画 Fennick 骑着 Thornhound。2 个方案。”</i>一条消息，两张图，2 分 10 秒，0.14 美元。<a href="docs/guide/chat.md">聊天功能的用法</a></p>

### 看清动作哪里不对

用四分之一速度播放，逐帧查看，还可以打开前后帧的残影。参考线标出脚应该踩在哪里。工具测出的结果会显示在 Approve 按钮旁边，但绝不会替你做决定。

<img src="docs/media/clip-player.webp" width="100%" alt="一段行走循环放慢到四分之一速度，前一帧显示为红色，后一帧显示为青色，随后脚下出现一条参考线">

### 叠在概念图上对比

两个版本按同一条时间轴播放，可以并排、叠加，也可以交替闪现。拿动画和概念图这样比一比，就能看出设计在制作过程中丢了哪些细节。

<img src="docs/media/clip-overlay.webp" width="100%" alt="一段待机动画先与概念图并排，再叠在概念图上，最后两者交替显示">

<p align="center"><a href="docs/guide/reviewing.md">所有可以检查的内容和检查方法</a></p>

### 放到你的地图上看

在棋盘格背景上看着没问题的角色，放进场景里可能就看不清了。把它放到你的一张地图上，拖到合适的位置，调好大小，再在旁边放上第二个角色。

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="在一张手绘地图上，狐狸弓箭手沿着林间小路被拖动，随后一只暗影狼被放到它附近">

### 退回，或者交付

批注会一直留在素材上，直到你批准某个版本。`assetcrew redo` 可以把它交给任何智能体，新版本会出现在你退回的版本旁边。`assetcrew approved` 会列出已批准的文件，供你的导入脚本使用。智能体收到的指示是绝不批准任何素材，这一步由你来点。

### 直接用上专为游戏素材准备的技能

它们随仓库一起提供，在聊天和智能体的终端里都能使用。

| 技能 | 你会得到 | 费用 |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | 按你的游戏风格绘制的角色、敌人、道具、地图和 UI 部件，提供 A、B、C 三个方案 | 每张图从不到 1 美分到约 0.07 美元；用其他工具出图则[不花钱](docs/guide/generating.md#no-api-key) |
| [`sprite-animation`](plugins/sprite-animation/) | 从一张角色图生成透明背景的待机、行走或攻击序列帧，并检查脚底漂移、循环接缝和抠像残边 | 每个片段约 0.08 到 0.40 美元；用你自己的视频片段则不花钱 |
| [`game-audio`](plugins/game-audio/) | 音效备选、循环音乐和语音台词 | 付费 API；用你自己的录音则不花钱 |
| [`concept-match`](plugins/concept-match/) | 动画保留、改动或丢失了哪些设计细节 | 会用到你的智能体 |
| [`spritesheet`](plugins/spritesheet/) | 用于 Phaser、PixiJS、Godot 和 Unity 的图集和数据 | 免费，本地运行 |
| [`image-tools`](plugins/image-tools/) | WebP 转换、PNG 压缩、缩放、裁边 | 免费，本地运行 |

付费调用使用你自己的密钥，加上 `--dry-run` 可以先看请求内容和费用估算。已经在用别的生成工具？一段提示词就能[把它的产出导入进来](docs/guide/generating.md#bring-output-from-another-generator)评审。

### 观看完整流程（有声）

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49 秒，真实的 Claude Code 会话；打字部分加速，等待部分剪掉。配乐是演示游戏的主题曲。<a href="docs/media/assetcrew.mp4">视频文件</a></p>

## 同一个工作台里的四款游戏

一款塔防、一款像素风卡牌构筑、一款老虎机 Roguelite 和一款 3D 动作 RPG，都在这里评审素材。

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="依次打开 Titan Blood、Overcleave、Land of Twenty Shrines 和 One Sword Sect，每款游戏都在对比两个版本或播放一个 3D 动画片段"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Titan Blood 的 Boss 卡片，附带评审状态"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>：角色、防御塔和特效共 83 个</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Overcleave 的像素风敌人，按出现地点分组"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>：按出现地点分组的敌人</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Land of Twenty Shrines 的单位卡片"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>：单位素材，直接从游戏原有的文件夹读取</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="One Sword Sect 的一个角色，包含概念图、模型和动画阶段"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>：概念图、3D 模型和动画片段在同一页</td>
</tr>
</table>

更多图片和片段见[案例展示](docs/showcase.md)。这些游戏由 [2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme) 制作。

## 演示项目中的三个成果

用 `concept-art` 和模型 `gemini-nano-banana-2.1` 制作。下面的文字是每段提示词中描述主体的部分，复制自图片旁边的 `round.json`；实际生成时，前面会加上游戏统一的风格提示词。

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
</table>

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

## 在智能体的终端里使用

在你的游戏仓库里运行下面其中一种命令。它会安装技能，让智能体知道文件该放在哪里。

```sh
npx skills add 2kages/assetcrew                 # 任何能读取技能的智能体
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

`assetcrew` 命令来自你克隆的仓库：在那里运行一次 `pnpm run link-cli`。然后在你的游戏仓库里运行：

```sh
assetcrew redo              # 你退回的内容，附带批注和对应的文件
assetcrew approved          # 游戏可以导入的内容；--json 输出绝对路径
```

每次修改都会另存为新的轮次或版本，绝不覆盖旧文件。[在智能体的终端里工作](docs/guide/agent-workflow.md)完整演示了这个流程。

## 导入你自己的游戏

在项目切换器中选择 **Import game**（导入游戏），然后选好文件夹。素材放在 `asset-studio/` 下的游戏不需要任何配置。采用其他目录结构的游戏由智能体编写映射，你的文件不会被移动。具体步骤和标准目录结构见[导入你自己的游戏](docs/guide/your-game.md)；[`examples/lanternwood`](examples/lanternwood) 是一个完整示例。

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

工作台在你自己的电脑上运行，只响应 `127.0.0.1` 上的请求，评审状态存在它自己的文件夹里。游戏里的新文件来自你的智能体，而不是工作台。除非你使用聊天功能，或使用会调用在线 API 的生成工具，否则不会上传任何内容。

参考资料：[设置、密钥和环境变量](docs/guide/settings-and-help.md) · [技能的环境要求](docs/guide/generating.md#before-you-start) · [编写插件](docs/plugins.md) · [智能体要遵守的规则](docs/sync.md) · [HTTP API](docs/contract.md) · [安全](SECURITY.md)

## 已知限制

- **聊天中的智能体。** 已通过真实聊天测试：Claude Code、Codex、Antigravity、Grok 和 OpenCode。已列出但尚未测试：Gemini、Cursor、Copilot、Qwen、Kimi、Goose、Kiro、Factory Droid、Auggie、Cline、Mistral Vibe 和 Amp。
- **生成工具。** 只用 Runware 做过真实调用测试。`concept-art` 也支持 OpenAI 和 Gemini 的密钥，但这两种未经过真实调用测试。
- **Windows。** 自动化测试可以通过，但还没有人日常使用过。稳妥的选择是 WSL。
- **地图**只有一个当前文件，没有版本可以对比。**3D 模型**目前还没有批准功能。
- **检查只负责测量，不判断好坏。** 脸、手和动作要你自己看。

## 参与贡献

欢迎提交 bug 报告、插件和 pull request。[CONTRIBUTING.md](CONTRIBUTING.md) 介绍了环境搭建和改动的合入流程。如果你在用 AssetCrew 评审自己的游戏，可以通过 issue 表单[展示出来](https://github.com/2kages/assetcrew/issues/new/choose)。

## 许可证

代码采用 [MIT 许可证](LICENSE)。`examples/lanternwood` 中的演示素材采用 [CC0 1.0](examples/lanternwood/LICENSE)。案例展示中的四款游戏不属于本仓库：它们的名称和美术归其所有者所有，不在上述任一许可证的覆盖范围内。
