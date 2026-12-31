# AssetCrew

[English](README.md) · **Tiếng Việt** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

Chỉ vào asset. Bảo agent cần sửa gì. Game chỉ nhận những gì bạn đã duyệt.

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="Một walk cycle được mention trong chat kèm lời chê; agent sửa, bản mới được so sánh rồi duyệt. Sau đó hai nhân vật được mention cùng lúc và agent vẽ nhân vật này cưỡi nhân vật kia"></a>

[Dùng thử bản demo online](https://assetcrew.2kages.com/) (mọi thay đổi chỉ nằm trong trình duyệt của bạn), xem phần [bắt đầu nhanh](#bắt-đầu-nhanh), hoặc đọc [các hướng dẫn](docs/README.md).

> [!TIP]
> **Nhanh nhất: để agent cài giúp bạn.** Dán đoạn này vào Claude Code, Codex, Antigravity hoặc bất kỳ agent nào chạy được lệnh. Bạn chỉ cần xem và duyệt.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

Agent làm hình cho game nhanh hơn tốc độ xem của bất kỳ ai. Nhưng đánh giá thì vẫn cần con người: chân có bị trượt không, con boss này có hợp với game không, trong mười phiên bản thì lấy bản nào? Trong một đoạn chat dài, những câu trả lời đó trôi mất, và một tuần sau chẳng ai còn biết file nào đã được duyệt.

AssetCrew là web app chạy trên máy bạn, nơi bạn và các agent cùng làm việc trên một bộ asset. Mọi phiên bản nằm trên một trang, khung chat với Claude Code, Codex, Antigravity hoặc agent CLI khác ở ngay bên cạnh, còn ghi chú, lựa chọn và trạng thái duyệt của bạn được giữ lại trên asset.

## AssetCrew làm được gì

**Mention một hoặc nhiều asset ngay trong chat.** Bấm `@` trên bất kỳ concept, animation, âm thanh, map hay thành phần UI nào. Agent nhận được đường dẫn file, trạng thái duyệt, ghi chú của bạn và ảnh nếu có. Với phương án concept hoặc animation, agent còn biết chính xác bạn đang xem phiên bản nào. Bạn có thể mention hai asset rồi yêu cầu một thứ cần cả hai: "vẽ Fennick cưỡi Thornhound". Không phải dán đường dẫn, cũng không phải tả kiểu "cái thứ hai hôm qua ấy".

<img src="docs/screenshots/chat.webp" width="100%" alt="Hai phương án agent vẽ cảnh cung thủ cáo cưỡi sói bóng tối, một phương án đã được duyệt, và một tin nhắn tiếp theo mention hai asset">

**Review những thứ chỉ con người mới đánh giá được.** Phát hai phiên bản của một animation cạnh nhau, khớp nhau từng thời điểm. Chồng animation lên concept, hoặc cho hai bên nhấp nháy luân phiên, để thấy thiết kế bị mất chỗ nào. Xem các phương án concept cạnh nhau, và đặt bản vẽ lại bên cạnh bản bạn đã trả lại. Nghe lần lượt từng bản thu âm thanh. Những gì công cụ đo được, chẳng hạn các frame có chỗ bị cắt mất, hiện cạnh nút Duyệt và không bao giờ quyết định thay bạn. Sau đó bạn duyệt, hoặc trả lại kèm ghi chú. Ghi chú nằm lại trên asset cho tới khi bạn duyệt một phiên bản. `assetcrew redo` chuyển ghi chú cho bất kỳ agent nào, và phiên bản mới sẽ xuất hiện cạnh bản bạn đã từ chối.

<img src="docs/media/clip-overlay.webp" width="100%" alt="Animation idle đặt cạnh concept, sau đó chồng lên concept, rồi hai bên thay nhau hiện">

**Có sẵn skill và công cụ làm riêng cho asset game.** Tất cả đi kèm repo. [Cài skill](#dùng-từ-terminal-của-agent) một lần là agent của bạn dùng được cả trong chat lẫn trong terminal:

- [`concept-art`](plugins/concept-art/): nhân vật, quái, đạo cụ, map và thành phần UI theo phong cách game của bạn, có phương án A, B, C và turnaround sheet
- [`sprite-animation`](plugins/sprite-animation/): từ một ảnh nhân vật ra các frame idle, walk hoặc attack có nền trong suốt, có kiểm tra trượt chân, chỗ nối loop và viền màu sót lại sau khi tách nền
- [`game-audio`](plugins/game-audio/): các bản thu hiệu ứng âm thanh, nhạc loop và lời thoại
- [`concept-match`](plugins/concept-match/): agent liệt kê những chi tiết thiết kế mà animation giữ được, làm khác đi hoặc làm mất
- [`spritesheet`](plugins/spritesheet/): atlas và dữ liệu cho Phaser, PixiJS, Godot và Unity
- [`image-tools`](plugins/image-tools/): WebP, nén PNG, đổi kích thước, cắt viền thừa

`concept-art`, `sprite-animation` và `game-audio` tạo asset qua API trả phí, bằng key của bạn. Một ảnh concept tốn từ chưa tới 1 cent đến khoảng $0.07, một clip animation ngắn khoảng $0.08 đến $0.40. Các plugin còn lại miễn phí và chạy trên máy bạn; `concept-match` dùng chính agent của bạn.

**Chỉ đưa vào game file đã duyệt.** `assetcrew approved` liệt kê các file đó cho script import của bạn, còn `export-approved` chỉ đóng gói animation đã duyệt thành sprite sheet. Agent được dặn không bao giờ tự duyệt; nút đó là để bạn bấm.

Studio chạy trên máy bạn và không cần tài khoản. File mới trong repo game là do agent của bạn tạo ra, không phải studio; studio giữ trạng thái duyệt trong thư mục riêng của nó. Không có gì bị tải lên mạng, trừ khi bạn dùng chat hoặc một công cụ tạo asset có gọi API online. Nếu máy không có agent CLI nào thì khung chat để trống, mọi phần khác vẫn chạy.

## Bốn game trong cùng một studio

Một game thủ thành, một game deckbuilder pixel art, một game roguelite máy xèng và một game nhập vai hành động 3D. Cả bốn đều đang được phát triển và đều được review tại đây.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Lần lượt mở Titan Blood, Overcleave, Land of Twenty Shrines và One Sword Sect, mỗi game có hai phiên bản đang được so sánh hoặc một clip 3D đang phát"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Các boss của Titan Blood hiện thành thẻ kèm trạng thái duyệt"><br><b>Titan Blood</b>: 83 nhân vật, tháp và hiệu ứng</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Quái pixel art của Overcleave, nhóm theo nơi xuất hiện"><br><b>Overcleave</b>: quái được nhóm theo nơi xuất hiện</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Các unit của Land of Twenty Shrines hiện thành thẻ"><br><b>Land of Twenty Shrines</b>: các unit, đọc từ những thư mục game vốn đã có</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="Một nhân vật của One Sword Sect với các giai đoạn concept, model và animation"><br><b>One Sword Sect</b>: concept, model 3D và clip trên cùng một trang</td>
</tr>
</table>

Xem thêm ảnh và clip trong [showcase](docs/showcase.md). Các game này do 2kages làm: chơi thử hoặc thêm vào wishlist tại [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme).

## Ba kết quả từ bản demo

Game demo, Lanternwood, được làm bằng công cụ AI. Mỗi prompt dưới đây là phần mô tả chủ thể, chép từ file `round.json` nằm cạnh ảnh. Prompt phong cách chung của game được đặt phía trước, và mỗi phương án thêm một dòng riêng.

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="Cung thủ cáo khoác áo choàng lá thu, đầu cây cung gỗ bạch dương treo một chiếc đèn lồng">
<br><b>Fennick</b>, vòng 1, phương án B
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="Con hươu bằng bóng tối sống, cặp gạc rộng treo những chiếc đèn lồng không thắp sáng">
<br><b>The Hollow Stag</b>, vòng 1, phương án A
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="Tháp làm từ gốc cây rỗng, có các cửa sổ tròn phát sáng và đom đóm bay quanh">
<br><b>Firefly Hive</b>, vòng 1, phương án A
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
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Model: <code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## Bắt đầu nhanh

Nếu dùng agent: dán [prompt ở đầu trang](#assetcrew). Nếu tự cài:

Bạn cần Node.js 22 trở lên và pnpm. AssetCrew hỗ trợ macOS và Linux. Trên Windows, các bài test tự động đều qua nhưng chưa có ai dùng hằng ngày; chọn WSL cho chắc.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Mở <http://127.0.0.1:8790>. Lanternwood mở ra với một đợt review đang dở: các hero đã duyệt, một walk cycle có phiên bản mới đang chờ bạn, một animation attack bị trả lại kèm ghi chú, và các âm thanh còn chờ duyệt. Bản demo không cần key, cũng không cần tài khoản.

![Review các phương án concept của một con quái trong demo Lanternwood](docs/screenshots/review.webp)

## Nhờ agent của bạn

Cài xong thì phần lớn công việc chỉ là một câu nói. Bạn nói trong chat của studio, có mention asset (`@`), hoặc trong terminal của agent.

| Bạn muốn | Hãy nói |
|---|---|
| xử lý hết các ghi chú của bạn | Chạy `assetcrew redo` và làm phiên bản mới cho từng mục. Báo chi phí cho tôi trước. |
| một nhân vật mới | Làm ba phương án concept cho một con golem rêu biết ném đèn lồng. |
| một animation | Làm walk cycle từ concept đã duyệt. Kiểm tra chân và chỗ nối loop. |
| chuẩn bị sẵn một đợt review | Xem qua mọi thứ đang chờ tôi, thêm kết quả kiểm tra, rồi cho tôi biết nên mở cái nào trước. |
| đưa game của bạn vào | Đưa /path/to/my-game vào AssetCrew. Không di chuyển file nào. |
| đưa file đã duyệt vào engine | Xuất mọi animation đã duyệt thành sprite sheet cho Godot vào art/. |

Việc xem và duyệt vẫn là của bạn. Hướng dẫn nào cũng mở đầu bằng một prompt dài hơn để bạn dán.

## Hướng dẫn

Các hướng dẫn này viết bằng tiếng Anh.

| Hướng dẫn | Nội dung |
|---|---|
| [Bắt đầu](docs/guide/getting-started.md) | cài đặt, làm quen màn hình, review bản demo lần đầu theo từng bước |
| [Review asset](docs/guide/reviewing.md) | phương án, phiên bản, so sánh, chồng lên nhau, kết quả kiểm tra, ghi chú, âm thanh, map, UI |
| [Chat với agent](docs/guide/chat.md) | cài đặt CLI, mention bằng `@` kèm ví dụ, quyền |
| [Làm việc từ terminal của agent](docs/guide/agent-workflow.md) | skill, `assetcrew redo`, quy trình từ ghi chú tới phiên bản mới |
| [Tạo asset](docs/guide/generating.md) | concept, animation và âm thanh: công thức, key, giá |
| [Xuất file](docs/guide/exporting.md) | đưa file đã duyệt vào Phaser, PixiJS, Godot, Unity hoặc script của riêng bạn |
| [Đưa game của bạn vào](docs/guide/your-game.md) | game mới, hoặc game đã có cấu trúc thư mục riêng |
| [Cài đặt và trợ giúp](docs/guide/settings-and-help.md) | cấu hình, mở trên điện thoại, sao lưu, xử lý sự cố |

## Chat với agent ngay trong studio

Khung chat chạy các agent CLI có trên máy bạn, bằng tài khoản của chính bạn. Gõ `@` để đưa một asset cho agent kèm đường dẫn và trạng thái duyệt. Ghi chú review của bạn trên asset cũng được gửi theo.

Studio tự tìm các CLI đã cài. Trong **Cài đặt → Agent cho chat**, bạn có thể bật tắt, kiểm tra từng CLI, đổi lệnh chạy, và thêm bất kỳ CLI nào khác hỗ trợ [Agent Client Protocol](https://agentclientprotocol.com).

| | Agent |
|---|---|
| Đã thử bằng một cuộc chat thật | Claude Code, Codex, Antigravity, Grok, OpenCode |
| Có trong danh sách, chưa thử | Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe, Amp |

Claude Code và Codex cần một adapter nhỏ, trang cài đặt sẽ cài giúp bạn. [Paseo](https://paseo.sh) cũng dùng được, cho Claude (nhiều tài khoản), Codex và Antigravity. Trước khi dùng một CLI ở đây, hãy đăng nhập nó một lần trong terminal; nếu bước kiểm tra báo CLI không hỗ trợ giao thức thì hãy cập nhật nó.

Nếu bạn không chọn chế độ khác, session của Claude Code, Antigravity và OpenCode bắt đầu ở chế độ hỏi trước khi làm. Codex bắt đầu ở chế độ **Làm trong thư mục của nó**: trong thư mục đó Codex làm mà không hỏi, còn mọi thứ bên ngoài, kể cả game của bạn, sẽ bị chặn hoặc phải hỏi trước. Các CLI khác bắt đầu ở chế độ mặc định của chúng. Studio không bao giờ đưa ra chế độ toàn quyền. Tuy vậy, cài đặt riêng của một CLI vẫn có thể cho phép nó làm mà không hỏi.

[Chat với agent](docs/guide/chat.md) có cách cài đặt, tin nhắn mẫu và những gì agent nhận được.

## Dùng từ terminal của agent

Hãy cài skill dạy agent biết file nào nằm ở đâu. Chạy một trong các lệnh sau trong repo game của bạn.

Với mọi agent đọc được skill:

```sh
npx skills add 2kages/assetcrew
```

Lệnh này liệt kê sáu skill: `assetcrew` là skill bạn cần, các skill còn lại dùng để tạo, so sánh hoặc xuất asset. Thêm `--skill assetcrew` để chỉ cài skill đó.

Với Claude Code, cài từ plugin marketplace của nó:

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

Lệnh `assetcrew` nằm trong bản clone của bạn. Chạy trong thư mục AssetCrew:

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

`link-cli` sẽ báo nếu `~/.local/bin` chưa có trong PATH. `install-skill` tạo link vào `~/.claude/skills` và `~/.agents/skills`, và cần có sẵn `~/.claude` hoặc `~/.agents`.

Sau đó, trong repo game của bạn:

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

Agent bắt đầu từ `assetcrew redo`. Mỗi lần sửa, agent ghi thành một vòng, phiên bản hoặc ứng viên mới, không bao giờ ghi đè file cũ. Mục đó sẽ rời khỏi danh sách và chờ bạn trong studio. Agent không duyệt.

Map và model 3D chưa có bước duyệt, nên `assetcrew approved` không liệt kê chúng.

[Làm việc từ terminal của agent](docs/guide/agent-workflow.md) hướng dẫn từng bước của quy trình này. Bộ luật đầy đủ cho agent nằm trong [docs/sync.md](docs/sync.md), còn HTTP API nằm trong [docs/contract.md](docs/contract.md).

## Đưa game của bạn vào

Nếu asset nằm trong `asset-studio/` của repo game thì không cần cấu hình gì để nhập:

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

Trong menu chuyển project, chọn **Nhập game**, chọn thư mục, rồi bấm **Kiểm tra** và **Nhập**. Để kiểm tra một thư mục từ terminal:

```sh
assetcrew import scan /path/to/my-game
```

Game có cấu trúc khác sẽ được thêm dưới dạng bản nháp, và một agent viết bản ánh xạ từ thư mục của bạn sang studio. File của bạn không bị di chuyển. [Đưa game của bạn vào](docs/guide/your-game.md) có đủ từng bước, còn [docs/import.md](docs/import.md) có quy tắc chính xác. [`examples/lanternwood`](examples/lanternwood) là một ví dụ hoàn chỉnh về cấu trúc chuẩn.

Game lớn vẫn gọn gàng nhờ sắp xếp theo danh mục, tính năng và tag, cùng một Hộp chờ cho những gì mới. Xem [docs/organize.md](docs/organize.md).

<img src="docs/screenshots/organize.webp" width="720" alt="Các thành phần UI của game được nhóm theo danh mục và tính năng, có tag và Hộp chờ">

## Plugin

Một plugin có thể thêm công cụ chạy trên asset, skill cho agent, hoặc adapter cho game có định dạng file riêng. Các plugin sau đi kèm repo:

| Plugin | Thêm gì |
|---|---|
| [`concept-art`](plugins/concept-art/) | skill: các vòng concept, bản tinh chỉnh, turnaround sheet, map và thành phần UI theo phong cách của game |
| [`game-audio`](plugins/game-audio/) | skill: các bản thu hiệu ứng âm thanh, nhạc loop và lời thoại |
| [`sprite-animation`](plugins/sprite-animation/) | skill: từ một ảnh nhân vật, hoặc clip của bạn, ra các frame nền trong suốt, có kiểm tra trượt chân, chỗ nối loop và viền màu sót lại sau khi tách nền |
| [`concept-match`](plugins/concept-match/) | skill: so animation với concept của nó; các điểm khác biệt hiện cạnh nút Duyệt |
| [`spritesheet`](plugins/spritesheet/) | công cụ và skill: từ frame ra atlas kèm dữ liệu cho Phaser 3, PixiJS, Godot 4, Unity hoặc dạng lưới đơn giản |
| [`image-tools`](plugins/image-tools/) | công cụ: WebP, nén PNG, đổi kích thước, cắt viền thừa |

`concept-art`, `game-audio` và `sprite-animation` có thể gọi API trả phí bằng key của bạn. README của từng plugin có ghi giá, và `--dry-run` in ra request cùng chi phí ước tính mà không gửi đi.

Chạy công cụ từ trang **Công cụ**, hoặc từ terminal khi studio đang chạy:

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

Xuất mọi animation đã duyệt trong một lần, từ thư mục AssetCrew:

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

Thêm plugin của bạn bằng **Cài đặt → Plugin → Thêm thư mục**. Plugin chạy với quyền của user trên máy bạn, nên hãy đọc code trước khi thêm. [docs/plugins.md](docs/plugins.md) hướng dẫn cách viết plugin, bắt đầu từ ba file nhỏ.

## Yêu cầu

Bản thân studio chỉ cần hai dòng đầu.

| | Cần cho | Ghi chú |
|---|---|---|
| Node.js 22+ | mọi thứ | script xuất của `spritesheet` cần 22.18+ |
| pnpm 8+ | mọi thứ | pnpm mới hơn sẽ tự chuyển sang phiên bản ghim trong `package.json` |
| Python 3.9+ | `concept-art`, `concept-match`, `game-audio`, `sprite-animation` | `concept-art` và `game-audio` chỉ dùng thư viện chuẩn |
| `numpy`, `pillow` | `sprite-animation`, `concept-match` | `python3 -m pip install numpy pillow`; `scipy` là tuỳ chọn |
| ffmpeg | `game-audio`, `sprite-animation` | `brew install ffmpeg` hoặc `apt install ffmpeg` |
| pngquant | công cụ nén PNG | tuỳ chọn |
| `RUNWARE_API_KEY` | tạo ảnh, video và âm thanh | key OpenAI và Gemini cũng dùng được cho `concept-art`, nhưng hai loại này chưa được thử với API thật |
| một agent CLI, hoặc [Paseo](https://paseo.sh) | khung chat | tuỳ chọn |

Đặt key trong biến môi trường, hoặc lưu trong **Cài đặt → Plugin**.

## Cấu hình

Không biến nào bắt buộc. Dưới đây là các biến hay dùng; [Cài đặt và trợ giúp](docs/guide/settings-and-help.md) liệt kê tất cả.

| Biến | Mặc định | Công dụng |
|---|---|---|
| `PORT` | `8790` | cổng của studio; CLI cũng đọc biến này |
| `ASSETCREW_DATA` | `.data` | trạng thái duyệt, sandbox, cache |
| `ASSETCREW_PLUGIN_DIRS` | | các thư mục plugin bổ sung, phân tách giống `PATH` |
| `ASSETCREW_WEEK_BUDGET` | không giới hạn | ngân sách tuần tính bằng USD, để đối chiếu với số đã chi; không chặn công cụ tạo asset |

Số đã chi là tổng của các file `costs*.jsonl` trong repo game. Các plugin tạo asset đi kèm repo sẽ ghi những file này.

## Bảo mật

Server chỉ bind vào `127.0.0.1`. Một request được coi là từ máy này khi kết nối xuất phát từ chính máy này, `Host` là localhost và không có header proxy nào. Các website khác không gọi được vào server.

Để review từ thiết bị khác, đặt một key vào `~/.config/assetcrew/key`, chạy một HTTP proxy phía trước như `tailscale serve` hoặc Cloudflare tunnel, rồi mở `/?key=<key>` một lần. Đừng bao giờ forward TCP thô kiểu `ssh -R`: cách đó khiến request từ xa trông như request từ máy này.

[SECURITY.md](SECURITY.md) nói về file game, plugin, agent và cách báo lỗ hổng.

## Cách hoạt động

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

- `apps/server` là API viết bằng Node và Hono: adapter `native`, trạng thái duyệt, phục vụ file, cầu nối chat và bộ nạp plugin.
- `apps/web` là giao diện React, có tiếng Anh và tiếng Việt. Dùng được cả trên điện thoại.
- `packages/` chứa CLI, các type dùng chung và SDK cho plugin.
- `skills/assetcrew` là skill mà agent cài.

Loại entity, slot animation và các giai đoạn đều là dữ liệu trong `project.yaml`, nên cùng một studio hợp với nhiều kiểu game khác nhau.

Xoá `.data/lanternwood` rồi khởi động lại để đưa bản demo về trạng thái ban đầu.

## Đóng góp

Rất hoan nghênh bạn báo lỗi, viết plugin và gửi pull request. [CONTRIBUTING.md](CONTRIBUTING.md) có cách cài đặt và quy trình để một thay đổi được nhận vào. Nếu bạn review game của mình bằng AssetCrew, có sẵn một mẫu issue để [khoe game](https://github.com/2kages/assetcrew/issues/new/choose).

## Giấy phép

Code theo [giấy phép MIT](LICENSE). Các asset demo trong `examples/lanternwood` theo [CC0 1.0](examples/lanternwood/LICENSE). Bốn game trong showcase không thuộc repo này: tên và hình ảnh của chúng thuộc về chủ sở hữu và không nằm trong phạm vi của giấy phép nào ở trên.
