# Trợ lý kiểm thử

Tool chạy trong terminal: quét dự án web, chạy unit, integration và E2E test, tìm chỗ giao diện bị vỡ, so trang với ảnh thiết kế, rồi xuất báo cáo HTML và Excel. Bạn cũng có thể trò chuyện bằng tiếng Việt để nhờ AI đề xuất và viết test. AI chỉ được gọi khi bạn nhờ; chạy test không tốn token.

## Tải về và chạy trên Windows (không cần biết code)

1. **Tải về:** [tải file ZIP](https://github.com/vuthanhbinh99/Testing/archive/refs/heads/main.zip). Không cần tài khoản GitHub.
2. **Giải nén:** bấm chuột phải vào file ZIP vừa tải, chọn **Extract All...**, rồi bấm **Extract**. Phải giải nén thì tool mới chạy được.
3. **Mở tool:** vào thư mục vừa giải nén, bấm đúp vào file **start**. Nếu Windows cảnh báo vì file được tải từ mạng, bấm **More info** rồi **Run anyway**, hoặc bấm **Run**. Chỉ làm vậy khi bạn tải từ đúng đường dẫn ở bước 1.
4. **Cài lần đầu:** nếu máy chưa có Node.js, tool hỏi có cài không, gõ `c` rồi nhấn Enter. Tool tự tải thêm các thư viện cần dùng, mất vài phút và cần có mạng.
5. **Nhập địa chỉ trang web** cần kiểm tra, ví dụ `https://example.com`, rồi nhấn Enter.
6. **Gõ `/run`** để kiểm tra. Xong thì gõ `/report` để mở báo cáo, `/exit` để thoát.

Lần sau chỉ cần bấm đúp vào **start** rồi nhấn Enter để mở lại trang lần trước.

Test và báo cáo của mỗi trang nằm trong thư mục `Testkit` ở thư mục người dùng của bạn, ví dụ `C:\Users\your-name\Testkit\example.com`. Tải bản mới của tool về không làm mất các file này.

| Gặp vấn đề | Cách xử lý |
|---|---|
| Báo "Chưa giải nén" | Làm lại bước 2, rồi mở file **start** trong thư mục đã giải nén |
| Không cài được Node.js | Vào [nodejs.org](https://nodejs.org), tải bản LTS về cài, rồi mở lại **start** |
| Không cài được thư viện | Kiểm tra mạng rồi mở lại **start** |
| Báo không mở được trình duyệt | Cài Microsoft Edge hoặc Google Chrome |
| Báo không kết nối được trang web | Thử mở địa chỉ đó bằng trình duyệt trước. Trang chạy trên máy lập trình viên thì cần họ bật lên |

## Dành cho lập trình viên

Cần Node.js 22 trở lên và trình duyệt Edge hoặc Chrome.

```powershell
git clone https://github.com/vuthanhbinh99/Testing.git
cd Testing
npm install
node testkit.js "D:\my-project"
```

Bỏ trống đường dẫn thì tool dùng thư mục hiện tại. Đang đứng trong thư mục của tool thì tool hỏi bạn muốn kiểm tra dự án nào.

## Các lệnh

Gõ trong cửa sổ của tool:

| Lệnh | Việc làm |
|---|---|
| `/scan [thư mục]` | Tìm công cụ test và file test trong dự án |
| `/run` | Chạy tất cả và xuất báo cáo |
| `/run unit`, `/run integration`, `/run e2e` | Chỉ lấy một loại test |
| `/run e2e show` | Hiện cửa sổ trình duyệt để xem tool thao tác |
| `/run ui` | Chỉ kiểm tra giao diện |
| `/run design` | Chỉ so trang với ảnh thiết kế |
| `/approve` | Nhận ảnh giao diện của lần chạy gần nhất làm ảnh chuẩn |
| `/report` | Mở báo cáo gần nhất |
| `/init http://localhost:3000` | Tạo cấu hình và một test E2E mẫu |
| `/ai` | Xem AI đang dùng và số token của phiên này |
| `/ai claude`, `/ai chatgpt`, `/ai gemini` | Chọn AI và model |
| `/help` | Xem các lệnh |
| `/exit` | Thoát |

Đang chạy test hoặc chờ AI thì nhấn Ctrl+C để dừng.

## Nhờ AI viết test

**Bước 1. Đặt key.** Mở phần "Edit environment variables for your account" của Windows, thêm một biến rồi mở lại terminal:

| AI | Biến môi trường |
|---|---|
| Claude | `ANTHROPIC_API_KEY`, hoặc đăng nhập bằng `ant auth login` ([cài công cụ ant](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) |
| ChatGPT | `OPENAI_API_KEY` |
| Gemini | `GEMINI_API_KEY` |

**Bước 2. Chọn AI.** Gõ `/ai claude`, `/ai chatgpt` hoặc `/ai gemini`. Tool hiện danh sách model để bạn chọn, hoặc gõ thẳng tên: `/ai claude claude-opus-5-6`. Lựa chọn được lưu trong `.testkit/ai.json` ở thư mục người dùng của bạn. Key không được lưu.

**Bước 3. Gõ yêu cầu**, ví dụ:

- `viết test cho chức năng đăng nhập`
- `vì sao test vừa rồi lỗi?`
- `chạy unit test`, `kiểm tra giao diện`, `so với bản thiết kế` (câu ra lệnh đơn giản như vậy không gọi AI)

AI đề xuất danh sách test, bạn chọn test cần viết, xem nội dung rồi mới lưu. Mỗi yêu cầu xong, tool báo số token đã dùng.

**Giới hạn đặt cho AI:** chỉ được tạo file test mới trong dự án. Tool chặn việc sửa mã nguồn, ghi đè file có sẵn và ghi ra ngoài dự án. Khi bạn đồng ý chạy thử, test do AI viết chạy trên máy bạn như mọi đoạn mã khác, nên hãy xem nội dung trước khi lưu.

**Những gì được gửi đi:** câu bạn gõ, danh sách file, lỗi của lần chạy gần nhất và các file mã nguồn mà AI cần đọc. Tool hiện tên từng file được gửi. File `.env`, file cấu hình và file có vẻ chứa key không được gửi, nhưng tool không nhận ra được mọi loại bí mật, nên đừng ghi mật khẩu trong mã nguồn.

Tool hỏi bạn trước khi gửi tới một máy chủ lần đầu, và cảnh báo nếu đó không phải máy chủ của chính hãng. Địa chỉ khác được lấy từ `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL` hoặc `GOOGLE_GEMINI_BASE_URL`.

## Chạy thử với dự án mẫu

Mở terminal thứ nhất để chạy trang mẫu:

```powershell
npm start --prefix examples/web-js
```

Mở terminal thứ hai, rồi gõ `/run`:

```powershell
node testkit.js examples/web-js
```

Lần đầu trên máy khác, cần chạy `npm install` trong `examples/web-js` và `composer install` trong `examples/web-php`.

## Công cụ test được hỗ trợ

Tự nhận ra: **Vitest, Jest, Playwright, PHPUnit, Pest**. Dự án có nhiều phần, ví dụ `frontend` và `backend`, vẫn quét được trong một lần.

Công cụ khác (pytest, Maven, Gradle, .NET...) cần khai báo trong `testkit/config.yaml` của dự án. Công cụ đó phải xuất được kết quả dạng JUnit XML:

```yaml
url: http://localhost:3000
tools:
  - name: pytest
    command: python -m pytest --junitxml=results.xml
    results: results.xml        # một file, hoặc thư mục chứa các file .xml
    dir: backend                # không bắt buộc: thư mục để chạy lệnh
    type: unit                  # không bắt buộc: unit, integration, e2e
```

Tool đoán loại test theo tên thư mục hoặc tên file: có `integration` hoặc `Feature` là integration, có `e2e` là E2E, còn lại là unit.

## Viết test E2E

Mỗi file `.yaml` trong `testkit/e2e` là một test. Tên thao tác viết bằng tiếng Anh, còn chữ trên trang thì ghi đúng như trang hiển thị.

```yaml
name: Correct login opens the home page
steps:
  - open: /login
  - fill: Email
    value: an@example.com
  - fill: Mật khẩu
    value: ${TEST_PASSWORD}
  - click: Đăng nhập
  - expectText: Xin chào
```

| Thao tác | Ý nghĩa |
|---|---|
| `open` | Mở trang, tính từ `url` trong cấu hình |
| `click` | Bấm nút, link hoặc chữ |
| `fill`, `select` | Nhập vào ô hoặc chọn trong danh sách, cần thêm `value` |
| `check`, `uncheck` | Đánh dấu hoặc bỏ đánh dấu ô chọn |
| `press` | Nhấn phím, ví dụ `Enter`, `Tab` |
| `expectText`, `expectNoText` | Kiểm tra trang có hoặc không có chữ này |
| `expectVisible` | Kiểm tra một phần tử có hiển thị |
| `expectUrl` | Kiểm tra địa chỉ trang có chứa chữ này |
| `checkUi` | Kiểm tra giao diện của màn hình đang mở, ghi kèm một tên, ví dụ `Cart` |
| `checkDesign` | So màn hình đang mở với một ảnh trong `testkit/designs`, ví dụ `cart.png` |

- **Mật khẩu:** viết `${VAR_NAME}` để lấy từ biến môi trường. Giá trị thật không xuất hiện trong chữ của báo cáo, nhưng ảnh chụp lúc lỗi vẫn cho thấy những gì hiện trên trang.
- **`expectNoText`:** đạt ngay khi chữ đó không có trên trang, nên hãy đặt sau một bước `expectText`.
- **Giao diện hay thay đổi:** ghi nhiều cách tìm, tool thử lần lượt và cảnh báo khi phải dùng cách dự phòng. Các cách: `testId`, `role` kèm `name`, `label`, `placeholder`, `text`, `css`.

```yaml
  - click: { testId: btn-login, role: button, name: Đăng nhập }
```

Nếu một cách tìm ra nhiều phần tử, tool không đoán mà chuyển sang cách khác. Không cách nào tìm ra đúng một phần tử thì test bị lỗi.

## Kiểm tra giao diện

Tool mở trang ở ba cỡ màn hình (điện thoại 375px, máy tính bảng 768px, máy tính 1280px) và đo ngay trên trang, không dùng AI.

**Lỗi tìm được mà không cần chuẩn bị gì:**

- Trang trắng, trang trả về lỗi, thiếu thẻ viewport trên điện thoại.
- Trang bị tràn ngang, chữ bị cắt, nội dung lọt ra ngoài màn hình hoặc tràn khỏi khung.
- Chữ đè lên chữ; nút, link hoặc chữ bị phần khác che mất.
- Ảnh hỏng, chữ gần như trùng màu nền.

Trường hợp có thể do cố ý, ví dụ thanh cookie che cuối trang, chỉ là cảnh báo. Lỗi JavaScript và file không tải được cũng là cảnh báo.

**Lệch bố cục và sai màu so với trước** cần một ảnh chuẩn do bạn duyệt:

1. Chạy `/run ui`, mở báo cáo và bấm "Xem ảnh" ở từng trang.
2. Ảnh đã đúng thì gõ `/approve`, hoặc `/approve /cart` để duyệt riêng một trang.
3. Từ lần chạy sau, tool báo lỗi khi trang khác ảnh đã duyệt và tô rõ chỗ khác. Nếu bạn cố ý đổi giao diện, chạy lại rồi gõ `/approve`.

Ảnh chuẩn nằm trong `testkit/baselines`, nên đưa vào git cùng dự án. Hai máy khác nhau có thể vẽ chữ hơi khác, vì vậy hãy duyệt và so sánh trên cùng một máy.

**Chọn trang.** Mặc định tool kiểm tra các trang mà test E2E mở. Chưa có test E2E thì tool kiểm tra trang chủ. Muốn tự chọn, ghi trong `testkit/config.yaml`:

```yaml
url: http://localhost:3000
ui:
  pages: [/, /products, /cart]
  screens: [375, 1280]       # chiều rộng, tính bằng px
  ignore: [.clock, "#ads"]   # phần luôn thay đổi, ghi bằng bộ chọn CSS
```

**Trang phải đăng nhập hoặc thao tác mới thấy:** thêm bước `checkUi` vào test E2E, sau các bước dẫn tới trang đó:

```yaml
  - click: Đăng nhập
  - expectText: Xin chào
  - checkUi: Home after login
```

## So với bản thiết kế

Tool mở trang ở đúng chiều rộng của ảnh thiết kế, tìm từng dòng chữ, nút, khung và ảnh của trang trong ảnh đó rồi chỉ ra chỗ lệch. Việc này không dùng AI.

1. Xuất bản thiết kế ra ảnh PNG hoặc JPG, mỗi trang một ảnh, rồi đặt vào `testkit/designs`. Nên dùng PNG vì JPG làm sai màu chữ.
2. Ghi ảnh nào thuộc trang nào trong `testkit/config.yaml`:

```yaml
design:
  pages:
    /: home.png
    /cart: [cart.png, cart-mobile@2x.png]
  tolerance: 4     # số px được phép lệch, không ghi thì là 4
```

3. Gõ `/run design`. Báo cáo đặt trang và bản thiết kế cạnh nhau, cùng một số là cùng một chỗ.

**Cỡ ảnh:** ảnh xuất gấp đôi hoặc gấp ba phải có đuôi `@2x` hoặc `@3x` trong tên, ví dụ `cart@2x.png`. Cách khác là ghi chiều rộng màn hình: `/cart: { image: cart.png, screen: 390 }`.

| Báo lỗi | Chỉ cảnh báo |
|---|---|
| Lệch vị trí, sai cỡ chữ | Chữ hoặc ảnh có nội dung khác thiết kế, vì dữ liệu thật thường khác dữ liệu mẫu |
| Khung, nút, ô nhập sai chiều rộng hoặc chiều cao | Trang có thêm phần mà thiết kế không có |
| Sai màu nền, màu chữ | Trang dài hơn ảnh thiết kế |
| Thiết kế có mà trang không có, kể cả màu nền của một khu vực | |

Trang phải đăng nhập mới thấy thì dùng bước `checkDesign: image-name.png` trong test E2E. Phần ghi ở `ignore` của mục `ui` cũng được bỏ qua ở đây.

## Báo cáo

Mỗi lần chạy tạo một thư mục mới trong `testkit/reports` của dự án, git tự bỏ qua. Tool không tự xóa báo cáo cũ.

## Chạy trong CI

```powershell
node testkit.js run unit --project "D:\my-project"
```

Mã thoát: `0` là đạt, `1` là có lỗi, `2` là gọi sai lệnh hoặc cấu hình sai.

## Giới hạn hiện tại

- Tool không tự khởi động trang web, bạn cần bật trang trước khi chạy E2E, kiểm tra giao diện và so với thiết kế.
- `/run unit` vẫn chạy cả công cụ có chứa unit test, rồi chỉ lấy kết quả unit.
- E2E chưa hỗ trợ nhiều tab, iframe, tải file lên và hộp thoại.
- AI chưa nhìn thấy trang đang chạy, chỉ đọc mã nguồn. Test E2E do AI viết có thể cần sửa tên nút hoặc ô nhập.
- AI chỉ tạo file mới, chưa sửa được test đã có.
- Kiểm tra giao diện chỉ xem những gì hiện ra khi mở trang. Menu xổ xuống, hộp thoại và trạng thái khi rê chuột cần một bước E2E để mở ra trước.
- Trang rất dài: tool chỉ chụp 12.000px đầu, và chỉ đo phần đầu nếu quá nhiều nội dung (khi đó có cảnh báo).
- Tool đo bằng quy tắc nên vẫn có thể báo nhầm. Dùng `ignore` cho phần bạn đã xem và thấy ổn.
- So với bản thiết kế: chưa so được góc bo tròn, bóng đổ, nét đậm nhạt và tên phông chữ. Màu chữ và cỡ chữ trong thiết kế là số ước lượng từ ảnh.
- Trang dùng phông chữ khác bản thiết kế thì kết quả kém chính xác, vì tool nhận ra chữ theo hình dáng.
- Chưa đọc trực tiếp được file Figma, Photoshop hay PDF, cần xuất ra ảnh trước.

## Phát triển tool

```powershell
npm test
```

Thêm công cụ test mới: thêm một mục vào `RUNNERS` trong `src/runners.js`.
