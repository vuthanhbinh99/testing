// Trang vỡ phải bị bắt, trang lành không được báo oan. Chạy trong trình duyệt thật.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { checkPages, html, startSite } from './ui-helpers.js';

const DOT = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="teal"/></svg>';

// Mỗi trang có đúng một chỗ vỡ: [nội dung, CSS, lỗi phải thấy]
const BROKEN = {
  'tran-ngang': ['<div class="bang">Bảng giá</div>', '.bang{width:2000px;background:#eee}', /Trang tràn ngang \d+px.*khối "Bảng giá" \(div\.bang\)/],
  'chu-dai-tran-ngang': [`<p>${'a'.repeat(400)}</p>`, '', /Trang tràn ngang/],
  'chu-tran-nut': ['<button>Đăng ký nhận khuyến mãi</button>', 'button{width:80px;white-space:nowrap;border:1px solid;padding:0;text-align:left}', /Tràn ra ngoài khung của nó \d+px: chữ "Đăng ký nhận khuyến mãi"/],
  'chu-tran-the': ['<div class="the"><p>Dòng một</p><p>Dòng hai</p><p>Dòng ba</p></div>', '.the{height:60px;background:#fde}', /Tràn ra ngoài khối.*div\.the/],
  'nut-tran-the': ['<div class="the"><button>Mua</button></div>', '.the{width:100px;border:1px solid}button{width:140px}', /Tràn ra ngoài khối.*: nút "Mua"/],
  'cat-chu': ['<div class="ten">Nguyễn Hoàng Phương Thảo</div>', '.ten{width:90px;overflow:hidden;white-space:nowrap}', /Chữ bị cắt mất \d+px chiều ngang/],
  'cat-nua-dong': ['<h2>Tiêu đề</h2>', 'h2{height:14px;overflow:hidden;line-height:24px;margin:0}', /Chữ bị cắt mất \d+px chiều cao/],
  'mep-trai': ['<p>Giới thiệu công ty</p>', 'p{margin-left:-60px}', /Bị cắt \d+px ở mép trái/],
  'che-link-nhieu-dong': ['<div class="o"><a href="#t">Tóm tắt<br>Dòng cuối dài nhất</a><div class="phu"></div></div>', '.o{position:relative;width:200px;line-height:20px}.phu{position:absolute;inset:0}', /không bấm được: liên kết "Tóm tắt/],
  'mep-tren': ['<p>Giới thiệu công ty</p>', 'p{margin-top:-28px}', /Bị cắt \d+px ở mép trên/],
  'mep-phai': ['<p>Giới thiệu công ty</p>', 'body{overflow-x:hidden}p{width:3000px;text-align:right;transform:translateX(-1700px)}@media(max-width:1000px){p{width:300px;text-align:left;margin-left:calc(100vw - 80px);transform:none;white-space:nowrap}}', /ở mép phải màn hình/, 375],
  'de-chu': ['<p>Tổng tiền thanh toán</p><p class="gia">1.250.000đ</p>', 'p{margin:0}.gia{margin-top:-24px}', /Hai đoạn chữ đè lên nhau: chữ "Tổng tiền thanh toán".*"1\.250\.000đ"/],
  'nut-bi-che': ['<div class="khung"><button>Thanh toán</button><div class="che"></div></div>', '.khung{position:relative;height:60px}.che{position:absolute;inset:0;width:200px}', /Bị khối \(div\.che\) che mất, không bấm được: nút "Thanh toán"/],
  'thanh-co-dinh-che': ['<header>Menu</header><h1>Khuyến mãi</h1>', 'header{position:fixed;top:0;left:0;right:0;height:70px;background:#fff}h1{margin:0}', /Bị khối "Menu" \(header\) che mất: chữ "Khuyến mãi"/],
  'anh-hong': ['<img src="/khong-co.png" alt="Ảnh sản phẩm">', '', /Ảnh không hiện được: ảnh "Ảnh sản phẩm"/],
  'trung-mau': ['<p>Còn 3 sản phẩm</p>', 'body{background:#fff}p{color:#fdfdfd}', /Chữ gần như trùng màu nền/],
  'thieu-css': ['<link rel="stylesheet" href="/mat.css"><p>Chào</p>', '', /Không tải được file CSS: .*mat\.css \(HTTP 404\)/],
  'trang-trang': ['<div id="app"></div><script>khongCo()</script>', '', /Trang trắng/],
};

// Các kiểu trình bày hợp lệ nhưng dễ bị nhầm là vỡ. Tất cả nằm trên một trang.
const HEALTHY = html(
  `<header>Cửa hàng <a href="#gio">Giỏ hàng <span class="huy-hieu">3</span></a></header>
  <main>
  <h1>Sản phẩm mới</h1><span class="chi-doc">Chỉ dành cho trình đọc màn hình</span>
  <p class="ba-cham">Tên sản phẩm rất dài nên cố ý cắt bằng dấu ba chấm cho gọn, người thiết kế muốn vậy mà</p>
  <p class="hai-dong">Mô tả dài cố ý chỉ hiện hai dòng. Mô tả dài cố ý chỉ hiện hai dòng. Mô tả dài cố ý chỉ hiện hai dòng. Mô tả dài cố ý chỉ hiện hai dòng. Mô tả dài cố ý chỉ hiện hai dòng.</p>
  <div class="cuon"><table><tr><td>Cột một rất rộng</td><td>Cột hai rất rộng</td><td>Cột ba rất rộng</td><td>Cột bốn rất rộng</td><td>Cột năm rất rộng</td></tr></table></div>
  <div class="bia"><img src='${DOT}' alt=""><h2>Chữ trắng trên ảnh</h2></div>
  <div class="bia2"><h2>Chữ trắng trên nền màu</h2></div>
  <div class="menu-an">Menu trượt nằm ngoài màn hình</div>
  <details><summary>Câu hỏi thường gặp</summary><p>Nội dung ẩn</p></details>
  <div class="dong"><p>Phần đang thu gọn</p></div>
  <label class="cong-tac"><input type="checkbox"><i></i> Nhận tin</label>
  <div class="o"><input placeholder="Tìm kiếm"><svg width="16" height="16"><circle cx="8" cy="8" r="6"/></svg></div>
  <div class="chu-chay"><span>Miễn phí giao hàng toàn quốc cho đơn từ 300.000đ</span></div>
  <div class="the"><span class="nhan">Giảm 20%</span><p>Áo thun</p><button>Mua ngay</button></div>
  <p class="sat">Dòng chữ có khoảng cách dòng rất sát nhau, dòng chữ có khoảng cách dòng rất sát nhau, dòng chữ có khoảng cách dòng rất sát nhau</p>
  <button disabled>Hết hàng</button>
  <a class="video" href="#v"><img src='${DOT}' alt="Video"></a><button class="phat">▶</button>
  <div class="bang-chuyen"><div class="ray"><p>Ảnh bìa số một</p><p>Ảnh bìa số hai</p><p>Ảnh bìa số ba</p></div></div>
  <div class="bang-chuyen ke"><div class="ray"><a href="#1">Bài đầu</a><a href="#2">Bài kế tiếp</a></div><button class="toi-tiep">›</button></div>
  <img class="anh-cho" src="data:text/plain,x" alt="Ảnh động">
  <div class="tom-tat"><a href="#t">Tóm tắt<br>Dòng cuối dài nhất</a><div class="cham"></div></div>
  <p class="hep">Xem thêm ở <a href="#x">Hà Nội Thủ đô</a><sup><a href="#y">[1]</a></sup> nhé</p>
  <div class="cao"></div><section class="tre"><div class="toi"><p>Chữ sáng trên nền tối, vẽ sau</p></div></section><p>Cuối trang</p>
  <script>const anh=document.querySelector('.anh-cho');let hen;new IntersectionObserver(([e])=>{clearTimeout(hen);if(e.isIntersecting)hen=setTimeout(()=>anh.replaceWith(Object.assign(document.createElement('canvas'),{className:'anh-cho cao-hon'})),700)}).observe(anh)</script>
  </main>
  <div class="cookie">Trang này dùng cookie <button>Đồng ý</button></div>`,
  `body{padding:0}main{padding:16px}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ccc;padding:12px 16px;z-index:5}
  header a{position:relative}.huy-hieu{position:absolute;top:-8px;right:-14px;background:#c00;color:#fff;border-radius:9px;font-size:11px;padding:0 5px}
  .chi-doc{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .ba-cham{width:200px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .hai-dong{width:220px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .cuon{overflow-x:auto;border:1px solid #ccc}td{min-width:220px}
  .bia{position:relative;height:100px}.bia img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.bia h2{position:relative;color:#fff;margin:0}
  .bia2{background:linear-gradient(#036,#069)}.bia2 h2{color:#fff}
  .menu-an{position:fixed;top:0;left:0;width:240px;height:100%;background:#eee;transform:translateX(-100%)}
  .dong{max-height:0;overflow:hidden}
  .cong-tac{position:relative;display:inline-block;padding-left:44px}.cong-tac i{position:absolute;left:0;top:2px;width:36px;height:20px;background:#888;border-radius:10px}
  .o{position:relative;width:200px}.o input{width:100%;box-sizing:border-box;padding-right:30px}.o svg{position:absolute;right:8px;top:6px;pointer-events:none}
  .chu-chay{overflow:hidden;white-space:nowrap;width:180px}.chu-chay span{display:inline-block;animation:chay 5s linear infinite}@keyframes chay{to{transform:translateX(-100%)}}
  .the{position:relative;border:1px solid #ccc;width:180px;margin-top:24px;padding:16px;box-sizing:border-box}.nhan{position:absolute;top:-12px;left:-6px;background:#c00;color:#fff;padding:0 8px}
  main{padding-bottom:90px}.sat{line-height:1;width:220px}.cao{height:1500px}
  .video{display:block;width:200px;height:110px;background:#ddd;margin-top:12px}.video img{width:100%;height:100%}.phat{position:relative;top:-70px;left:85px;width:30px;height:30px;padding:0}
  .bang-chuyen{overflow:hidden;width:200px}.ray{display:flex;transform:translateX(-40px)}.ray p{flex:0 0 150px}
  .ke{position:relative;margin-top:12px}.ke .ray{transform:translateX(0)}.ke a{flex:0 0 180px;height:60px}.toi-tiep{position:absolute;right:0;top:0;width:24px;height:60px;padding:0}
  .anh-cho{display:block;width:200px;height:60px}.cao-hon{height:95px}.tom-tat{position:relative;width:200px;line-height:20px;margin-top:12px}.cham{position:absolute;left:0;right:0;bottom:0;height:20px}
  .hep{width:130px}.tre{content-visibility:auto;contain-intrinsic-size:100px}.toi{background:#111;color:#fafafa}
  .cookie{position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:12px}`,
);

let site;
before(async () => {
  const brokenPages = Object.entries(BROKEN).map(([name, [body, css]]) => [`/${name}`, html(body, css)]);
  site = await startSite({
    ...Object.fromEntries(brokenPages),
    '/lanh': HEALTHY,
    '/thanh-duoi': html('<div class="cao"></div><p>Dòng một</p><p>Dòng hai</p><div class="cookie">Dùng cookie <button>Đồng ý</button></div>', '.cao{height:1500px}p{margin:0}.cookie{position:fixed;bottom:0;left:0;right:0;height:90px;background:#222;color:#fff}'),
    '/web-component': html('<nut-bam><b>Đăng nhập</b> Vào ngay</nut-bam><script>customElements.define("nut-bam",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"open"}).innerHTML="<style>button{width:34px;height:34px;overflow:hidden;position:relative}span{position:absolute;top:60px}i{position:absolute;inset:4px;background:teal}</style><button><i></i><span><slot></slot></span></button>"}})</script>'),
  });
});
after(() => site.close());

describe('quy tắc giao diện', { timeout: 100_000 }, () => {
  test('trang vỡ: mỗi kiểu vỡ đều bị bắt và mô tả đúng', async (t) => {
    const { run } = await checkPages(t, site.url, Object.keys(BROKEN).map((name) => `/${name}`), '  màn hình: [375, 1280]\n');
    assert.deepEqual(run.problems, []);
    for (const [name, [, , expected, onlyWidth]] of Object.entries(BROKEN)) {
      const results = run.results.filter((r) => r.name.startsWith(`/${name} `) && (!onlyWidth || r.screen.width === onlyWidth));
      assert.ok(results.length, name);
      for (const result of results) {
        assert.equal(result.status, 'fail', `${result.name} không bị bắt. Cảnh báo: ${result.warnings}`);
        assert.match(result.error, expected, result.name);
      }
    }
  });

  test('trang lành: không báo oan ở cỡ màn hình nào', async (t) => {
    const { run } = await checkPages(t, site.url, ['/lanh']);
    assert.equal(run.results.length, 3);
    for (const result of run.results) {
      assert.equal(result.status, 'pass', `${result.name}\n${result.error}`);
      assert.deepEqual(result.warnings, [], result.name);
    }
  });

  test('thanh cố định ở dưới che cuối trang thì chỉ cảnh báo một lần', async (t) => {
    const { run } = await checkPages(t, site.url, ['/thanh-duoi'], '  màn hình: [375]\n');
    assert.equal(run.results[0].status, 'pass', run.results[0].error);
    assert.equal(run.results[0].warnings.length, 1);
    assert.match(run.results[0].warnings[0], /Thanh cố định khối "Dùng cookie Đồng ý" \(div\.cookie\) che mất nội dung ở cuối trang/);
  });

  test('chữ bị ẩn bên trong web component thì không báo oan', async (t) => {
    const { run } = await checkPages(t, site.url, ['/web-component'], '  màn hình: [1280]\n');
    assert.equal(run.results[0].status, 'pass', run.results[0].error);
    assert.deepEqual(run.results[0].warnings, []);
  });
});
