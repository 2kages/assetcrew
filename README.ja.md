# AssetCrew

[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md)

アセットを指定し、直したい点をエージェントに伝える。ゲームに入れるのは、自分が承認したものだけ。

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="チャットで歩行サイクルをメンションして問題点を伝えると、エージェントが修正し、新しいバージョンを比較して承認する。続いて2体のキャラクターをまとめてメンションすると、一方がもう一方に乗った絵をエージェントが描く"></a>

[オンラインデモを試す](https://assetcrew.2kages.com/)（変更内容はブラウザ内にだけ残ります）か、[クイックスタート](#クイックスタート)に進むか、[ガイド](docs/README.md)をお読みください。

> [!TIP]
> **いちばん早いのは、エージェントにセットアップを任せる方法です。** 次の文をClaude Code、Codex、Antigravityなど、コマンドを実行できるエージェントに貼り付けてください。あなたがするのは、見て承認することだけです。

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

エージェントがゲームアートを作る速さに、人の確認は追いつきません。それでも良し悪しの判断には人が必要です。足が滑っていないか。このボスはこのゲームに合っているか。10個のバージョンのうち、どれが正解か。長いチャットではその答えが流れてしまい、1週間後にはどのファイルを承認したのか誰にも分からなくなります。

AssetCrewは、あなたとエージェントが同じアセットを扱うためのローカルWebアプリです。すべてのバージョンが1つのページに並び、その横でClaude Code、Codex、AntigravityなどのエージェントCLIとチャットできます。メモ、選択、承認はアセットに残ります。

## できること

**チャットでアセットをメンションできます。複数でもかまいません。** コンセプト、アニメーション、サウンド、マップ、UIパーツのどれでも、`@`を押せばメンションできます。エージェントには、ファイルパス、レビュー状態、あなたのメモ、そして画像があればその画像が渡ります。コンセプト案とアニメーションでは、あなたが見ていたバージョンそのものも伝わります。2つメンションして、両方が必要な依頼もできます。たとえば「FennickがThornhoundに乗っている絵を描いて」。パスを貼る必要も、「昨日の2番目のやつ」と説明する必要もありません。

<img src="docs/screenshots/chat.webp" width="100%" alt="影の狼に乗るキツネの弓使いをエージェントが描いた2つの案。片方は承認済みで、続くメッセージでは2つのアセットをメンションしている">

**人にしか判断できないことをレビューできます。** アニメーションの2つのバージョンを、同じタイミングで並べて再生できます。アニメーションをコンセプトに重ねたり、両者を交互に表示したりすれば、デザインから何が失われたかが分かります。コンセプト案どうしはもちろん、描き直した案と差し戻した案も並べて見られます。サウンドのテイクは順に聴き比べられます。絵が途中で切れているフレームなど、ツールの測定結果はApprove（承認）ボタンの横に表示されますが、ツールが代わりに判断することはありません。確認したら、承認するか、メモを付けて差し戻します。メモは、いずれかのバージョンを承認するまでアセットに残ります。`assetcrew redo`を使えばどのエージェントにもメモを渡せ、新しいバージョンは差し戻したものの隣に並びます。

<img src="docs/media/clip-overlay.webp" width="100%" alt="待機アニメーションをコンセプトと並べ、次に重ね、最後に交互に表示している様子">

**ゲームアセット向けのスキルとツールをすぐに使えます。** どれもリポジトリに同梱されています。一度[スキルをインストール](#エージェントのターミナルから使う)すれば、エージェントがチャットでもターミナルでも使えるようになります。

- [`concept-art`](plugins/concept-art/)：キャラクター、敵、小物、マップ、UIパーツをゲームの画風で生成。A・B・Cの案とターンアラウンドシートに対応
- [`sprite-animation`](plugins/sprite-animation/)：1枚のキャラクター画像から、背景が透明な待機・歩行・攻撃のフレームを生成。足元のずれ、ループのつなぎ目、キー抜き後の縁の色残りをチェック
- [`game-audio`](plugins/game-audio/)：効果音のテイク、音楽ループ、ボイス
- [`concept-match`](plugins/concept-match/)：デザインのどの要素がアニメーションで保たれ、変わり、失われたかをエージェントが一覧化
- [`spritesheet`](plugins/spritesheet/)：Phaser、PixiJS、Godot、Unity向けのアトラスとデータ
- [`image-tools`](plugins/image-tools/)：WebP変換、PNG圧縮、リサイズ、トリミング

`concept-art`、`sprite-animation`、`game-audio`は、あなた自身のキーで有料APIを呼び出して生成します。費用は、コンセプト画像が1枚1セント未満から約$0.07、短いアニメーションクリップが約$0.08～$0.40です。ほかは無料で、ローカルで動きます。`concept-match`はお使いのエージェントを利用します。

**承認済みのファイルだけをゲームに入れられます。** `assetcrew approved`は、インポートスクリプト向けに承認済みファイルを一覧表示します。`export-approved`は、承認済みのアニメーションだけをスプライトシートにまとめます。エージェントには、決して承認しないよう指示してあります。承認ボタンを押すのはあなたです。

スタジオは手元のマシンで動き、アカウントは要りません。ゲームのリポジトリに新しいファイルを作るのはエージェントで、スタジオではありません。スタジオはレビュー状態をスタジオ専用のフォルダーに保存します。チャットか、オンラインAPIを呼び出す生成ツールを使わない限り、何もアップロードされません。エージェントCLIがない場合、チャットは空のままですが、ほかの機能は使えます。

## 1つのスタジオで扱う4つのゲーム

タワーディフェンス、ピクセルアートのデッキ構築ゲーム、スロットマシン型ローグライト、3DアクションRPG。どれも開発中で、すべてここでレビューしています。

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood、Overcleave、Land of Twenty Shrines、One Sword Sectを順に開き、それぞれ2つのバージョンの比較か3Dクリップの再生を見せている"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="レビュー状態付きのカードで並ぶTitan Bloodのボス"><br><b>Titan Blood</b>：キャラクター、タワー、エフェクトを合わせて83点</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="出現場所ごとにまとめたOvercleaveのピクセルアートの敵"><br><b>Overcleave</b>：出現場所ごとにまとめた敵</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="カードで並ぶLand of Twenty Shrinesのユニット"><br><b>Land of Twenty Shrines</b>：ゲームに元からあるフォルダーから読み込んだユニット</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="コンセプト、モデル、アニメーションの各段階が並ぶOne Sword Sectのキャラクター"><br><b>One Sword Sect</b>：コンセプト、3Dモデル、クリップを1ページに表示</td>
</tr>
</table>

ほかの画像とクリップは[ショーケース](docs/showcase.md)にあります。これらのゲームは2kagesが制作しています。プレイやウィッシュリスト登録は[2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme)からどうぞ。

## デモの生成結果3点

デモゲームのLanternwoodは、AIツールで制作しました。以下の各プロンプトは題材を表す部分で、画像と同じフォルダーにある`round.json`からそのまま写したものです。実際には、この前にゲーム共通の画風プロンプトが付き、案ごとに固有の1行が加わります。

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="紅葉のマントをまとい、カバノキの弓の先にランタンを下げたキツネの弓使い">
<br><b>Fennick</b>、ラウンド1、B案
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="大きく広がった角に火の消えたランタンをいくつも下げた、生きた影の雄鹿">
<br><b>The Hollow Stag</b>、ラウンド1、A案
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="丸窓が光り、周りをホタルが飛ぶ、空洞の切り株のタワー">
<br><b>Firefly Hive</b>、ラウンド1、A案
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
<td><sub>モデル：<code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>モデル：<code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>モデル：<code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## クイックスタート

エージェントに任せる場合は、[冒頭のプロンプト](#assetcrew)を貼り付けてください。手動の手順は以下のとおりです。

Node.js 22以降とpnpmが必要です。macOSとLinuxに対応しています。Windowsでは自動テストは通っていますが、日常的に使った人はまだいないため、WSLを使うのが安全です。

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

<http://127.0.0.1:8790>を開いてください。レビュー途中の状態でLanternwoodが開きます。承認済みのヒーロー、新しいバージョンが確認を待っている歩行サイクル、メモ付きで差し戻された攻撃アニメーション、レビュー待ちのサウンドが入っています。デモにはキーもアカウントも要りません。

![Lanternwoodデモで敵のコンセプト案をレビューしている画面](docs/screenshots/review.webp)

## エージェントに頼む

セットアップが済めば、作業のほとんどは一言で頼めます。スタジオのチャットでアセットをメンションして（`@`）伝えるか、エージェントのターミナルで伝えてください。

| やりたいこと | 伝え方 |
|---|---|
| メモへの対応 | `assetcrew redo`を実行して、項目ごとに新しいバージョンを作って。先に費用を教えて。 |
| 新しいキャラクター | ランタンを投げる苔のゴーレムのコンセプト案を3つ作って。 |
| アニメーション | 承認済みのコンセプトから歩行サイクルを作って。足元とループを確認して。 |
| レビューの準備 | 私の確認待ちのものをすべて見て、気になる点をチェック項目に追加して、最初に何を開けばいいか教えて。 |
| 自分のゲームの取り込み | /path/to/my-gameをAssetCrewに取り込んで。ファイルは一切移動しないで。 |
| 承認済みファイルをエンジンへ | 承認済みのアニメーションをすべてGodotのスプライトシートとしてart/に書き出して。 |

見て承認するのは、これまでどおりあなたの役目です。どのガイドも、貼り付けて使える長めのプロンプトから始まります。

## ガイド

リンク先のガイドは英語です。

| ガイド | 内容 |
|---|---|
| [はじめに](docs/guide/getting-started.md) | インストール、画面の説明、デモで行う最初のレビューの手順 |
| [アセットのレビュー](docs/guide/reviewing.md) | 案、バージョン、比較、重ね合わせ、チェック、メモ、サウンド、マップ、UI |
| [エージェントとのチャット](docs/guide/chat.md) | CLIのセットアップ、`@`メンションと例、権限 |
| [エージェントのターミナルでの作業](docs/guide/agent-workflow.md) | スキル、`assetcrew redo`、メモから新しいバージョンまでの流れ |
| [アセットの生成](docs/guide/generating.md) | コンセプト、アニメーション、サウンドのレシピ、キー、料金 |
| [書き出し](docs/guide/exporting.md) | 承認済みファイルをPhaser、PixiJS、Godot、Unity、自作スクリプトへ |
| [自分のゲームの取り込み](docs/guide/your-game.md) | 新規のゲーム、または独自のフォルダー構成のゲーム |
| [設定とヘルプ](docs/guide/settings-and-help.md) | 設定、スマートフォンからのアクセス、バックアップ、トラブルシューティング |

## スタジオでエージェントとチャットする

チャットパネルは、お使いのコンピューターにあるエージェントCLIを、あなた自身のアカウントで動かします。`@`を入力すると、アセットをパスとレビュー状態付きでエージェントに渡せます。アセットに付けたレビューのメモも一緒に渡ります。

インストール済みのCLIはスタジオが自動で見つけます。**Settings → Chat agents**では、CLIのオン・オフ、動作チェック、コマンドの変更ができ、[Agent Client Protocol](https://agentclientprotocol.com)に対応したほかのCLIも追加できます。

| | エージェント |
|---|---|
| 実際のチャットでテスト済み | Claude Code、Codex、Antigravity、Grok、OpenCode |
| 一覧にあるが未テスト | Gemini、Cursor、Copilot、Qwen、Kimi、Goose、Kiro、Factory Droid、Auggie、Cline、Mistral Vibe、Amp |

Claude CodeとCodexには小さなアダプターが必要で、設定ページからインストールできます。[Paseo](https://paseo.sh)も、Claude（複数アカウント可）、Codex、Antigravityで使えます。CLIは、ここで使う前に一度ターミナルでサインインしておいてください。チェックでプロトコル非対応と出た場合は、CLIを更新してください。

別のモードを選ばない限り、Claude Code、Antigravity、OpenCodeのセッションは、操作の前に確認を求めるモードで始まります。Codexは**Work in its folder**（割り当てられたフォルダー内で作業）で始まります。このモードでは、そのフォルダー内なら確認なしで作業し、フォルダーの外（あなたのゲームも含みます）への操作は、ブロックされるか、先に確認を求められます。ほかのCLIは、それぞれのデフォルトモードで始まります。フルアクセスのモードは選択肢に出ません。ただし、CLI側の設定によっては、確認なしで操作することがあります。

セットアップ、メッセージの例、エージェントに渡る内容は[エージェントとのチャット](docs/guide/chat.md)にあります。

## エージェントのターミナルから使う

ファイルの置き場所をエージェントに教えるスキルをインストールします。ゲームのリポジトリで、次のどちらかを実行してください。

スキルを読み込めるエージェント全般：

```sh
npx skills add 2kages/assetcrew
```

6つのスキルが表示されます。必須なのは`assetcrew`だけで、残りはアセットの生成、比較、書き出し用です。必須のスキルだけをインストールするには、`--skill assetcrew`を付けてください。

Claude Codeのプラグインマーケットプレイスから：

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

`assetcrew`コマンドは、クローンしたリポジトリに入っています。AssetCrewのフォルダーで次を実行してください。

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

`~/.local/bin`がPATHに入っていない場合は、`link-cli`が知らせます。`install-skill`は`~/.claude/skills`と`~/.agents/skills`にリンクを作成します。`~/.claude`か`~/.agents`のどちらかが存在している必要があります。

続いて、ゲームのリポジトリ内で実行します。

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

エージェントの作業は`assetcrew redo`から始まります。修正は毎回、新しいラウンド、バージョン、候補として書き出し、古いファイルを上書きすることはありません。書き出した項目は一覧から外れ、スタジオであなたの確認を待ちます。エージェントは承認しません。

マップと3Dモデルにはまだ承認機能がないため、`assetcrew approved`の一覧には出ません。

一連の流れは[エージェントのターミナルでの作業](docs/guide/agent-workflow.md)で説明しています。エージェント向けの全ルールは[docs/sync.md](docs/sync.md)、HTTP APIは[docs/contract.md](docs/contract.md)にあります。

## 自分のゲームを取り込む

ゲームのリポジトリの`asset-studio/`以下にアセットを置けば、設定なしでインポートできます。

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

プロジェクト切り替えメニューで**Import game**（ゲームをインポート）を選び、フォルダーを指定してから、**Check**（確認）、**Import**（インポート）の順に進みます。ターミナルからフォルダーを確認するには、次を実行します。

```sh
assetcrew import scan /path/to/my-game
```

別の構成のゲームは下書きとして追加され、あなたのフォルダーとスタジオの対応付けをエージェントが書きます。ファイルは移動されません。各手順は[自分のゲームの取り込み](docs/guide/your-game.md)、正確なルールは[docs/import.md](docs/import.md)にあります。[`examples/lanternwood`](examples/lanternwood)は標準構成の完全な例です。

大規模なゲームも、カテゴリ、機能、タグで整理でき、新しいものはInbox（受信箱）に入ります。詳しくは[docs/organize.md](docs/organize.md)をご覧ください。

<img src="docs/screenshots/organize.webp" width="720" alt="カテゴリと機能ごとにまとめたゲームUIパーツ。タグとInboxも表示されている">

## プラグイン

プラグインで追加できるのは、アセットに対して実行するツール、エージェント用のスキル、独自ファイル形式のゲームに対応するアダプターです。次のプラグインがリポジトリに同梱されています。

| プラグイン | 追加される機能 |
|---|---|
| [`concept-art`](plugins/concept-art/) | スキル：ゲームの画風に沿ったコンセプトのラウンド、案のブラッシュアップ、ターンアラウンドシート、マップ、UIパーツ |
| [`game-audio`](plugins/game-audio/) | スキル：効果音のテイク、音楽ループ、ボイス |
| [`sprite-animation`](plugins/sprite-animation/) | スキル：1枚のキャラクター画像または手持ちのクリップを透明背景のフレームに変換。足元のずれ、ループのつなぎ目、キー抜き後の縁の色残りをチェック |
| [`concept-match`](plugins/concept-match/) | スキル：アニメーションをコンセプトと比較。違いをApproveの横に表示 |
| [`spritesheet`](plugins/spritesheet/) | ツールとスキル：フレームをアトラスに変換。Phaser 3、PixiJS、Godot 4、Unity用のデータまたは単純なグリッドに対応 |
| [`image-tools`](plugins/image-tools/) | ツール：WebP変換、PNG圧縮、リサイズ、トリミング |

`concept-art`、`game-audio`、`sprite-animation`は、あなたのキーで有料APIを呼び出すことがあります。料金は各プラグインのREADMEに載っています。`--dry-run`を付けると、リクエストを送信せずに、その内容と見積もりを表示します。

ツールは**Tools**ページから実行できます。スタジオの起動中なら、ターミナルからも実行できます。

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

承認済みのアニメーションをまとめて書き出すには、AssetCrewのフォルダーで次を実行します。

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

自分のプラグインは**Settings → Plugins → Add folder**から追加します。プラグインはあなたのユーザー権限で動くため、追加する前に中身を読んでください。書き方は[docs/plugins.md](docs/plugins.md)で、3つの小さなファイルから順に説明しています。

## 必要なもの

スタジオ本体に必要なのは最初の2行だけです。

| | 用途 | 備考 |
|---|---|---|
| Node.js 22+ | すべて | `spritesheet`の書き出しスクリプトには22.18+が必要 |
| pnpm 8+ | すべて | より新しいpnpmは`package.json`で固定されたバージョンに切り替わる |
| Python 3.9+ | `concept-art`、`concept-match`、`game-audio`、`sprite-animation` | `concept-art`と`game-audio`は標準ライブラリのみ使用 |
| `numpy`、`pillow` | `sprite-animation`、`concept-match` | `python3 -m pip install numpy pillow`。`scipy`は任意 |
| ffmpeg | `game-audio`、`sprite-animation` | `brew install ffmpeg`または`apt install ffmpeg` |
| pngquant | PNG圧縮ツール | 任意 |
| `RUNWARE_API_KEY` | 画像、動画、オーディオの生成 | `concept-art`ではOpenAIとGeminiのキーも使えるが、この2つは実際のAPIでは未テスト |
| エージェントCLIまたは[Paseo](https://paseo.sh) | チャットパネル | 任意 |

キーは環境変数に設定するか、**Settings → Plugins**で保存してください。

## 設定

変数はすべて任意です。ここではよく使うものを挙げます。全変数の一覧は[設定とヘルプ](docs/guide/settings-and-help.md)にあります。

| 変数 | デフォルト | 用途 |
|---|---|---|
| `PORT` | `8790` | スタジオのポート。CLIもこの値を参照 |
| `ASSETCREW_DATA` | `.data` | レビュー状態、サンドボックス、キャッシュ |
| `ASSETCREW_PLUGIN_DIRS` | | 追加のプラグインフォルダー。区切り方は`PATH`と同じ |
| `ASSETCREW_WEEK_BUDGET` | 上限なし | 支出と比較表示する週あたりの金額（USD）。生成ツールを止める機能はない |

支出は、ゲームのリポジトリにある`costs*.jsonl`ファイルの合計です。同梱の生成プラグインがこれらのファイルに書き込みます。

## セキュリティ

サーバーは`127.0.0.1`にバインドします。リクエストをローカルとみなすのは、接続元がこのコンピューターで、`Host`がlocalhostで、プロキシのヘッダーがない場合です。ほかのWebサイトからは呼び出せません。

別のデバイスからレビューするには、`~/.config/assetcrew/key`にキーを置き、`tailscale serve`やCloudflareトンネルなどのHTTPプロキシを前段で動かし、`/?key=<key>`を一度開いてください。`ssh -R`のような生のTCP転送は絶対に使わないでください。リモートのリクエストがローカルに見えてしまいます。

ゲームファイル、プラグイン、エージェントの扱いと脆弱性の報告方法は[SECURITY.md](SECURITY.md)にあります。

## 仕組み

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

- `apps/server`はNodeとHonoのAPIです。`native`アダプター、レビュー状態、ファイル配信、チャットブリッジ、プラグインローダーを含みます。
- `apps/web`はReact製のUIで、英語とベトナム語に対応しています。スマートフォンでも動きます。
- `packages/`には、CLI、共有の型、プラグインSDKがあります。
- `skills/assetcrew`は、エージェントがインストールするスキルです。

エンティティの種類、アニメーションスロット、制作段階は`project.yaml`のデータなので、同じスタジオをさまざまな種類のゲームに使えます。

デモを最初の状態に戻すには、`.data/lanternwood`を削除して再起動してください。

## コントリビュート

バグ報告、プラグイン、プルリクエストを歓迎します。セットアップと、変更が取り込まれるまでの流れは[CONTRIBUTING.md](CONTRIBUTING.md)にあります。AssetCrewで自分のゲームをレビューしている方は、専用のissueフォームから[紹介できます](https://github.com/2kages/assetcrew/issues/new/choose)。

## ライセンス

コードは[MITライセンス](LICENSE)です。`examples/lanternwood`のデモアセットは[CC0 1.0](examples/lanternwood/LICENSE)です。ショーケースの4つのゲームはこのリポジトリに含まれません。名称とアートは権利者に帰属し、どちらのライセンスの対象でもありません。
