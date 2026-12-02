# Tidewright

> *The Long Gale has put out every light in the Thrumming Isles. You carry the last flame.*
>
> Cơn Bão Dài đã dập tắt mọi ngọn đèn trên quần đảo Thrumming. Bạn mang ngọn lửa cuối cùng.

**Tidewright** là một game 3D chạy trên trình duyệt: bạn điều khiển một chiếc thuyền buồm nhỏ băng qua biển bão ban đêm để thắp lại các ngọn hải đăng. Toàn bộ game nằm trong **một file `index.html` duy nhất** (~10.300 dòng, ~640 KB): không thư viện, không build, không asset ngoài. Hình ảnh, âm thanh, nhạc và địa hình đều được **sinh bằng code (procedural)** khi chạy.

---

## Mục lục

- [Chạy game](#chạy-game)
- [Nội dung game](#nội-dung-game)
- [Điều khiển](#điều-khiển)
- [Tech stack](#tech-stack)
- [Kiến trúc](#kiến-trúc)
- [Kỹ thuật chi tiết theo module](#kỹ-thuật-chi-tiết-theo-module)
- [Tham số debug (query string)](#tham-số-debug-query-string)
- [Lưu ý khi phát triển](#lưu-ý-khi-phát-triển)

---

## Chạy game

Cần trình duyệt hỗ trợ **WebGL 2** (Chrome, Edge, Firefox, Safari bản mới). Nếu không có, game hiện thông báo thay vì chạy.

```bash
# Cách 1: mở trực tiếp
open index.html

# Cách 2: qua một static server bất kỳ
npx serve .
# hoặc
python3 -m http.server 8000
```

Âm thanh chỉ bật sau tương tác đầu tiên (click/phím), theo chính sách autoplay của trình duyệt.

---

## Bản tối ưu (thư mục `app/`)

`index.html` ở gốc repo là bản gốc một file, giữ nguyên. Bản tối ưu hiệu năng nằm trong `app/` (cùng game, tách module, build bằng Vite) và là bản được deploy lên Vercel: https://tidewright-steel.vercel.app

```bash
npm install
npm run dev            # dev server
npm run build          # -> dist/ (bản deploy)
npm run build:single   # -> dist-single/tidewright.html (một file, mở trực tiếp từ đĩa)
```

Thay đổi chính so với bản gốc:
- **TAA upscaling**: jitter Halton + reprojection theo depth và ma trận thuyền, variance clipping, làm nét RCAS — render cảnh ở độ phân giải thấp nhưng mép vẫn mịn, không vỡ hình.
- **GPU governor**: đo thời gian GPU bằng timer query, tự hạ độ phân giải cảnh / mức chất lượng / 30 fps thay vì thu nhỏ canvas; frame pacing theo tần số màn hình; không render khi tạm dừng.
- Sky vẽ sau cùng với depth test (6.2 → 2.8 ms), pre-compile shader, minify GLSL khi build (bundle ~143 KB gzip).
- Tham số: `?taa=0` tắt TAA, `?msaa=4` bật MSAA (GPU rời), `?fps=` giới hạn fps, `#probe` hiện số liệu GPU.

---

## Nội dung game

### Bối cảnh

Quần đảo **Thrumming Isles** chìm trong một cơn bão kéo dài. Người chơi là một *tidewright* trùm mũ trùm đầu, ngồi lái chiếc thuyền gỗ nhỏ mang theo một chiếc đèn bão ở mũi thuyền: đó là ngọn lửa cuối cùng còn cháy.

### Mục tiêu

1. **Thắp 5 ngọn hải đăng vòng ngoài** trên 5 hòn đảo:
   | Đảo | Ghi chú |
   |---|---|
   | Gull's Rest | đảo thấp phía tây nam |
   | Corrie Skerry | đảo nhiều đỉnh phía tây bắc |
   | Mourn Holm | xa nhất về phía bắc |
   | Saltlathe | phía đông, vách thoải |
   | Thrum Rock | phía đông nam, đá lởm chởm |
2. Mỗi ngọn hải đăng có một **vòng phao (kindling ring)**. Lái thuyền vào giữa vòng, giảm tốc và **giữ phím Space** khoảng 3 giây để mồi lửa.
3. Khi đủ 5 ngọn, cơn bão dồn sức cuối cùng về đảo trung tâm **Lanternhead**. Thắp **The Heartlight** (ngọn đèn trung tâm) sẽ phá tan cơn bão: một vòng sáng lan ra tới tận chân trời, rồi bình minh lên.
4. Sau phần kết, có thể chọn **"Sail on"** để tiếp tục tự do dạo quanh quần đảo đã sáng đèn.

### Cơ chế sinh tồn

- **Dầu đèn (oil):** cạn dần theo thời gian (~7 phút nếu trời không mưa) và cạn nhanh hơn khi mưa. Nạp lại bằng cách vớt các **phao storm-glass** phát sáng trôi trên biển, hoặc thắp một ngọn hải đăng. Đèn tắt thì người chơi được hồi sinh tại ngọn hải đăng gần nhất đã thắp.
- **Thân thuyền (hull):** hư hại khi va vào đá hoặc bờ với tốc độ đủ lớn, và được sửa dần khi neo đậu tại hải đăng đã thắp.
- **The Maw:** một xoáy nước nguy hiểm kéo thuyền vào. Phải giữ buồm và lái cắt ngang dòng chảy.
- **Rìa thế giới:** đi quá xa (~1250 m) thì cơn bão đẩy thuyền quay lại.
- Đá ngầm và các bãi đá hoang (The Teeth, Widow's Comb, Hag Stones, Gannet Stacks) rải rác khắp vùng biển.

### Mô phỏng thuyền buồm

Game mô phỏng việc đi buồm theo lối "arcade nhưng có cơ sở":

- **Góc gió (points of sail):** tốc độ phụ thuộc góc giữa hướng thuyền và hướng gió. Nhanh nhất ở *broad reach* (gió xiên sau, tối đa ~11 m/s).
- **In irons:** không thể đi thẳng ngược gió; buồm phất phơ và thuyền chỉ được đẩy chậm bằng mái chèo (~2,9 m/s).
- **Gybe:** cần buồm tự lật mạn khi gió đổi bên.
- **Lướt sóng:** độ dốc sóng dọc sống thuyền đẩy thuyền tăng/giảm tốc. Thân thuyền nhấp nhô, chúc, nghiêng theo mô hình lò xo–giảm chấn (heave/pitch/roll).
- **Weather director:** điều phối các cơn giật gió (gust), mưa giông (squall), sấm chớp, và cường độ bão giảm dần theo tiến độ (mỗi ngọn đèn được thắp làm bão dịu đi).

### Giao diện

Phong cách **"đồng thau & giấy da" (brass-and-vellum)**: màn hình tiêu đề, HUD dạng la bàn dải băng, đồng hồ dầu/thân thuyền, **hải đồ (sea chart)** vẽ trên canvas 2D, màn hình tạm dừng và phần kết. Có chế độ **cảm ứng** (joystick ảo + nút Kindle) tự bật khi chạm màn hình.

---

## Điều khiển

| Phím | Chức năng |
|---|---|
| `A` / `D` hoặc `←` / `→` | Bẻ lái |
| `W` / `S` hoặc `↑` / `↓` | Kéo thêm buồm / hạ bớt buồm |
| `Space` (giữ) | Mồi lửa hải đăng khi ở trong vòng phao |
| `C` | Mở/đóng hải đồ |
| `M` | Bật/tắt âm thanh (lưu trong `localStorage`) |
| `Esc` / `P` | Tạm dừng |
| `Enter` / `Space` | Bắt đầu ở màn hình tiêu đề |

**Cảm ứng:** ngón cái trái là cần lái (trượt ngang để lái, đẩy lên để thêm buồm), ngón cái phải giữ nút **Kindle**, kéo trên mặt biển để xoay camera.

---

## Tech stack

| Thành phần | Công nghệ |
|---|---|
| Ngôn ngữ | JavaScript thuần (ES2015+, `'use strict'`, IIFE), không framework |
| Đồ họa 3D | **WebGL 2** thuần + **GLSL ES 3.00**, không dùng Three.js/Babylon |
| Hậu kỳ | Render HDR (`RGBA16F`), chuỗi multi-pass framebuffer |
| Âm thanh | **Web Audio API**: tổng hợp 100% bằng code, không file âm thanh, không AudioWorklet |
| UI | DOM + CSS (biến CSS `--tw-*`, `color-mix()`), **SVG inline**, một `Canvas 2D` cho hải đồ |
| Lưu trữ | `localStorage` (chỉ lưu trạng thái tắt tiếng) |
| Build / phụ thuộc | **Không có.** Một file HTML tự chứa, không request mạng nào |

---

## Kiến trúc

Mã nguồn ban đầu được viết thành nhiều module riêng rồi gộp vào một thẻ `<script>`. Ranh giới mỗi module được đánh dấu bằng comment `// ===== xx-name.js =====`. Tiền tố số quyết định thứ tự nạp.

| Module | Dòng (xấp xỉ) | Vai trò |
|---|---|---|
| `00-core.js` | 142 | Namespace `window.TW`, event bus, toán vector, RNG/noise, helper WebGL2, registry GLSL chunk |
| `10-env.js` | 601 | Trạng thái chung `TW.state`, Uniform Buffer Object môi trường, hàm sóng dùng chung CPU/GPU, chunk `<env> <waves> <light> <fog>` |
| `20-sky.js` | 980 | Bầu trời bão: lớp mây, mưa, chớp, bình minh |
| `21-ocean.js` | 1269 | Mặt biển: lưới LOD, sóng Gerstner, bọt, vệt sóng sau thuyền |
| `30-world.js` | 2091 | Đảo, hải đăng, nhà, cầu tàu, vòng phao, phao storm-glass, truy vấn độ cao |
| `40-boat.js` | 3759 | Mô hình thuyền, buồm, đèn, nhân vật (procedural) |
| `41-fx.js` | 4771 | Hạt: mưa, bọt nước, tàn lửa, sương, tia chớp, chim hải âu lúc bình minh |
| `50-post.js` | 5701 | Hậu kỳ: bloom, bộ lọc "tranh sơn dầu" Kuwahara, tonemap, color grade |
| `60-audio.js` | 6353 | Âm thanh bão và nhạc nền thích ứng |
| `70-game.js` | 7466 | Logic game: input, vật lý, thời tiết, tiến trình, camera, mô hình HUD |
| `71-ui.js` | 8847 | Lớp giao diện DOM |
| `90-main.js` | 10165 | Khởi động, vòng lặp khung hình, độ phân giải động, debug override |

### Nguyên tắc thiết kế

- **Một nguồn ghi duy nhất:** chỉ `70-game.js` được ghi vào `TW.state`; các module khác chỉ đọc. UI chỉ ghi vào `TW.game.touch`.
- **Giao tiếp qua event bus** (`TW.emit` / `TW.on`), ví dụ các sự kiện `resize`, `lanternLow`.
- **Chia sẻ GLSL bằng chunk:** các shader `#include` những đoạn chung (`<waves>`, `<fog>`, `<sky>`…). Nhờ đó mặt biển, thuyền, đảo, hạt mưa dùng chung một hàm sóng và một mô hình sương mù.
- **Hàm sóng giống hệt nhau trên CPU và GPU:** vật lý thuyền (CPU) và mặt biển hiển thị (GPU) không bao giờ lệch nhau.
- **Cách ly lỗi:** `90-main.js` bọc mỗi module trong `safe()`. Module nào lỗi liên tục sẽ bị tắt, để một bug không làm sập cả khung hình.
- **Không cấp phát mỗi khung hình:** hạt và buffer được tạo sẵn thành pool.

---

## Kỹ thuật chi tiết theo module

### Bầu trời (`20-sky.js`)
- Lớp mây dày dùng **domain-warped noise** chiếu trên mặt phẳng phối cảnh, kèm lớp mây thấp (scud) trôi nhanh bên dưới tạo **parallax**.
- Khe mây quanh mặt trăng có **viền bạc (silver lining)**, chớp lóe bên trong lớp mây, và màn mưa xiên dưới chân mây.
- Chuyển cảnh từ đêm chàm sang **bình minh hồng đào → xanh nhạt**.
- Tốc độ trôi mây được tích phân trên CPU để có thể bám theo cường độ bão.
- Khi Heartlight được thắp, một **mặt sóng ánh sáng hình tròn** lan ra (~70 m/s), xé toạc lớp mây.

### Mặt biển (`21-ocean.js`)
- **Lưới clipmap:** các vòng vuông đồng tâm bám theo camera và *snap* vào lưới thế giới để đỉnh không bị "bơi". Toàn bộ vẽ trong **một draw call**.
- Dịch chuyển đỉnh bằng **tổng sóng Gerstner**.
- **Normal chi tiết** lấy từ texture biển động được **bake sẵn, lặp được, có mipmap**, lấy mẫu ở 4 tỉ lệ cuộn theo gió.
- **Bọt sóng** tính từ **Jacobian giải tích** của phép dịch Gerstner (hiện tại và ~1,3 s trước), rồi cắt thành ren bằng một texture bọt đã cân bằng histogram.
- Phản xạ **Fresnel**, ánh lấp lánh của trăng, mặt trời, đèn và hải đăng, đỉnh sóng màu ngọc lục bảo khi ngược sáng.
- **Vệt sóng hình chữ V** sau thuyền dựa trên lịch sử quỹ đạo, cùng bóng tiếp xúc cho thân thuyền "ngồi" vào nước.
- Sóng vỗ bờ, xoáy The Maw và vòng gợn do giọt mưa.

### Thế giới (`30-world.js`)
- Đảo dạng **heightfield** sinh từ tham số thiết kế tay (đỉnh, vách đá, sống núi, cao nguyên, bậc thềm, nhiễu).
- Cột đá biển, vòm đá, hải đăng (họa tiết sọc riêng từng tháp), nhà người gác đèn, cầu tàu.
- Tia sáng hải đăng dạng **volumetric cone**.
- Cung cấp hàm **truy vấn độ cao nhanh trên CPU** cho va chạm và texture bản đồ cho hải đồ.

### Thuyền (`40-boat.js`)
- Thuyền **clinker-built** (ván chồng mí) hai đầu nhọn dài 6,2 m, buồm lug màu nâu đỏ (tanbark), đèn bão treo trên móc sắt ở mũi.
- Toàn bộ hình học sinh từ **đường cong thân tàu (hull lines)** theo tham số `u` (đuôi→mũi), `v` (sống→mạn).

### Hiệu ứng (`41-fx.js`)
- Mọi hạt dùng **instanced rendering** với buffer xen kẽ (interleaved), pool cố định.
- Mưa, bụi nước, tàn lửa, đốm sáng khi mồi lửa, quầng sáng đèn, tia chớp, sương mù, đàn hải âu lúc bình minh.

### Hậu kỳ "tranh sơn dầu" (`50-post.js`)

Đây là điểm nhấn thị giác của game: hình ảnh trông như tranh vẽ.

```
scene (RGBA16F + depth)
 ├─ pre       : chuyển sang "paint space" (Reinhard theo độ sáng → căn bậc hai), mipmap
 ├─ tensor    : structure tensor Sobel + bán kính nét cọ theo độ sâu        [nửa độ phân giải]
 ├─ blur H/V  : Gaussian 9-tap; giải hướng nét & độ dị hướng → texture "flow"
 ├─ kuwahara  : bộ lọc Kuwahara tổng quát, dị hướng, 8 sector, định hướng theo flow
 ├─ bloom     : chuỗi downsample 13-tap (Karis) + upsample tent 9-tap
 └─ composite : paint + bloom → exposure → tonemap → grade → vân vải canvas / impasto / cọ khô
                → vignette → fade → dither → gamma
```

- Phần sáng quá ngưỡng (ngọn lửa, đèn) được tách riêng và đặt lại lên trên **không qua lọc**, như một nét màu nguyên chất, đồng thời làm nguồn cho bloom.
- Có thể tắt hiệu ứng painterly (bỏ qua toàn bộ các pass lọc).

### Âm thanh (`60-audio.js`)
- **Không dùng file âm thanh nào:** gió, biển, mưa, sấm, tiếng thuyền, xoáy Maw đều tổng hợp từ oscillator và noise.
- Nhạc nền thích ứng **"The Tidewright's Air"**: nhịp 6/8, chuyển từ **D Dorian sang D major** khi game tiến triển; cello, đàn hạc và dàn dây được voice-lead bằng tay.
- Chuỗi xử lý: HP 28 Hz → compressor → muffle LP → soft clip → master, có **reverb convolver** và **ducking** nhạc.
- Khoảnh khắc "nín thở" trước khi Heartlight bắt lửa: thời tiết giảm ~24 dB, âm thanh như chìm dưới nước, nhạc lặng đi.
- Toàn bộ graph nằm trong `Engine(ctx)`, nên có thể render bằng **`OfflineAudioContext`** để tự đo mức âm lượng (`TW.audio.selfTest`).

### Logic game (`70-game.js`)
- Bảng tinh chỉnh `T` tập trung mọi hằng số (tốc độ, độ lái, lò xo nhấp nhô, thời gian dầu…).
- **Camera rig** có góc máy điện ảnh riêng cho màn tiêu đề và khoảnh khắc thắp Heartlight, kèm điều chỉnh phơi sáng.
- Hệ thống **gợi ý (hint)** theo ngữ cảnh: hướng dẫn lần đầu, cảnh báo dầu thấp, in irons, The Maw…
- Có **autopilot** dùng cho kiểm thử tự động (lái theo mục tiêu, dò đá bằng "râu", tự thoát in irons).

### Vòng lặp chính (`90-main.js`)
- **Độ phân giải động:** đo thời gian khung hình, giảm/tăng `scale` theo bước 0,05–0,1. Tự nhận biết khi trình duyệt giới hạn ~30 fps (Safari trong iframe, chế độ tiết kiệm pin) để không hạ độ phân giải vô ích.
- Ngân sách canvas ~2,6 MP trên desktop, ~2 MP trên thiết bị cảm ứng. `devicePixelRatio` bị giới hạn ở 2.
- Thêm `#probe` vào URL để hiện fps, scale, tier và GPU khi kiểm tra trên thiết bị thật.

---

## Tham số debug (query string)

Tất cả đều tùy chọn và chỉ phục vụ phát triển. Ví dụ: `index.html?storm=0.3&dawn=1&autostart`

| Tham số | Tác dụng |
|---|---|
| `autostart` | Bỏ qua màn hình tiêu đề |
| `storm`, `rain`, `dawn`, `flash`, `vortex` | Ép giá trị thời tiết (0..1) |
| `time`, `freeze` | Đặt / đóng băng thời gian |
| `lit=N` | Coi như đã thắp N ngọn hải đăng |
| `oil` | Mức dầu ban đầu |
| `boat=x,z[,heading]` | Vị trí thuyền |
| `cam=px,py,pz,tx,ty,tz[,fov]` | Camera cố định |
| `hearthush`, `heartt` | Tua tới khoảnh khắc thắp Heartlight |
| `scale` | Cố định độ phân giải render (tắt auto) |
| `uidemo=title\|hud\|kindle\|chart\|pause\|lanternout\|ending` | Dựng sẵn từng màn hình UI để chụp |
| `uitouch` | Ép giao diện cảm ứng |
| `only`, `without` | Chỉ chạy / loại bỏ một số module |
| `gauto`, `gtest`, `glog`, `gpos`, `ghead`, `gsail`, `gcam` | Autopilot và log kiểm thử của module game |
| `audiodebug`, `oceandbg`, `pdb`, `nofloat`, `nowarm`, `irons` | Các cờ debug riêng của từng module |

---

## Lưu ý khi phát triển

- **Đừng xóa cặp thẻ `</head>` / `</body>`.** Các dev server có auto-reload (như VS Code Live Server) chèn script vào trước `</body>`. Nếu thiếu thẻ này, chúng chèn vào trước `</svg>` đầu tiên, vốn nằm *trong chuỗi JavaScript*, và làm hỏng toàn bộ script.
- Khi sửa, giữ đúng ranh giới module và quy ước "chỉ `70-game.js` ghi `TW.state`".
- Kiểm tra nhanh cú pháp JS:
  ```bash
  python3 -c "s=open('index.html').read(); a=s.index('<script>')+8; b=s.rindex('</script>'); open('/tmp/tw.js','w').write(s[a:b])" && node --check /tmp/tw.js
  ```
