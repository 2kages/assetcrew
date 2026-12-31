[English](README.md) · **Tiếng Việt** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew, bàn review cho hình ảnh, animation và âm thanh game do agent AI làm. Một cung thủ cáo được đóng khung và đã duyệt, một hiệp sĩ rêu được mention bằng @, một con sói bóng tối bị trả lại kèm ghi chú: chân bị trượt">
</p>

<p align="center">
  <b>Chỉ vào asset. Bảo agent cần sửa gì. Game chỉ nhận những gì bạn đã duyệt.</b><br>
  Web app chạy trên máy bạn, dành cho bạn và Claude Code, Codex, Antigravity hoặc agent CLI khác. Miễn phí, mã nguồn mở.<br>
  Bản demo không cần tài khoản, cũng không cần API key.
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>Dùng thử demo online</b></a> ·
  <a href="#bắt-đầu-nhanh">Bắt đầu nhanh</a> ·
  <a href="#assetcrew-làm-được-gì">Làm được gì</a> ·
  <a href="#bốn-game-trong-cùng-một-studio">Các game</a> ·
  <a href="#nhờ-agent-của-bạn">Nói gì với agent</a> ·
  <a href="#hướng-dẫn">Hướng dẫn</a> ·
  <a href="#những-hạn-chế-đã-biết">Hạn chế</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="Hai phiên bản walk cycle của một con sói phát cạnh nhau. Sau đó là quá trình làm ra nó: walk cycle được mention trong chat kèm lời chê, agent sửa, phiên bản mới hiện cạnh bản cũ và được duyệt">

<p align="center">
  Một session thật, chỉ một tin nhắn: <i>"Chân bị trượt. Cho từng bàn chân bám chặt xuống đất."</i><br>
  Khoảng bảy phút rưỡi sau đã có phiên bản mới. Agent sửa trên các frame có sẵn, nên không phải tạo thêm hay trả tiền cho thứ gì.
</p>

<p align="center">
  Làm ra để phục vụ chính các game của chúng tôi: chơi <a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a> ngay trên trình duyệt,
  tải <b>Titan Blood</b> trên <a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a> hoặc <a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a>,<br>
  hoặc <a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>vào wishlist</b></a> của One Sword Sect và Land of Twenty Shrines.
</p>

## Bắt đầu nhanh

**Để agent làm giúp.** Dán đoạn này vào Claude Code, Codex, Antigravity hoặc bất kỳ agent nào chạy được lệnh. Bạn chỉ cần xem và duyệt.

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

**Hoặc tự cài.** Bạn cần Node.js 22 trở lên và pnpm.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Mở <http://127.0.0.1:8790>. Game demo Lanternwood mở ra với một đợt review đang dở: các hero đã duyệt, một walk cycle có phiên bản mới đang chờ bạn, một animation attack bị trả lại kèm ghi chú, và các âm thanh còn chờ duyệt.

## AssetCrew làm được gì

Agent làm hình cho game nhanh hơn tốc độ xem của bất kỳ ai. Nhưng đánh giá thì vẫn cần con người: chân có bị trượt không, con boss này có hợp với game không, trong mười phiên bản thì lấy bản nào? Trong một đoạn chat dài, những câu trả lời đó trôi mất. AssetCrew giữ mọi phiên bản trên một trang, khung chat ở ngay bên cạnh, còn ghi chú và trạng thái duyệt của bạn nằm trên asset.

### Mention một hoặc nhiều asset ngay trong chat

Bấm `@` trên bất kỳ concept, animation, âm thanh, map hay thành phần UI nào. Agent nhận được đường dẫn file, trạng thái duyệt, ghi chú của bạn và ảnh nếu có. Bạn có thể mention hai asset rồi yêu cầu một thứ cần cả hai.

<img src="docs/screenshots/chat.webp" width="100%" alt="Hai phương án agent vẽ cảnh cung thủ cáo cưỡi sói bóng tối, một phương án đã được duyệt, và một tin nhắn tiếp theo mention hai asset">

<p align="center"><i>"Vẽ Fennick cưỡi Thornhound. 2 phương án."</i> Một tin nhắn, hai ảnh, 2 phút 10 giây, $0.14. <a href="docs/guide/chat.md">Chat hoạt động thế nào</a></p>

### Thấy chuyển động sai ở đâu

Phát ở tốc độ một phần tư, xem từng frame, và bật bóng mờ của frame trước và frame sau. Đường kẻ cho biết chân phải đứng ở đâu. Những gì công cụ đo được hiện cạnh nút Duyệt và không bao giờ quyết định thay bạn.

<img src="docs/media/clip-player.webp" width="100%" alt="Một walk cycle phát chậm còn một phần tư, frame trước màu đỏ và frame sau màu xanh lơ, rồi một đường kẻ dưới chân">

### Chồng lên concept

Hai phiên bản phát khớp nhau từng thời điểm: cạnh nhau, chồng lên nhau hoặc nhấp nháy luân phiên. Làm tương tự với concept để thấy thiết kế bị mất chỗ nào.

<img src="docs/media/clip-overlay.webp" width="100%" alt="Animation idle đặt cạnh concept, sau đó chồng lên concept, rồi hai bên thay nhau hiện">

<p align="center"><a href="docs/guide/reviewing.md">Tất cả những gì bạn kiểm tra được, và cách làm</a></p>

### Đặt thử lên map

Một nhân vật trông ổn trên nền ca-rô vẫn có thể chìm nghỉm khi vào cảnh. Đặt nó lên một map của bạn, kéo tới đúng chỗ, chỉnh kích thước, rồi cho nhân vật thứ hai đứng cạnh.

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="Cung thủ cáo được kéo dọc theo lối mòn trong rừng trên một map vẽ tay, sau đó một con sói bóng tối được đặt gần đó">

### Trả lại, hoặc đưa vào game

Ghi chú nằm lại trên asset cho tới khi bạn duyệt một phiên bản. `assetcrew redo` chuyển ghi chú cho bất kỳ agent nào, và phiên bản mới sẽ xuất hiện cạnh bản bạn đã từ chối. `assetcrew approved` liệt kê các file đã duyệt cho script import của bạn. Agent được dặn không bao giờ tự duyệt; nút đó là để bạn bấm.

### Có sẵn skill làm riêng cho asset game

Các skill đi kèm repo, dùng được cả trong chat lẫn trong terminal của agent.

| Skill | Bạn nhận được | Chi phí |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | nhân vật, quái, đạo cụ, map và thành phần UI theo phong cách game của bạn, có phương án A, B và C | từ chưa tới 1 cent đến khoảng $0.07 một ảnh, hoặc [không tốn gì](docs/guide/generating.md#no-api-key) nếu dùng ảnh từ công cụ khác |
| [`sprite-animation`](plugins/sprite-animation/) | từ một ảnh nhân vật ra các frame idle, walk hoặc attack có nền trong suốt, có kiểm tra trượt chân, chỗ nối loop và viền màu sót lại sau khi tách nền | khoảng $0.08 đến $0.40 một clip, hoặc không tốn gì nếu dùng clip của bạn |
| [`game-audio`](plugins/game-audio/) | các bản thu hiệu ứng âm thanh, nhạc loop, lời thoại | API trả phí, hoặc không tốn gì nếu dùng bản thu của bạn |
| [`concept-match`](plugins/concept-match/) | những chi tiết thiết kế mà animation giữ được, làm khác đi hoặc làm mất | dùng chính agent của bạn |
| [`spritesheet`](plugins/spritesheet/) | atlas và dữ liệu cho Phaser, PixiJS, Godot và Unity | miễn phí, chạy trên máy bạn |
| [`image-tools`](plugins/image-tools/) | WebP, nén PNG, đổi kích thước, cắt viền thừa | miễn phí, chạy trên máy bạn |

Các lệnh gọi trả phí dùng key của bạn, và `--dry-run` cho xem trước request cùng chi phí ước tính. Bạn đang dùng công cụ tạo asset khác? Chỉ cần một prompt để [đưa kết quả của nó vào](docs/guide/generating.md#bring-output-from-another-generator) review.

### Xem cả quy trình, có tiếng

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49 giây, quay từ các session Claude Code thật; đoạn gõ phím được tua nhanh, đoạn chờ được cắt bỏ. Nhạc nền là nhạc chủ đề của game demo. <a href="docs/media/assetcrew.mp4">File video</a></p>

## Bốn game trong cùng một studio

Một game thủ thành, một game deckbuilder pixel art, một game roguelite máy xèng và một game nhập vai hành động 3D, tất cả đều được review tại đây.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Lần lượt mở Titan Blood, Overcleave, Land of Twenty Shrines và One Sword Sect, mỗi game có hai phiên bản đang được so sánh hoặc một clip 3D đang phát"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Các boss của Titan Blood hiện thành thẻ kèm trạng thái duyệt"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>: 83 nhân vật, tháp và hiệu ứng</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Quái pixel art của Overcleave, nhóm theo nơi xuất hiện"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>: quái được nhóm theo nơi xuất hiện</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Các unit của Land of Twenty Shrines hiện thành thẻ"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>: các unit, đọc từ những thư mục game vốn đã có</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="Một nhân vật của One Sword Sect với các giai đoạn concept, model và animation"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>: concept, model 3D và clip trên cùng một trang</td>
</tr>
</table>

Xem thêm ảnh và clip trong [showcase](docs/showcase.md). Các game này do [2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme) làm.

## Ba kết quả từ bản demo

Làm bằng `concept-art` và model `gemini-nano-banana-2.1`. Đoạn chữ dưới mỗi ảnh là phần mô tả chủ thể trong prompt, chép từ file `round.json` nằm cạnh ảnh; prompt phong cách chung của game được đặt phía trước.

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
</table>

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

## Dùng từ terminal của agent

Chạy một trong các lệnh sau trong repo game của bạn. Lệnh sẽ cài skill dạy agent biết file nào nằm ở đâu.

```sh
npx skills add 2kages/assetcrew                 # mọi agent đọc được skill
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

Lệnh `assetcrew` nằm trong bản clone của bạn: chạy `pnpm run link-cli` ở đó một lần. Sau đó, trong repo game của bạn:

```sh
assetcrew redo              # những gì bạn đã trả lại, kèm ghi chú và file liên quan
assetcrew approved          # những gì game được phép import; --json trả về đường dẫn tuyệt đối
```

Mỗi lần sửa được ghi thành một vòng hoặc phiên bản mới, không bao giờ ghi đè file cũ. [Làm việc từ terminal của agent](docs/guide/agent-workflow.md) hướng dẫn từng bước của quy trình này.

## Đưa game của bạn vào

Trong menu chuyển project, chọn **Nhập game** rồi chọn thư mục. Game để asset trong `asset-studio/` thì không cần cấu hình gì. Với cấu trúc khác, một agent sẽ viết bản ánh xạ, và file của bạn không bị di chuyển. [Đưa game của bạn vào](docs/guide/your-game.md) có đủ từng bước và cấu trúc chuẩn; [`examples/lanternwood`](examples/lanternwood) là một ví dụ hoàn chỉnh.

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

Studio chạy trên máy bạn, chỉ trả lời ở `127.0.0.1`, và giữ trạng thái duyệt trong thư mục riêng của nó. File mới trong game là do agent của bạn tạo ra, không phải studio. Không có gì bị tải lên mạng, trừ khi bạn dùng chat hoặc một công cụ tạo asset có gọi API online.

Tra cứu: [cài đặt, key và biến môi trường](docs/guide/settings-and-help.md) · [các skill cần gì](docs/guide/generating.md#before-you-start) · [viết plugin](docs/plugins.md) · [luật cho agent](docs/sync.md) · [HTTP API](docs/contract.md) · [bảo mật](SECURITY.md)

## Những hạn chế đã biết

- **Agent trong chat.** Đã thử bằng một cuộc chat thật: Claude Code, Codex, Antigravity, Grok và OpenCode. Có trong danh sách nhưng chưa thử: Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe và Amp.
- **Công cụ tạo asset.** Mới chỉ thử với API thật của Runware. `concept-art` có hỗ trợ key OpenAI và Gemini, nhưng chưa được thử với API thật.
- **Windows.** Các bài test tự động đều qua, nhưng chưa có ai dùng hằng ngày. Chọn WSL cho chắc.
- **Map** chỉ có một file hiện tại, không có các phiên bản để so sánh. **Model 3D** chưa có bước duyệt.
- **Phần kiểm tra chỉ đo, không đánh giá.** Mặt, tay và chuyển động thì bạn hãy tự xem.

## Đóng góp

Rất hoan nghênh bạn báo lỗi, viết plugin và gửi pull request. [CONTRIBUTING.md](CONTRIBUTING.md) có cách cài đặt và quy trình để một thay đổi được nhận vào. Nếu bạn review game của mình bằng AssetCrew, có sẵn một mẫu issue để [khoe game](https://github.com/2kages/assetcrew/issues/new/choose).

## Giấy phép

Code theo [giấy phép MIT](LICENSE). Các asset demo trong `examples/lanternwood` theo [CC0 1.0](examples/lanternwood/LICENSE). Bốn game trong showcase không thuộc repo này: tên và hình ảnh của chúng thuộc về chủ sở hữu và không nằm trong phạm vi của giấy phép nào ở trên.
