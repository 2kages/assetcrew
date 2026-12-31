[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md)

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew, AI 에이전트가 만든 게임 아트, 애니메이션, 사운드를 리뷰하는 책상. 여우 궁수는 테두리가 둘린 채 승인되었고, 이끼 기사는 @로 멘션되었고, 그림자 늑대는 발이 미끄러진다는 메모와 함께 돌려보내졌다">
</p>

<p align="center">
  <b>에셋을 가리키고, 무엇을 바꿀지 에이전트에게 말하세요. 게임에는 직접 승인한 것만 넣으세요.</b><br>
  여러분과 Claude Code, Codex, Antigravity 또는 다른 에이전트 CLI가 함께 쓰는 로컬 웹 앱입니다. 무료 오픈 소스입니다.<br>
  데모에는 계정도 API 키도 필요 없습니다.
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>온라인 데모 써 보기</b></a> ·
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="#주요-기능">주요 기능</a> ·
  <a href="#같은-스튜디오에서-리뷰하는-네-가지-게임">게임</a> ·
  <a href="#에이전트에게-요청하기">요청 예시</a> ·
  <a href="#가이드">가이드</a> ·
  <a href="#알려진-제한-사항">알려진 제한 사항</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="늑대 걷기 애니메이션의 두 버전이 나란히 재생된다. 이어서 그 과정이 나온다. 채팅에서 걷기를 멘션해 문제점을 말하면 에이전트가 고치고, 새 버전이 이전 버전 옆에 올라와 승인된다">

<p align="center">
  실제 세션입니다. 보낸 메시지는 <i>"발이 미끄러져. 발을 하나하나 땅에 붙여 줘."</i> 하나입니다.<br>
  약 7분 30초 뒤에 새 버전이 올라왔습니다. 에이전트가 기존 프레임을 고쳤기 때문에 새로 생성한 것도, 든 비용도 없습니다.
</p>

<p align="center">
  저희 게임을 만들려고 개발한 도구입니다. <a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a>는 브라우저에서 바로 플레이할 수 있고,
  <b>Titan Blood</b>는 <a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a>와 <a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a>에서 받을 수 있습니다.<br>
  One Sword Sect와 Land of Twenty Shrines는 <a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>위시리스트에 등록</b></a>할 수 있습니다.
</p>

## 빠른 시작

**에이전트에게 맡기기.** 아래 내용을 Claude Code, Codex, Antigravity 등 명령을 실행할 수 있는 에이전트에 붙여 넣으세요. 여러분은 보고 승인하기만 하면 됩니다.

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

**직접 설치하기.** Node.js 22 이상과 pnpm이 필요합니다.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

<http://127.0.0.1:8790>에 접속하세요. 데모 게임 Lanternwood가 리뷰가 진행 중인 상태로 열립니다. 승인된 영웅들, 새 버전이 리뷰를 기다리는 걷기 사이클, 메모와 함께 돌려보낸 공격 애니메이션, 아직 대기 중인 사운드가 있습니다.

## 주요 기능

에이전트는 사람이 다 볼 수 없을 만큼 빠르게 게임 아트를 만듭니다. 하지만 판단은 여전히 사람의 몫입니다. 발이 미끄러지지 않는지, 이 보스가 이 게임에 어울리는지, 열 가지 버전 중 어느 것을 쓸지 정해야 합니다. 긴 채팅에서는 그 답이 위로 밀려 사라집니다. AssetCrew에서는 모든 버전이 한 페이지에 모이고, 그 옆에 채팅이 있으며, 메모와 승인 기록은 에셋에 그대로 남습니다.

### 채팅에서 에셋을 하나 또는 여러 개 멘션하기

콘셉트, 애니메이션, 사운드, 맵, UI 파츠 어디에서든 `@`를 누르세요. 에이전트는 파일 경로, 리뷰 상태, 여러분의 메모를 받고, 이미지가 있으면 이미지도 받습니다. 두 개를 멘션하고 둘 다 필요한 작업을 시킬 수도 있습니다.

<img src="docs/screenshots/chat.webp" width="100%" alt="그림자 늑대를 탄 여우 궁수를 에이전트가 그린 시안 두 개. 하나는 승인되었고, 이어지는 메시지에서 에셋 두 개를 멘션하고 있다">

<p align="center"><i>"Fennick이 Thornhound를 탄 모습을 그려 줘. 시안 2개."</i> 메시지 하나로 이미지 두 장, 2분 10초, $0.14. <a href="docs/guide/chat.md">채팅 사용법</a></p>

### 움직임에서 잘못된 곳 찾기

4분의 1 속도로 재생하고, 프레임을 하나씩 넘기고, 앞뒤 프레임을 잔상으로 겹쳐 보세요. 선은 발이 닿아야 할 위치를 나타냅니다. 도구가 측정한 결과는 Approve 버튼 옆에 표시될 뿐, 여러분 대신 결정하지 않습니다.

<img src="docs/media/clip-player.webp" width="100%" alt="4분의 1 속도로 늦춘 걷기 사이클. 이전 프레임은 빨간색, 다음 프레임은 청록색으로 겹쳐 보이고, 이어서 발밑에 선이 표시된다">

### 콘셉트 위에 겹쳐 보기

두 버전을 같은 타이밍으로 나란히 재생하거나, 겹치거나, 번갈아 깜박이게 할 수 있습니다. 콘셉트와도 똑같이 비교해서 작업 중에 디자인에서 무엇이 빠졌는지 확인하세요.

<img src="docs/media/clip-overlay.webp" width="100%" alt="대기 애니메이션을 콘셉트 옆에 놓고, 그 위에 겹친 다음, 둘을 번갈아 보여 주는 모습">

<p align="center"><a href="docs/guide/reviewing.md">확인할 수 있는 모든 것과 그 방법</a></p>

### 내 맵 위에 세워 보기

체커보드 배경에서는 괜찮아 보이던 캐릭터가 실제 장면에서는 묻혀 버릴 수 있습니다. 게임의 맵 위에 올려 원하는 자리로 끌어다 놓고, 크기를 맞추고, 옆에 캐릭터를 하나 더 세워 보세요.

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="그림으로 그린 맵의 숲길을 따라 여우 궁수를 끌어 옮긴 다음, 그 근처에 그림자 늑대를 놓는 모습">

### 돌려보내거나 게임에 넣기

메모는 버전 하나를 승인할 때까지 에셋에 남습니다. `assetcrew redo`를 쓰면 어떤 에이전트에게든 그 메모가 전달되고, 새 버전은 돌려보낸 버전 옆에 올라옵니다. `assetcrew approved`는 임포트 스크립트가 쓸 수 있도록 승인된 파일을 나열합니다. 에이전트에게는 절대 승인하지 말라고 지시합니다. 승인 버튼을 누르는 것은 여러분의 몫입니다.

### 게임 에셋용 스킬로 시작하기

저장소에 함께 들어 있으며, 채팅과 에이전트 터미널 양쪽에서 쓸 수 있습니다.

| 스킬 | 결과물 | 비용 |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | 게임 스타일에 맞춘 캐릭터, 적, 소품, 맵, UI 파츠를 시안 A, B, C로 | 이미지 한 장에 1센트 미만에서 약 $0.07까지. 다른 도구로 만든 이미지를 쓰면 [무료](docs/guide/generating.md#no-api-key) |
| [`sprite-animation`](plugins/sprite-animation/) | 캐릭터 이미지 한 장으로 배경이 투명한 대기, 걷기, 공격 프레임 제작. 발 미끄러짐, 루프 이음매, 크로마키 헤일로(테두리에 남은 배경색) 검사 포함 | 클립 하나에 약 $0.08~$0.40. 직접 준비한 클립을 쓰면 무료 |
| [`game-audio`](plugins/game-audio/) | 효과음 테이크, 음악 루프, 보이스 대사 | 유료 API. 직접 녹음한 파일을 쓰면 무료 |
| [`concept-match`](plugins/concept-match/) | 애니메이션에서 유지되거나 바뀌거나 빠진 디자인 디테일 목록 | 여러분의 에이전트를 사용 |
| [`spritesheet`](plugins/spritesheet/) | Phaser, PixiJS, Godot, Unity용 아틀라스와 데이터 | 무료, 로컬 실행 |
| [`image-tools`](plugins/image-tools/) | WebP 변환, PNG 압축, 크기 조절, 여백 자르기 | 무료, 로컬 실행 |

유료 호출에는 여러분의 키를 사용하며, `--dry-run`을 쓰면 요청 내용과 예상 비용을 먼저 보여 줍니다. 이미 다른 생성 도구를 쓰고 있다면 프롬프트 하나로 [그 결과물을 가져와](docs/guide/generating.md#bring-output-from-another-generator) 리뷰할 수 있습니다.

### 전체 과정을 소리와 함께 보기

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49초 분량의 실제 Claude Code 세션입니다. 입력하는 장면은 빠르게 돌렸고 기다리는 시간은 잘라 냈습니다. 음악은 데모 게임의 테마곡입니다. <a href="docs/media/assetcrew.mp4">영상 파일</a></p>

## 같은 스튜디오에서 리뷰하는 네 가지 게임

타워 디펜스, 픽셀 아트 덱빌딩 게임, 슬롯머신 로그라이트, 3D 액션 RPG입니다. 모두 여기에서 리뷰합니다.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines, One Sword Sect를 차례로 열어 각각 두 버전을 비교하거나 3D 클립을 재생하는 모습"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="리뷰 상태와 함께 카드로 표시된 Titan Blood의 보스들"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>: 캐릭터, 타워, 이펙트 83개</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="등장 위치별로 묶은 Overcleave의 픽셀 아트 적들"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>: 등장 위치별로 묶은 적</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="카드로 표시된 Land of Twenty Shrines의 유닛들"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>: 게임에 원래 있던 폴더에서 읽어 온 유닛</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="콘셉트, 모델, 애니메이션 단계가 있는 One Sword Sect의 캐릭터"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>: 콘셉트, 3D 모델, 클립을 한 페이지에</td>
</tr>
</table>

더 많은 이미지와 클립은 [쇼케이스](docs/showcase.md)에 있습니다. 이 게임들은 [2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme)가 만듭니다.

## 데모의 결과물 세 가지

`concept-art`와 `gemini-nano-banana-2.1` 모델로 만들었습니다. 아래 텍스트는 각 프롬프트에서 대상을 묘사하는 부분으로, 이미지 옆에 있는 `round.json`에서 그대로 옮긴 것입니다. 실제로는 그 앞에 게임 공통 스타일 프롬프트가 붙습니다.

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
</table>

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

## 에이전트 터미널에서 사용하기

게임 저장소에서 아래 중 하나를 실행하세요. 파일을 어디에 두어야 하는지 에이전트에게 알려 주는 스킬이 설치됩니다.

```sh
npx skills add 2kages/assetcrew                 # 스킬을 읽는 모든 에이전트
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

`assetcrew` 명령은 클론한 저장소에서 제공됩니다. 그 폴더에서 `pnpm run link-cli`를 한 번 실행하세요. 그런 다음 게임 저장소 안에서 실행하세요.

```sh
assetcrew redo              # 돌려보낸 항목과 메모, 해당 파일
assetcrew approved          # 게임에 넣어도 되는 파일. --json을 붙이면 절대 경로로 출력
```

수정한 결과는 매번 새 라운드나 버전으로 저장되며 기존 파일을 절대 덮어쓰지 않습니다. [에이전트 터미널에서 작업](docs/guide/agent-workflow.md)에서 이 과정을 차례로 설명합니다.

## 내 게임 가져오기

프로젝트 전환 메뉴에서 **Import game**을 선택하고 폴더를 고르세요. 에셋을 `asset-studio/` 아래에 두는 게임은 별도 설정이 필요 없습니다. 폴더 구조가 다르면 에이전트가 매핑을 작성하며, 파일은 옮기지 않습니다. 단계별 설명과 표준 폴더 구조는 [내 게임 가져오기](docs/guide/your-game.md)에 있고, [`examples/lanternwood`](examples/lanternwood)는 완전한 예시입니다.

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

스튜디오는 여러분의 컴퓨터에서 실행되고, `127.0.0.1`에서만 응답하며, 리뷰 상태를 자체 폴더에 보관합니다. 게임에 새로 생기는 파일은 스튜디오가 아니라 에이전트가 만든 것입니다. 채팅이나 온라인 API를 호출하는 생성 도구를 쓰지 않는 한 아무것도 업로드되지 않습니다.

참고 문서: [설정, 키, 환경 변수](docs/guide/settings-and-help.md) · [스킬에 필요한 것](docs/guide/generating.md#before-you-start) · [플러그인 작성](docs/plugins.md) · [에이전트용 규칙](docs/sync.md) · [HTTP API](docs/contract.md) · [보안](SECURITY.md)

## 알려진 제한 사항

- **채팅 에이전트.** 실제 채팅으로 테스트함: Claude Code, Codex, Antigravity, Grok, OpenCode. 목록에 있으나 아직 테스트하지 않음: Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe, Amp.
- **생성 도구.** 실제 호출로 테스트한 것은 Runware뿐입니다. `concept-art`는 OpenAI와 Gemini 키도 지원하지만 실제 호출로 테스트하지는 않았습니다.
- **Windows.** 자동화 테스트는 통과하지만 아직 매일 써 본 사람이 없습니다. WSL을 쓰는 편이 안전합니다.
- **맵**은 현재 파일 하나만 있고 비교할 버전이 없습니다. **3D 모델**에는 아직 승인 기능이 없습니다.
- **검사는 측정할 뿐, 판단하지 않습니다.** 얼굴, 손, 움직임은 직접 확인하세요.

## 기여하기

버그 제보, 플러그인, 풀 리퀘스트를 환영합니다. 개발 환경 설정과 변경 사항이 반영되는 과정은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다. AssetCrew로 자신의 게임을 리뷰하고 있다면 이슈 양식으로 [소개해 주세요](https://github.com/2kages/assetcrew/issues/new/choose).

## 라이선스

코드에는 [MIT 라이선스](LICENSE)가 적용됩니다. `examples/lanternwood`의 데모 에셋은 [CC0 1.0](examples/lanternwood/LICENSE)입니다. 쇼케이스의 네 게임은 이 저장소에 포함되지 않습니다. 게임 이름과 아트는 소유자의 것이며, 두 라이선스 중 어느 것도 적용되지 않습니다.
