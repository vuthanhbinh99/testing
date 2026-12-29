// Quy trình so với bản thiết kế: cấu hình, lệnh, bước trong test E2E, ảnh thiếu, báo cáo. Quy tắc so nằm ở design-rules.test.js.

import assert from 'node:assert/strict';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { parseLocalCommand } from '../src/ai/assistant.js';
import { describeProject } from '../src/ai/context.js';
import { readConfig } from '../src/config.js';
import { parseTest } from '../src/e2e/testfile.js';
import { buildHtml } from '../src/report/html.js';
import { scanProject } from '../src/scan.js';
import { compare, drawDesign, shop } from './design-helpers.js';
import { tempProject } from './helpers.js';
import { html, runShared, startSite } from './ui-helpers.js';

const PRIVATE = '<h1>Trang riêng</h1><p>Số dư tài khoản</p><button>Rút tiền</button>';
let site;
before(async () => {
  site = await startSite({
    '/': shop(),
    '/dang-nhap': html(`<button onclick="document.body.innerHTML='${PRIVATE.replaceAll('"', '&quot;')}'">Vào</button>`),
  });
});
after(() => site.close());

test('cấu hình: đọc được các cách ghi, sai thì chỉ rõ chỗ sai', () => {
  const root = path.resolve('/du-an');
  const image = (name) => path.join(root, 'testkit', 'designs', name);
  const { design } = readConfig({ design: { tolerance: 6, pages: { '/': 'a.png', '/gio-hang': ['b@2x.png', { image: 'c.jpg', screen: 390 }] } } }, root);
  assert.deepEqual(design, {
    tolerance: 6,
    designs: [{ page: '/', image: image('a.png'), width: null }, { page: '/gio-hang', image: image('b@2x.png'), width: null }, { page: '/gio-hang', image: image('c.jpg'), width: 390 }],
  });
  for (const [value, message] of [
    ['a.png', /dạng "khóa: giá trị"/],
    [{ image: 'a.png' }, /chỉ dùng: pages, tolerance/],
    [{ pages: ['a.png'] }, /địa chỉ: tên ảnh/],
    [{ pages: { 'gio-hang': 'a.png' } }, /trang "gio-hang": địa chỉ phải bắt đầu/],
    [{ pages: { '/': null } }, /trang "\/": cần ghi tên ảnh/],
    [{ pages: { '/': { image: 'a.png', screen: '390px' } } }, /"screen" phải là chiều rộng/],
    [{ tolerance: 0 }, /"tolerance"/],
  ]) assert.throws(() => readConfig({ design: value }, root), message);
});

test('hiểu lệnh so với thiết kế mà không cần hỏi AI', () => {
  for (const text of ['so với bản thiết kế', 'So với thiết kế', 'so sánh với thiết kế', 'kiểm tra thiết kế', 'chạy test thiết kế']) {
    assert.deepEqual(parseLocalCommand(text), { name: 'run', words: ['design'] }, text);
  }
  assert.deepEqual(parseLocalCommand('kiểm tra giao diện'), { name: 'run', words: ['ui'] });
  assert.equal(parseLocalCommand('so với bản thiết kế thì trang nào sai nhiều nhất'), null);
  assert.equal(parseTest('name: a\nsteps:\n  - check design: a.png').steps[0].action, 'checkDesign');
});

describe('chạy', { timeout: 100_000 }, () => {
  test('trang chỉ thấy được sau khi đăng nhập thì so bằng bước E2E', async (t) => {
    const root = await tempProject(t, {
      'testkit/config.yaml': `url: ${site.url}`,
      'testkit/e2e/01.yaml': 'name: Xem số dư\nsteps:\n  - open: /dang-nhap\n  - click: Vào\n  - checkDesign: rieng.png\n  - checkDesign: sai.png\n  - expectText: Trang riêng',
      'testkit/e2e/02.yaml': 'name: Bị hỏng\nsteps:\n  - open: http://127.0.0.1:1/\n  - checkDesign: rieng.png',
    });
    const dir = path.join(root, 'testkit/designs');
    await Promise.all([drawDesign(path.join(dir, 'rieng.png'), html(PRIVATE), { scale: 1 }), drawDesign(path.join(dir, 'sai.png'), html(PRIVATE, 'button{margin-left:50px}'), { scale: 1 })]);
    const project = await scanProject(root);
    assert.deepEqual(project.warnings.filter((text) => text.includes('ảnh')), []);

    const run = await runShared(project);
    const [good, bad, skipped] = run.results.filter((result) => result.level === 'design');
    assert.equal(good.status, 'pass', good.error);
    assert.equal(good.name, 'Xem số dư so với rieng.png (máy tính, 1280px)');
    assert.match(bad.error, /"Rút tiền" .*nằm lệch sang trái 50px/);
    assert.match(skipped.error, /Chưa so được với thiết kế vì một bước trước đó bị lỗi/);
    assert.equal(run.results.find((result) => result.name === 'Xem số dư').status, 'pass'); // lệch thiết kế không làm hỏng test chức năng

    const only = await runShared(project, { level: 'design' });
    assert.deepEqual(only.results.map(({ level, status }) => `${level} ${status}`), ['design pass', 'design fail', 'design fail']);
    const e2e = await runShared(project, { level: 'e2e' });
    assert.ok(e2e.results.every((result) => result.level === 'e2e'));
  });

  test('ảnh thiếu, ảnh hỏng, trang không có thì báo lỗi rõ ràng; ảnh bỏ quên thì nhắc', async (t) => {
    const root = await tempProject(t, {
      'testkit/config.yaml': `url: ${site.url}\ndesign:\n  pages:\n    /: [khong-co.png, hong.png, mau.psd]\n    /khong-co-trang: mau.png\n`,
      'testkit/designs/hong.png': 'không phải ảnh',
    });
    await drawDesign(path.join(root, 'testkit/designs/mau.png'), shop(), { scale: 1 });
    await writeFile(path.join(root, 'testkit/designs/bo-quen.jpg'), '');
    const project = await scanProject(root);
    assert.match(project.warnings.join('\n'), /1 ảnh thiết kế chưa được dùng: bo-quen\.jpg/);
    assert.match(describeProject(project, { lastRun: null, notes: [] }).text, /Ảnh thiết kế: bo-quen\.jpg, hong\.png, mau\.png/);

    const [missing, broken, photoshop, noPage] = (await runShared(project, { level: 'design' })).results.map((result) => result.error);
    assert.match(missing, /không thấy ảnh thiết kế .*khong-co\.png\. Thư mục đó đang có: bo-quen\.jpg, hong\.png, mau\.png/);
    assert.match(broken, /không đọc được ảnh thiết kế/);
    assert.match(photoshop, /phải là \.png, \.jpg.*mau\.psd/);
    assert.match(noPage, /HTTP 404/);
  });

  test('ảnh 2x quên ghi @2x thì nhắc; báo cáo có hai ảnh cạnh nhau cùng số đánh dấu', async (t) => {
    const root = await tempProject(t, { 'testkit/config.yaml': `url: ${site.url}\ndesign:\n  pages:\n    /: [dien-thoai.png, mau.png]\n` });
    const dir = path.join(root, 'testkit/designs');
    await Promise.all([drawDesign(path.join(dir, 'dien-thoai.png'), shop(), { width: 390, scale: 2 }), drawDesign(path.join(dir, 'mau.png'), shop({ css: '.hero button{background:#b00}' }), { scale: 1 })]);
    const run = await compare(root);
    const [forgotten, wrong] = run.results;
    assert.equal(forgotten.status, 'fail');
    assert.match(forgotten.warnings.join('\n'), /ảnh 2x của màn hình 390px, hãy đổi tên ảnh cho có đuôi "@2x"/);
    assert.deepEqual(wrong.images.map(({ caption, marks }) => [caption, marks.map((mark) => mark.number)]), [['Trang web', [1]], ['Bản thiết kế', [1]]]);
    for (const { file } of wrong.images) await access(path.join(run.reportDir, file));
    const report = buildHtml(run);
    assert.match(report, /<h2>Bản thiết kế<\/h2>/);
    assert.match(report, /class="shots pair"/);
  });

  test('"ignore" của mục ui cũng áp dụng khi so với thiết kế', async (t) => {
    const config = (more) => `url: ${site.url}\n${more}design:\n  pages:\n    /: mau.png\n`;
    const root = await tempProject(t, { 'testkit/config.yaml': config('ui:\n  ignore: [".hero"]\n') });
    await drawDesign(path.join(root, 'testkit/designs/mau.png'), shop({ css: '.hero button{background:#b00}.hero h1{color:#fd0}' }), { scale: 1 });
    assert.equal((await compare(root)).results[0].status, 'pass');
    await writeFile(path.join(root, 'testkit/config.yaml'), config(''));
    assert.equal((await compare(root)).results[0].status, 'fail');
  });
});
