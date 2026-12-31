[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md)

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew。AIエージェントが作ったゲームのアート、アニメーション、サウンドをレビューする場所。キツネの弓使いは枠で囲まれて承認済み、苔の騎士は@でメンションされ、影の狼は「足が滑っている」というメモ付きで差し戻されている">
</p>

<p align="center">
  <b>アセットを指定し、直したい点をエージェントに伝える。ゲームに入れるのは、自分が承認したものだけ。</b><br>
  Claude Code、Codex、AntigravityなどのエージェントCLIと一緒に使うローカルWebアプリです。無料のオープンソースです。<br>
  デモにはアカウントもAPIキーも要りません。
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>オンラインデモを試す</b></a> ·
  <a href="#クイックスタート">クイックスタート</a> ·
  <a href="#できること">できること</a> ·
  <a href="#1つのスタジオで扱う4つのゲーム">ゲーム</a> ·
  <a href="#エージェントに頼む">頼み方</a> ·
  <a href="#ガイド">ガイド</a> ·
  <a href="#既知の制限">既知の制限</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="狼の歩行アニメーションの2つのバージョンを並べて再生している。続いてそこに至る流れ：チャットで歩行をメンションして問題点を伝えると、エージェントが修正し、新しいバージョンが古いものの隣に並び、承認される">

<p align="center">
  実際のセッションです。送ったメッセージは<i>「足が滑ってる。一歩ずつしっかり接地させて。」</i>の1通だけ。<br>
  約7分半後に新しいバージョンができました。エージェントは手元のフレームを直したので、新たな生成も費用も発生していません。
</p>

<p align="center">
  もともと自分たちのゲームのために作ったツールです。<a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a>はブラウザで遊べます。<br>
  <b>Titan Blood</b>は<a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a>と<a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a>で配信中です。<br>
  One Sword SectとLand of Twenty Shrinesは<a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>ウィッシュリストに登録</b></a>できます。
</p>

## クイックスタート

**エージェントに任せる場合。** 次の文をClaude Code、Codex、Antigravityなど、コマンドを実行できるエージェントに貼り付けてください。あなたがするのは、見て承認することだけです。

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

**手動の場合。** Node.js 22以降とpnpmが必要です。

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

<http://127.0.0.1:8790>を開いてください。デモゲームのLanternwoodが、レビュー途中の状態で開きます。承認済みのヒーロー、新しいバージョンが確認を待っている歩行サイクル、メモ付きで差し戻された攻撃アニメーション、レビュー待ちのサウンドが入っています。

## できること

エージェントがゲームアートを作る速さに、人の確認は追いつきません。それでも良し悪しの判断には人が必要です。足が滑っていないか。このボスはこのゲームに合っているか。10個のバージョンのうち、どれが正解か。長いチャットではその答えが流れてしまいます。AssetCrewでは、すべてのバージョンが1つのページに並び、その横にチャットがあり、メモと承認はアセットに残ります。

### チャットでアセットをメンションする（複数でも可）

コンセプト、アニメーション、サウンド、マップ、UIパーツのどれでも、`@`を押せばメンションできます。エージェントには、ファイルパス、レビュー状態、あなたのメモ、そして画像があればその画像が渡ります。2つメンションして、両方が必要な依頼もできます。

<img src="docs/screenshots/chat.webp" width="100%" alt="影の狼に乗るキツネの弓使いをエージェントが描いた2つの案。片方は承認済みで、続くメッセージでは2つのアセットをメンションしている">

<p align="center"><i>「FennickがThornhoundに乗っている絵を描いて。2案で。」</i> メッセージ1通で画像2枚、2分10秒、$0.14。<a href="docs/guide/chat.md">チャットの仕組み</a></p>

### 動きのどこがおかしいかを見つける

4分の1の速度で再生し、フレームを1枚ずつ送り、前後のフレームを残像で表示できます。足が接地すべき高さは線で示されます。ツールの測定結果はApprove（承認）ボタンの横に表示されますが、ツールが代わりに判断することはありません。

<img src="docs/media/clip-player.webp" width="100%" alt="4分の1の速度で再生した歩行サイクル。前のフレームが赤、次のフレームがシアンで重なり、続いて足元に線が表示される">

### コンセプトに重ねる

2つのバージョンを同じタイミングで再生し、並べる、重ねる、交互に表示する、のどれでも見比べられます。コンセプトとも同じように比べれば、デザインから何が失われたかが分かります。

<img src="docs/media/clip-overlay.webp" width="100%" alt="待機アニメーションをコンセプトと並べ、次に重ね、最後に交互に表示している様子">

<p align="center"><a href="docs/guide/reviewing.md">確認できる項目とその方法の一覧</a></p>

### 自分のマップに立たせる

市松模様の背景では問題なく見えるキャラクターも、シーンに置くと埋もれることがあります。自分のマップに置き、ドラッグで位置を決め、大きさを調整し、隣にもう1体立たせてみてください。

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="手描き風のマップの森の小道に沿ってキツネの弓使いをドラッグし、続いて近くに影の狼を置いている様子">

### 差し戻すか、ゲームに入れるか

メモは、いずれかのバージョンを承認するまでアセットに残ります。`assetcrew redo`を使えばどのエージェントにもメモを渡せ、新しいバージョンは差し戻したものの隣に並びます。`assetcrew approved`は、インポートスクリプト向けに承認済みファイルを一覧表示します。エージェントには、決して承認しないよう指示してあります。承認ボタンを押すのはあなたです。

### ゲームアセット向けのスキルをすぐに使う

どれもリポジトリに同梱されていて、チャットでもエージェントのターミナルでも使えます。

| スキル | できるもの | 費用 |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | ゲームの画風に沿ったキャラクター、敵、小物、マップ、UIパーツ。A・B・Cの案で出力 | 1枚1セント未満から約$0.07。別のツールで作った画像を使えば[無料](docs/guide/generating.md#no-api-key) |
| [`sprite-animation`](plugins/sprite-animation/) | 1枚のキャラクター画像から、背景が透明な待機・歩行・攻撃のフレーム。足元のずれ、ループのつなぎ目、キー抜き後の縁の色残りをチェック | 1クリップ約$0.08～$0.40。手持ちのクリップを使えば無料 |
| [`game-audio`](plugins/game-audio/) | 効果音のテイク、音楽ループ、ボイス | 有料API。手持ちの録音を使えば無料 |
| [`concept-match`](plugins/concept-match/) | デザインのどの要素がアニメーションで保たれ、変わり、失われたかの一覧 | お使いのエージェントを利用 |
| [`spritesheet`](plugins/spritesheet/) | Phaser、PixiJS、Godot、Unity向けのアトラスとデータ | 無料、ローカルで動作 |
| [`image-tools`](plugins/image-tools/) | WebP変換、PNG圧縮、リサイズ、トリミング | 無料、ローカルで動作 |

有料APIの呼び出しにはあなた自身のキーを使います。`--dry-run`を付けると、先にリクエストの内容と見積もりを確認できます。すでに別の生成ツールを使っている場合は、プロンプト1つで[その出力を取り込み](docs/guide/generating.md#bring-output-from-another-generator)、レビューできます。

### 全体の流れを音声付きで見る

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49秒。実際のClaude Codeのセッションで、入力は早送りし、待ち時間はカットしています。音楽はデモゲームのテーマ曲です。<a href="docs/media/assetcrew.mp4">動画ファイル</a></p>

## 1つのスタジオで扱う4つのゲーム

タワーディフェンス、ピクセルアートのデッキ構築ゲーム、スロットマシン型ローグライト、3DアクションRPG。すべてここでレビューしています。

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood、Overcleave、Land of Twenty Shrines、One Sword Sectを順に開き、それぞれ2つのバージョンの比較か3Dクリップの再生を見せている"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="レビュー状態付きのカードで並ぶTitan Bloodのボス"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>：キャラクター、タワー、エフェクトを合わせて83点</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="出現場所ごとにまとめたOvercleaveのピクセルアートの敵"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>：出現場所ごとにまとめた敵</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="カードで並ぶLand of Twenty Shrinesのユニット"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>：ゲームに元からあるフォルダーから読み込んだユニット</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="コンセプト、モデル、アニメーションの各段階が並ぶOne Sword Sectのキャラクター"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>：コンセプト、3Dモデル、クリップを1ページに表示</td>
</tr>
</table>

ほかの画像とクリップは[ショーケース](docs/showcase.md)にあります。これらのゲームは[2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme)が制作しています。

## デモの生成結果3点

`concept-art`とモデル`gemini-nano-banana-2.1`で作りました。以下の文は各プロンプトの題材を表す部分で、画像と同じフォルダーにある`round.json`からそのまま写したものです。実際には、この前にゲーム共通の画風プロンプトが付きます。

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
</table>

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

## エージェントのターミナルから使う

ゲームのリポジトリで、次のどちらかを実行してください。ファイルの置き場所をエージェントに教えるスキルがインストールされます。

```sh
npx skills add 2kages/assetcrew                 # スキルを読み込めるエージェント全般
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

`assetcrew`コマンドは、クローンしたリポジトリに入っています。そのフォルダーで`pnpm run link-cli`を一度実行してください。続いて、ゲームのリポジトリ内で実行します。

```sh
assetcrew redo              # 差し戻したもの。メモと対象ファイル付き
assetcrew approved          # ゲームに取り込んでよいもの。--jsonで絶対パスを出力
```

修正は毎回、新しいラウンドかバージョンとして書き出され、古いファイルを上書きすることはありません。一連の流れは[エージェントのターミナルでの作業](docs/guide/agent-workflow.md)で説明しています。

## 自分のゲームを取り込む

プロジェクト切り替えメニューで**Import game**（ゲームをインポート）を選び、フォルダーを指定します。アセットを`asset-studio/`以下に置いているゲームなら、設定は要りません。別の構成のゲームでは、エージェントが対応付けを書きます。ファイルは移動されません。各手順と標準構成は[自分のゲームの取り込み](docs/guide/your-game.md)にあります。[`examples/lanternwood`](examples/lanternwood)は完全な例です。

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

スタジオは手元のマシンで動き、`127.0.0.1`でのみ応答し、レビュー状態をスタジオ専用のフォルダーに保存します。ゲームに新しいファイルを作るのはエージェントで、スタジオではありません。チャットか、オンラインAPIを呼び出す生成ツールを使わない限り、何もアップロードされません。

リファレンス：[設定、キー、環境変数](docs/guide/settings-and-help.md) · [スキルに必要なもの](docs/guide/generating.md#before-you-start) · [プラグインの書き方](docs/plugins.md) · [エージェント向けのルール](docs/sync.md) · [HTTP API](docs/contract.md) · [セキュリティ](SECURITY.md)

## 既知の制限

- **チャットで使えるエージェント。** 実際のチャットでテスト済み：Claude Code、Codex、Antigravity、Grok、OpenCode。一覧にあるが未テスト：Gemini、Cursor、Copilot、Qwen、Kimi、Goose、Kiro、Factory Droid、Auggie、Cline、Mistral Vibe、Amp。
- **生成ツール。** 実際のAPIでテストしたのはRunwareだけです。`concept-art`ではOpenAIとGeminiのキーも使えますが、実際のAPIでは未テストです。
- **Windows。** 自動テストは通っていますが、日常的に使った人はまだいません。WSLを使うのが安全です。
- **マップ**は現在のファイル1つだけで、比較できるバージョンはありません。**3Dモデル**にはまだ承認機能がありません。
- **チェックは測定するだけで、良し悪しは判断しません。** 顔、手、動きは自分の目で確かめてください。

## コントリビュート

バグ報告、プラグイン、プルリクエストを歓迎します。セットアップと、変更が取り込まれるまでの流れは[CONTRIBUTING.md](CONTRIBUTING.md)にあります。AssetCrewで自分のゲームをレビューしている方は、専用のissueフォームから[紹介できます](https://github.com/2kages/assetcrew/issues/new/choose)。

## ライセンス

コードは[MITライセンス](LICENSE)です。`examples/lanternwood`のデモアセットは[CC0 1.0](examples/lanternwood/LICENSE)です。ショーケースの4つのゲームはこのリポジトリに含まれません。名称とアートは権利者に帰属し、どちらのライセンスの対象でもありません。
