// Quy trình kiểm tra giao diện: chọn trang, duyệt ảnh, bước trong test E2E, báo cáo. Quy tắc đo nằm ở ui-rules.test.js.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { loadConfig } from '../src/config.js';
import { buildHtml } from '../src/report/html.js';
import { runProject } from '../src/run.js';
import { scanProject } from '../src/scan.js';
import { approveLatest } from '../src/ui/baseline.js';
import { tempProject } from './helpers.js';
import { check, checkPages, configOf, html, runShared, shared, startSite } from './ui-helpers.js';

let site;
let changing; // trang thay đổi nội dung giữa các lần chạy
before(async () => {
  site = await startSite({
    '/lanh': html('<p>Chào</p>'),
    '/doi': () => changing,
    '/de-chu': html('<p>Tổng tiền thanh toán</p><p class="gia">1.250.000đ</p>', 'p{margin:0}.gia{margin-top:-24px}'),
    '/khong-viewport': html('<p>Chào</p>', '', ''),
    '/chuyen': { redirect: '/khong-viewport' },
    '/dang-nhap': html('<button onclick="document.body.innerHTML=\'<h1>Trang riêng</h1><p>Số dư</p>\';document.querySelector(\'p\').style.marginTop=\'-36px\'">Vào</button>', 'h1{margin:0;font-size:24px}'),
  });
});
after(() => site.close());

async function closedPort() {
  const temporary = createServer();
  await new Promise((resolve) => temporary.listen(0, '127.0.0.1', resolve));
  const { port } = temporary.address();
  await new Promise((resolve) => temporary.close(resolve));
  return port;
}

// Chạy tool như người dùng gõ trong terminal.
const TOOL = fileURLToPath(new URL('../kiemthu.js', import.meta.url));
const runTool = (...args) =>
  new Promise((resolve) => execFile(process.execPath, [TOOL, ...args], { env: { ...process.env, NO_COLOR: '1' } }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, output: stdout + stderr })));

describe('giao diện', { timeout: 100_000 }, () => {
  test('thiếu thẻ viewport chỉ là lỗi trên điện thoại; trang chuyển hướng thì cảnh báo; trang 404 là lỗi', async (t) => {
    const { run } = await checkPages(t, site.url, ['/chuyen', '/khong-co'], '  màn hình: [375, 1280]\n');
    const [phone, desktop, missing] = run.results;
    assert.match(phone.error, /viewport/);
    assert.equal(desktop.status, 'pass');
    assert.match(desktop.warnings[0], /tự chuyển sang \/khong-viewport/);
    assert.match(missing.error, /HTTP 404/);
  });

  test('gõ lệnh: chạy giao diện, duyệt, rồi chạy lại khi trang đã đổi', async (t) => {
    changing = html('<h1>Bản cũ</h1>');
    const root = await tempProject(t, { 'kiemthu/cau-hinh.yaml': configOf(site.url, ['/doi'], '  màn hình: [375]\n') });
    const early = await runTool('approve', '--project', root);
    assert.equal(early.code, 2, early.output);
    const first = await runTool('run', 'ui', '--project', root);
    assert.equal(first.code, 0, first.output);
    assert.match(first.output, /gõ \/approve để tool báo khi giao diện thay đổi/);
    const approved = await runTool('approve', '--project', root);
    assert.match(approved.output, /Đã duyệt 1 ảnh/);
    changing = html('<h1>Bản mới khác hẳn</h1>');
    const changed = await runTool('run', 'ui', '--project', root);
    assert.equal(changed.code, 1, changed.output);
    assert.match(changed.output, /Khác với ảnh đã duyệt/);
    assert.doesNotMatch(changed.output, /Nếu ảnh giao diện trong báo cáo đã đúng/);
  });

  test('ảnh đã duyệt: không đổi thì đạt, đổi màu hoặc lệch thì báo, phần bỏ qua thì không tính', async (t) => {
    const shop = (color, time, gap = 0) => html(`<h1>Cửa hàng</h1><p id="gio">${time}</p><button>Mua</button>`, `button{background:${color};color:#fff;border:0;width:120px;height:40px;margin-top:${gap}px}`);
    changing = shop('#0a7d33', '10:00');
    const { root, run } = await checkPages(t, site.url, ['/doi'], '  màn hình: [1280]\n  bỏ qua: ["#gio"]\n');
    assert.equal(run.results[0].screen.compared, false);
    assert.equal((await approveLatest(root)).screens.length, 1);

    changing = shop('#0a7d33', '23:59');
    const [same] = (await check(root)).results;
    assert.equal(same.status, 'pass', same.error);
    assert.equal(same.screen.compared, true);

    changing = shop('#c62828', '10:00');
    const recolored = await check(root);
    assert.match(recolored.results[0].error, /Khác với ảnh đã duyệt.*gõ \/approve/);
    assert.equal(recolored.results[0].images.length, 3);
    for (const { file } of recolored.results[0].images) PNG.sync.read(await readFile(path.join(recolored.reportDir, file)));

    changing = shop('#0a7d33', '10:00', 30);
    const [moved] = (await check(root)).results;
    assert.equal(moved.status, 'fail');

    await approveLatest(root, '/doi');
    assert.equal((await check(root)).results[0].status, 'pass');
    await assert.rejects(approveLatest(root, '/khac'), /Không có trang "\/khac".*\/doi/);
  });

  test('bước "kiểm tra giao diện" trong test E2E kiểm tra màn hình sau khi thao tác', async (t) => {
    const e2e = (button) => `tên: Vào trang riêng\ncác bước:\n  - mở: /dang-nhap\n  - bấm: ${button}\n  - kiểm tra giao diện: Trang riêng\n  - thấy chữ: Số dư\n`;
    const root = await tempProject(t, { 'kiemthu/cau-hinh.yaml': configOf(site.url, [], '  màn hình: [375, 1280]\n'), 'kiemthu/e2e/a.yaml': e2e('Vào'), 'kiemthu/e2e/b.yaml': 'các bước:\n  - mở: /lanh' });
    const project = await scanProject(root);
    const only = await runShared(project, { level: 'ui' });
    assert.deepEqual(only.results.map((r) => r.name), ['Trang riêng (điện thoại, 375px)', 'Trang riêng (máy tính, 1280px)']);
    for (const result of only.results) assert.match(result.error, /đè lên nhau|che mất/);

    const e2eOnly = await runShared(project, { level: 'e2e' });
    assert.deepEqual(e2eOnly.results.map((r) => [r.level, r.status]), [['e2e', 'pass'], ['e2e', 'pass']]);
    assert.equal(e2eOnly.results[0].steps[2].status, 'skip');

    // Không tới được bước kiểm tra thì phải báo lỗi, không được coi là đạt.
    await writeFile(path.join(root, 'kiemthu/e2e/a.yaml'), e2e('Nút không có'));
    const blocked = await check(root);
    assert.equal(blocked.results.length, 1);
    assert.match(blocked.results[0].error, /Chưa kiểm tra được giao diện vì một bước trước đó bị lỗi/);
  });

  test('trình duyệt không chịu đóng thì vẫn trả kết quả', async (t) => {
    const root = await tempProject(t, { 'kiemthu/cau-hinh.yaml': configOf(site.url, ['/lanh'], '  màn hình: [375]\n') });
    const real = await shared.openBrowser();
    const run = await runProject(await scanProject(root), { level: 'ui', openBrowser: async () => ({ ...real, close: () => new Promise(() => {}) }) });
    assert.equal(run.results[0].status, 'pass', run.results[0].error);
  });

  test('trang web chưa bật thì báo một lần, không coi là đạt', async (t) => {
    const root = await tempProject(t, { 'kiemthu/cau-hinh.yaml': `url: http://127.0.0.1:${await closedPort()}\ngiao diện:\n  trang: [/a, /b]` });
    const run = await check(root);
    assert.equal(run.results.length, 0);
    assert.match(run.problems[0].message, /Hãy khởi động trang web trước/);
  });

  test('báo cáo vẽ khung vào đúng chỗ vỡ', async (t) => {
    const { run } = await checkPages(t, site.url, ['/de-chu'], '  màn hình: [1280]\n');
    const [{ marks }] = run.results[0].images;
    assert.equal(marks[0].number, 1);
    assert.ok(marks[0].x < 5 && marks[0].width < 15, JSON.stringify(marks[0]));
    assert.match(buildHtml(run), /class="mark error" style="left:/);
    assert.ok((await readdir(run.reportDir)).includes('giao-dien.json'));
  });

  test('bộ chọn CSS sai trong "bỏ qua" thì báo rõ', async (t) => {
    const { run } = await checkPages(t, site.url, ['/lanh'], '  màn hình: [1280]\n  bỏ qua: ["##"]\n');
    assert.match(run.results[0].error, /bộ chọn CSS sai: "##"/);
  });
});

test('chọn trang để kiểm tra: theo cấu hình, theo test E2E, hoặc trang chủ', async (t) => {
  const pagesOf = async (files) => (await scanProject(await tempProject(t, files))).ui.pages;
  const e2e = 'các bước:\n  - mở: /a\n  - mở: /a\n  - mở: /b?ma=${BI_MAT}';
  assert.deepEqual(await pagesOf({ 'kiemthu/cau-hinh.yaml': 'url: http://a.test', 'kiemthu/e2e/a.yaml': e2e }), ['/a']);
  assert.deepEqual(await pagesOf({ 'kiemthu/cau-hinh.yaml': 'url: http://a.test\ngiao dien:\n  trang: [/c]', 'kiemthu/e2e/a.yaml': e2e }), ['/c']);
  assert.deepEqual(await pagesOf({ 'kiemthu/cau-hinh.yaml': 'url: http://a.test' }), ['/']);
  assert.deepEqual(await pagesOf({}), []);
});

test('cấu hình giao diện sai thì chỉ rõ sai ở đâu', async (t) => {
  const cases = [
    ['giao diện: [/]', /"giao diện" phải có dạng/],
    ['giao diện:\n  trang: /', /"trang" phải là danh sách/],
    ['giao diện:\n  màn hình: [điện thoại]', /"màn hình" phải là danh sách/],
    ['giao diện:\n  màn hình: []', /ít nhất một cỡ/],
    ['giao diện:\n  mau: [/]', /không hiểu mục "mau"/],
  ];
  for (const [text, expected] of cases) await assert.rejects(loadConfig(await tempProject(t, { 'kiemthu/cau-hinh.yaml': text })), expected);
});
