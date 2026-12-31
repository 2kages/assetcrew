# AssetCrew

[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md)

에셋을 가리키고, 무엇을 바꿀지 에이전트에게 말하세요. 게임에는 직접 승인한 것만 넣으세요.

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="채팅에서 걷기 사이클을 멘션해 문제점을 말하면 에이전트가 고치고, 새 버전을 비교한 뒤 승인한다. 이어서 두 캐릭터를 함께 멘션하자 에이전트가 한 캐릭터가 다른 캐릭터를 탄 모습을 그린다"></a>

[온라인 데모](https://assetcrew.2kages.com/)를 써 보거나(변경 내용은 브라우저 안에만 남습니다), [빠른 시작](#빠른-시작)으로 가거나, [가이드](docs/README.md)를 읽어 보세요.

> [!TIP]
> **가장 빠른 방법은 에이전트에게 설치를 맡기는 것입니다.** 아래 내용을 Claude Code, Codex, Antigravity 등 명령을 실행할 수 있는 에이전트에 붙여 넣으세요. 여러분은 보고 승인하기만 하면 됩니다.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

에이전트는 사람이 다 볼 수 없을 만큼 빠르게 게임 아트를 만듭니다. 하지만 판단은 여전히 사람의 몫입니다. 발이 미끄러지지 않는지, 이 보스가 이 게임에 어울리는지, 열 가지 버전 중 어느 것을 쓸지 정해야 합니다. 긴 채팅에서는 그 답이 위로 밀려 사라지고, 일주일 뒤에는 어떤 파일을 승인했는지 아무도 모릅니다.

AssetCrew는 여러분과 에이전트가 같은 에셋을 놓고 함께 작업하는 로컬 웹 앱입니다. 모든 버전이 한 페이지에 모이고, 그 옆에 Claude Code, Codex, Antigravity 또는 다른 에이전트 CLI와의 채팅이 있으며, 메모와 선택, 승인 기록은 에셋에 그대로 남습니다.

## 주요 기능

**채팅에서 에셋을 하나 또는 여러 개 멘션하세요.** 콘셉트, 애니메이션, 사운드, 맵, UI 파츠 어디에서든 `@`를 누르면 됩니다. 에이전트는 파일 경로, 리뷰 상태, 여러분의 메모를 받고, 이미지가 있으면 이미지도 받습니다. 콘셉트 시안이나 애니메이션이라면 여러분이 보고 있던 바로 그 버전도 전달됩니다. 두 개를 멘션하고 둘 다 필요한 작업을 시킬 수도 있습니다. "Fennick이 Thornhound를 탄 모습을 그려 줘"처럼요. 경로를 붙여 넣거나 "어제 그 두 번째 거"라고 설명할 필요가 없습니다.

<img src="docs/screenshots/chat.webp" width="100%" alt="그림자 늑대를 탄 여우 궁수를 에이전트가 그린 시안 두 개. 하나는 승인되었고, 이어지는 메시지에서 에셋 두 개를 멘션하고 있다">

**사람만 판단할 수 있는 것을 리뷰하세요.** 애니메이션의 두 버전을 나란히 놓고 같은 타이밍으로 재생합니다. 애니메이션을 콘셉트 위에 겹치거나 둘을 번갈아 깜박이게 해서 디자인에서 무엇이 빠졌는지 확인합니다. 콘셉트 시안을 나란히 보고, 다시 그린 시안을 돌려보낸 시안과 비교합니다. 사운드 테이크는 차례로 이어서 들어 봅니다. 잘린 부분이 있는 프레임처럼 도구가 측정한 결과는 Approve 버튼 옆에 표시될 뿐, 여러분 대신 결정하지 않습니다. 그다음 승인하거나 메모를 달아 돌려보내세요. 메모는 버전 하나를 승인할 때까지 에셋에 남습니다. `assetcrew redo`를 쓰면 어떤 에이전트에게든 그 메모가 전달되고, 새 버전은 돌려보낸 버전 옆에 올라옵니다.

<img src="docs/media/clip-overlay.webp" width="100%" alt="대기 애니메이션을 콘셉트 옆에 놓고, 그 위에 겹친 다음, 둘을 번갈아 보여 주는 모습">

**게임 에셋용으로 만든 스킬과 도구로 시작하세요.** 저장소에 함께 들어 있습니다. [스킬을 설치](#에이전트-터미널에서-사용하기)해 두면 에이전트가 채팅과 터미널 양쪽에서 쓸 수 있습니다. 설치는 한 번이면 됩니다.

- [`concept-art`](plugins/concept-art/): 게임 스타일에 맞춘 캐릭터, 적, 소품, 맵, UI 파츠. 시안 A, B, C와 턴어라운드 시트 포함
- [`sprite-animation`](plugins/sprite-animation/): 캐릭터 이미지 한 장으로 배경이 투명한 대기, 걷기, 공격 프레임 제작. 발 미끄러짐, 루프 이음매, 크로마키 헤일로(테두리에 남은 배경색) 검사 포함
- [`game-audio`](plugins/game-audio/): 효과음 테이크, 음악 루프, 보이스 대사
- [`concept-match`](plugins/concept-match/): 애니메이션에서 유지되거나 바뀌거나 빠진 디자인 디테일을 에이전트가 목록으로 정리
- [`spritesheet`](plugins/spritesheet/): Phaser, PixiJS, Godot, Unity용 아틀라스와 데이터
- [`image-tools`](plugins/image-tools/): WebP 변환, PNG 압축, 크기 조절, 여백 자르기

`concept-art`, `sprite-animation`, `game-audio`는 여러분의 키로 유료 API를 호출해 에셋을 생성합니다. 비용은 콘셉트 이미지가 한 장에 1센트 미만에서 약 $0.07까지, 짧은 애니메이션 클립이 하나에 약 $0.08~$0.40입니다. 나머지는 무료이고 로컬에서 실행됩니다. `concept-match`는 여러분의 에이전트를 사용합니다.

**승인한 파일만 게임에 넣으세요.** `assetcrew approved`는 임포트 스크립트가 쓸 수 있도록 승인된 파일을 나열하고, `export-approved`는 승인된 애니메이션만 스프라이트 시트로 묶습니다. 에이전트에게는 절대 승인하지 말라고 지시합니다. 승인 버튼을 누르는 것은 여러분의 몫입니다.

스튜디오는 여러분의 컴퓨터에서 실행되며 계정이 필요 없습니다. 게임 저장소에 새로 생기는 파일은 스튜디오가 아니라 에이전트가 만든 것이고, 스튜디오는 리뷰 상태를 자체 폴더에 보관합니다. 채팅이나 온라인 API를 호출하는 생성 도구를 쓰지 않는 한 아무것도 업로드되지 않습니다. 에이전트 CLI가 없으면 채팅만 비어 있고 나머지는 그대로 작동합니다.

## 같은 스튜디오에서 리뷰하는 네 가지 게임

타워 디펜스, 픽셀 아트 덱빌딩 게임, 슬롯머신 로그라이트, 3D 액션 RPG입니다. 모두 개발 중이며 모두 여기에서 리뷰합니다.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines, One Sword Sect를 차례로 열어 각각 두 버전을 비교하거나 3D 클립을 재생하는 모습"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="리뷰 상태와 함께 카드로 표시된 Titan Blood의 보스들"><br><b>Titan Blood</b>: 캐릭터, 타워, 이펙트 83개</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="등장 위치별로 묶은 Overcleave의 픽셀 아트 적들"><br><b>Overcleave</b>: 등장 위치별로 묶은 적</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="카드로 표시된 Land of Twenty Shrines의 유닛들"><br><b>Land of Twenty Shrines</b>: 게임에 원래 있던 폴더에서 읽어 온 유닛</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="콘셉트, 모델, 애니메이션 단계가 있는 One Sword Sect의 캐릭터"><br><b>One Sword Sect</b>: 콘셉트, 3D 모델, 클립을 한 페이지에</td>
</tr>
</table>

더 많은 이미지와 클립은 [쇼케이스](docs/showcase.md)에 있습니다. 이 게임들은 2kages가 만듭니다. [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme)에서 플레이하거나 위시리스트에 등록할 수 있습니다.

## 데모의 결과물 세 가지

데모 게임 Lanternwood는 AI 도구로 만들었습니다. 아래 프롬프트는 대상을 묘사하는 부분으로, 이미지 옆에 있는 `round.json`에서 그대로 옮긴 것입니다. 실제로는 그 앞에 게임 공통 스타일 프롬프트가 붙고, 시안마다 고유한 문장이 한 줄씩 더해집니다.

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="가을 낙엽 망토를 두르고, 끝에 등불이 달린 자작나무 활을 든 여우 궁수">
<br><b>Fennick</b>, 1라운드, 시안 B
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="넓은 뿔에 꺼진 등불이 매달린, 살아 있는 그림자로 된 수사슴">
<br><b>The Hollow Stag</b>, 1라운드, 시안 A
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="둥근 창문이 빛나고 주위에 반딧불이가 나는, 속이 빈 나무 그루터기 타워">
<br><b>Firefly Hive</b>, 1라운드, 시안 A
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
<td><sub>모델: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>모델: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>모델: <code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## 빠른 시작

에이전트를 쓴다면 [맨 위의 프롬프트](#assetcrew)를 붙여 넣으세요. 직접 설치하는 방법은 다음과 같습니다.

Node.js 22 이상과 pnpm이 필요합니다. macOS와 Linux를 지원합니다. Windows에서는 자동화 테스트는 통과하지만 아직 매일 써 본 사람이 없으므로 WSL을 쓰는 편이 안전합니다.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

<http://127.0.0.1:8790>에 접속하세요. 리뷰가 진행 중인 상태로 Lanternwood가 열립니다. 승인된 영웅들, 새 버전이 리뷰를 기다리는 걷기 사이클, 메모와 함께 돌려보낸 공격 애니메이션, 아직 대기 중인 사운드가 있습니다. 데모에는 키도 계정도 필요 없습니다.

![Lanternwood 데모에서 적의 콘셉트 시안을 리뷰하는 화면](docs/screenshots/review.webp)

## 에이전트에게 요청하기

설치가 끝나면 대부분의 작업은 한 문장이면 됩니다. 스튜디오 채팅에서 에셋을 멘션(`@`)해 말하거나, 에이전트 터미널에서 말하세요.

| 원하는 것 | 이렇게 말하세요 |
|---|---|
| 메모한 내용 처리 | `assetcrew redo`를 실행하고 항목마다 새 버전을 만들어 줘. 비용부터 알려 줘. |
| 새 캐릭터 | 등불을 던지는 이끼 골렘의 콘셉트 시안을 세 개 만들어 줘. |
| 애니메이션 | 승인된 콘셉트로 걷기 사이클을 만들어 줘. 발과 루프를 확인해 줘. |
| 리뷰 준비 | 내 리뷰를 기다리는 것을 모두 살펴보고 검사 결과를 추가한 다음, 무엇부터 열어야 할지 알려 줘. |
| 내 게임 가져오기 | /path/to/my-game을 AssetCrew로 가져와 줘. 파일은 하나도 옮기지 마. |
| 승인된 파일을 엔진에 넣기 | 승인된 애니메이션을 모두 Godot 스프라이트 시트로 art/에 내보내 줘. |

보고 승인하는 일은 여전히 여러분의 몫입니다. 모든 가이드는 붙여 넣어 쓸 수 있는 더 긴 프롬프트로 시작합니다.

## 가이드

아래 가이드는 영어로 되어 있습니다.

| 가이드 | 내용 |
|---|---|
| [시작하기](docs/guide/getting-started.md) | 설치, 화면 구성, 데모로 하는 첫 리뷰를 단계별로 |
| [에셋 리뷰](docs/guide/reviewing.md) | 시안, 버전, 비교, 오버레이, 검사, 메모, 사운드, 맵, UI |
| [에이전트와 채팅](docs/guide/chat.md) | CLI 설정, `@` 멘션과 예시, 권한 |
| [에이전트 터미널에서 작업](docs/guide/agent-workflow.md) | 스킬, `assetcrew redo`, 메모에서 새 버전까지의 반복 과정 |
| [에셋 생성](docs/guide/generating.md) | 콘셉트, 애니메이션, 사운드: 레시피, 키, 가격 |
| [내보내기](docs/guide/exporting.md) | 승인된 파일을 Phaser, PixiJS, Godot, Unity 또는 자체 스크립트로 |
| [내 게임 가져오기](docs/guide/your-game.md) | 새 게임, 또는 자체 폴더 구조가 있는 게임 |
| [설정과 도움말](docs/guide/settings-and-help.md) | 설정, 휴대폰 접속, 백업, 문제 해결 |

## 스튜디오에서 에이전트와 채팅하기

채팅 패널은 여러분의 컴퓨터에 있는 에이전트 CLI를 여러분의 계정으로 실행합니다. `@`를 입력하면 에셋이 경로, 리뷰 상태와 함께 에이전트에게 전달됩니다. 에셋에 남긴 리뷰 메모도 같이 전달됩니다.

설치된 CLI는 스튜디오가 알아서 찾습니다. **Settings → Chat agents**에서 CLI를 켜고 끄거나, 점검하거나, 실행 명령을 바꿀 수 있고, [Agent Client Protocol](https://agentclientprotocol.com)을 지원하는 다른 CLI도 추가할 수 있습니다.

| | 에이전트 |
|---|---|
| 실제 채팅으로 테스트함 | Claude Code, Codex, Antigravity, Grok, OpenCode |
| 목록에 있으나 아직 테스트하지 않음 | Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe, Amp |

Claude Code와 Codex에는 작은 어댑터가 필요하며, 설정 페이지에서 설치해 줍니다. [Paseo](https://paseo.sh)도 쓸 수 있으며 Claude(여러 계정 가능), Codex, Antigravity를 지원합니다. CLI를 여기에서 쓰기 전에 터미널에서 한 번 로그인해 두세요. 점검 결과 프로토콜을 지원하지 않는다고 나오면 CLI를 업데이트하세요.

다른 모드를 고르지 않으면 Claude Code, Antigravity, OpenCode 세션은 실행 전에 먼저 물어보는 모드로 시작합니다. Codex는 **Work in its folder**(자기 폴더 안에서 작업) 모드로 시작합니다. 그 폴더 안에서는 묻지 않고 작업합니다. 여러분의 게임을 포함해 폴더 밖에서 하는 작업은 차단되거나, 실행 전에 먼저 물어봅니다. 다른 CLI는 각자의 기본 모드로 시작합니다. 전체 접근 모드는 어떤 경우에도 제공하지 않습니다. 다만 CLI 자체 설정에 따라 묻지 않고 실행할 수도 있습니다.

설정 방법, 메시지 예시, 에이전트가 받는 내용은 [에이전트와 채팅](docs/guide/chat.md)에 있습니다.

## 에이전트 터미널에서 사용하기

파일을 어디에 두어야 하는지 에이전트에게 알려 주는 스킬을 설치하세요. 게임 저장소에서 아래 중 하나를 실행하면 됩니다.

스킬을 읽는 모든 에이전트:

```sh
npx skills add 2kages/assetcrew
```

스킬 여섯 개가 나열됩니다. 꼭 필요한 것은 `assetcrew`이고, 나머지는 에셋을 생성하거나 비교하거나 내보내는 스킬입니다. 꼭 필요한 스킬 하나만 설치하려면 `--skill assetcrew`를 붙이세요.

Claude Code의 플러그인 마켓플레이스에서 설치:

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

`assetcrew` 명령은 클론한 저장소에서 제공됩니다. AssetCrew 폴더에서 다음을 실행하세요.

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

`~/.local/bin`이 PATH에 없으면 `link-cli`가 알려 줍니다. `install-skill`은 `~/.claude/skills`와 `~/.agents/skills`에 링크를 만들며, `~/.claude` 또는 `~/.agents`가 있어야 합니다.

그런 다음 게임 저장소 안에서 실행하세요.

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

에이전트의 작업은 `assetcrew redo`에서 시작합니다. 에이전트는 수정할 때마다 새 라운드, 버전 또는 후보로 저장하며 기존 파일을 절대 덮어쓰지 않습니다. 그러면 해당 항목은 목록에서 빠지고 스튜디오에서 여러분의 리뷰를 기다립니다. 에이전트는 승인하지 않습니다.

맵과 3D 모델에는 아직 승인 기능이 없으므로 `assetcrew approved`에 나오지 않습니다.

[에이전트 터미널에서 작업](docs/guide/agent-workflow.md)에서 이 과정을 차례로 설명합니다. 에이전트용 전체 규칙은 [docs/sync.md](docs/sync.md)에, HTTP API는 [docs/contract.md](docs/contract.md)에 있습니다.

## 내 게임 가져오기

게임 저장소의 `asset-studio/` 아래에 에셋을 두면 별도 설정 없이 가져올 수 있습니다.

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

프로젝트 전환 메뉴에서 **Import game**을 선택하고 폴더를 고른 다음 **Check**(검사), **Import**(가져오기) 순으로 누르세요. 터미널에서 폴더를 검사하려면 다음을 실행하세요.

```sh
assetcrew import scan /path/to/my-game
```

폴더 구조가 다른 게임은 초안으로 추가되고, 에이전트가 여러분의 폴더를 스튜디오에 연결하는 매핑을 작성합니다. 파일은 옮기지 않습니다. 단계별 설명은 [내 게임 가져오기](docs/guide/your-game.md)에, 정확한 규칙은 [docs/import.md](docs/import.md)에 있습니다. [`examples/lanternwood`](examples/lanternwood)는 표준 폴더 구조의 완전한 예시입니다.

규모가 큰 게임도 카테고리, 기능, 태그로 정리되며, 새로 들어온 것은 Inbox에 모입니다. [docs/organize.md](docs/organize.md)를 참고하세요.

<img src="docs/screenshots/organize.webp" width="720" alt="카테고리와 기능별로 묶고 태그와 Inbox를 갖춘 게임 UI 파츠">

## 플러그인

플러그인은 에셋에 적용하는 도구, 에이전트 스킬, 또는 자체 파일 형식을 쓰는 게임용 어댑터를 추가합니다. 저장소에는 다음 플러그인이 들어 있습니다.

| 플러그인 | 추가되는 것 |
|---|---|
| [`concept-art`](plugins/concept-art/) | 스킬: 게임 스타일에 맞춘 콘셉트 라운드, 시안 다듬기, 턴어라운드 시트, 맵, UI 파츠 |
| [`game-audio`](plugins/game-audio/) | 스킬: 효과음 테이크, 음악 루프, 보이스 대사 |
| [`sprite-animation`](plugins/sprite-animation/) | 스킬: 캐릭터 이미지 한 장 또는 직접 준비한 클립을 배경이 투명한 프레임으로 변환. 발 미끄러짐, 루프 이음매, 크로마키 헤일로 검사 포함 |
| [`concept-match`](plugins/concept-match/) | 스킬: 애니메이션을 콘셉트와 비교. 차이점은 Approve 옆에 표시 |
| [`spritesheet`](plugins/spritesheet/) | 도구와 스킬: 프레임을 아틀라스와 데이터로 변환. Phaser 3, PixiJS, Godot 4, Unity 또는 단순 그리드용 |
| [`image-tools`](plugins/image-tools/) | 도구: WebP 변환, PNG 압축, 크기 조절, 여백 자르기 |

`concept-art`, `game-audio`, `sprite-animation`은 여러분의 키로 유료 API를 호출할 수 있습니다. 가격은 각 플러그인의 README에 있으며, `--dry-run`을 쓰면 요청을 보내지 않고 요청 내용과 예상 비용만 출력합니다.

도구는 **Tools** 페이지에서 실행하거나, 스튜디오가 실행 중일 때 터미널에서 실행하세요.

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

승인된 애니메이션을 한꺼번에 내보내려면 AssetCrew 폴더에서 다음을 실행하세요.

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

직접 만든 플러그인은 **Settings → Plugins → Add folder**(폴더 추가)로 추가하세요. 플러그인은 여러분의 사용자 권한으로 실행되므로 추가하기 전에 코드를 읽어 보세요. 작성 방법은 [docs/plugins.md](docs/plugins.md)에서 작은 파일 세 개로 시작해 설명합니다.

## 요구 사항

스튜디오 자체에는 표의 처음 두 항목만 필요합니다.

| | 필요한 곳 | 참고 |
|---|---|---|
| Node.js 22+ | 전체 | `spritesheet` 내보내기 스크립트는 22.18+ 필요 |
| pnpm 8+ | 전체 | 더 최신 버전의 pnpm은 `package.json`에 고정된 버전으로 전환됨 |
| Python 3.9+ | `concept-art`, `concept-match`, `game-audio`, `sprite-animation` | `concept-art`와 `game-audio`는 표준 라이브러리만 사용 |
| `numpy`, `pillow` | `sprite-animation`, `concept-match` | `python3 -m pip install numpy pillow`. `scipy`는 선택 사항 |
| ffmpeg | `game-audio`, `sprite-animation` | `brew install ffmpeg` 또는 `apt install ffmpeg` |
| pngquant | PNG 압축 도구 | 선택 사항 |
| `RUNWARE_API_KEY` | 이미지, 영상, 오디오 생성 | `concept-art`는 OpenAI와 Gemini 키도 지원하지만, 이 두 가지는 실제 호출로 테스트하지 않음 |
| 에이전트 CLI 또는 [Paseo](https://paseo.sh) | 채팅 패널 | 선택 사항 |

키는 환경 변수로 설정하거나 **Settings → Plugins**에 저장하세요.

## 설정

모든 변수는 선택 사항입니다. 아래는 자주 쓰는 변수이고, 전체 목록은 [설정과 도움말](docs/guide/settings-and-help.md)에 있습니다.

| 변수 | 기본값 | 용도 |
|---|---|---|
| `PORT` | `8790` | 스튜디오 포트. CLI도 이 값을 읽음 |
| `ASSETCREW_DATA` | `.data` | 리뷰 상태, 샌드박스, 캐시 |
| `ASSETCREW_PLUGIN_DIRS` | | 추가 플러그인 폴더. `PATH`와 같은 방식으로 구분 |
| `ASSETCREW_WEEK_BUDGET` | 제한 없음 | 지출과 비교해 보여 줄 주간 금액(USD). 생성 도구를 멈추지는 않음 |

지출은 게임 저장소에 있는 `costs*.jsonl` 파일의 합계입니다. 이 파일은 기본 제공되는 생성 플러그인이 기록합니다.

## 보안

서버는 `127.0.0.1`에 바인딩됩니다. 연결이 이 컴퓨터에서 왔고, `Host`가 localhost이며, 프록시 헤더가 없을 때 로컬 요청으로 취급합니다. 다른 웹사이트는 서버를 호출할 수 없습니다.

다른 기기에서 리뷰하려면 `~/.config/assetcrew/key`에 키를 넣고, 앞단에 `tailscale serve`나 Cloudflare 터널 같은 HTTP 프록시를 실행한 다음, `/?key=<key>`를 한 번 여세요. `ssh -R` 같은 원시 TCP 포워딩은 절대 쓰지 마세요. 원격 요청이 로컬 요청처럼 보이게 됩니다.

게임 파일, 플러그인, 에이전트의 보안과 취약점 신고 방법은 [SECURITY.md](SECURITY.md)에서 다룹니다.

## 작동 방식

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

- `apps/server`는 Node와 Hono로 만든 API입니다. `native` 어댑터, 리뷰 상태, 파일 제공, 채팅 브리지, 플러그인 로더를 담당합니다.
- `apps/web`은 React UI이며 영어와 베트남어를 지원합니다. 휴대폰에서도 작동합니다.
- `packages/`에는 CLI, 공유 타입, 플러그인 SDK가 있습니다.
- `skills/assetcrew`는 에이전트가 설치하는 스킬입니다.

엔티티 종류, 애니메이션 슬롯, 단계는 `project.yaml`에 데이터로 정의되므로 같은 스튜디오를 여러 종류의 게임에 쓸 수 있습니다.

데모를 처음 상태로 되돌리려면 `.data/lanternwood`를 삭제하고 다시 시작하세요.

## 기여하기

버그 제보, 플러그인, 풀 리퀘스트를 환영합니다. 개발 환경 설정과 변경 사항이 반영되는 과정은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다. AssetCrew로 자신의 게임을 리뷰하고 있다면 이슈 양식으로 [소개해 주세요](https://github.com/2kages/assetcrew/issues/new/choose).

## 라이선스

코드에는 [MIT 라이선스](LICENSE)가 적용됩니다. `examples/lanternwood`의 데모 에셋은 [CC0 1.0](examples/lanternwood/LICENSE)입니다. 쇼케이스의 네 게임은 이 저장소에 포함되지 않습니다. 게임 이름과 아트는 소유자의 것이며, 두 라이선스 중 어느 것도 적용되지 않습니다.
