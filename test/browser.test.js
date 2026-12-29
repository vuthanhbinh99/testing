// Chạy trong trình duyệt thật (Edge hoặc Chrome).

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { runE2e } from '../src/e2e/runner.js';
import { sharedBrowser, tempProject } from './helpers.js';

const page = (body, script = '') => `<!DOCTYPE html><meta charset="utf-8"><link rel="icon" href="data:,">${body}<script>${script}</script>`;
const ON_CLICK = `document.querySelector('button').onclick = () => {
  document.querySelector('p').textContent = document.querySelector('input').value === 'an' ? 'Xin chào' : 'Sai tên'; };`;

const PAGES = {
  '/goc': page('<label>Tên <input data-testid="ten"></label><button data-testid="gui">Gửi</button><p></p>', ON_CLICK),
  '/doi-giao-dien': page('<p></p><button id="moi"><b>Gửi</b></button><label for="x">Tên</label><input id="x">', ON_CLICK),
  '/co-bug': page('<label>Tên <input data-testid="ten"></label><button data-testid="gui">Gửi</button><p></p>', "document.querySelector('button').onclick = () => khongTonTai();"),
  '/trung-ten': page('<button>Gửi</button><button>Gửi</button><button>Hủy</button>'),
  '/tai-cham': page('<div></div>', `setTimeout(() => document.querySelector('div').innerHTML = '<button data-testid="gui">Gửi</button>', 700)`),
};

const shared = sharedBrowser();
let server;
let url;
before(async () => {
  server = createServer((req, res) => {
    res.writeHead(PAGES[req.url] ? 200 : 404, { 'content-type': 'text/html' }).end(PAGES[req.url] ?? 'không có');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  return shared.close();
});

async function run(t, yaml, base = url) {
  const root = await tempProject(t, { 'a.yaml': yaml });
  const reportDir = path.join(root, 'reports');
  await mkdir(reportDir);
  const [result] = await runE2e([path.join(root, 'a.yaml')], { browser: await shared.openBrowser(), root, url: base, reportDir, stepTimeout: 2000 });
  return { ...result, reportDir };
}

const fullTest = (pageName) => `name: Gửi tên
steps:
  - open: ${pageName}
  - fill: { testId: ten, label: Tên }
    value: an
  - click: { testId: gui, role: button, name: Gửi }
  - expectText: Xin chào`;

// Các test không phụ thuộc nhau nên chạy ba test một lúc.
describe('E2E trong trình duyệt', { concurrency: 3 }, () => {
  test('trang đúng thì đạt, không cảnh báo', async (t) => {
    const result = await run(t, fullTest('/goc'));
    assert.equal(result.status, 'pass', result.error);
    assert.deepEqual(result.warnings, []);
  });

  test('đổi giao diện thì vẫn đạt nhờ cách tìm dự phòng, có cảnh báo', async (t) => {
    const result = await run(t, fullTest('/doi-giao-dien'));
    assert.equal(result.status, 'pass', result.error);
    assert.equal(result.warnings.length, 2);
    assert.match(result.warnings[0], /testId="ten" không còn trên trang, đã dùng label="Tên"/);
  });

  test('trang có bug thì báo lỗi, kèm ảnh và lỗi JavaScript', async (t) => {
    const result = await run(t, fullTest('/co-bug'));
    assert.equal(result.status, 'fail');
    assert.match(result.error, /Bước 4.*\nKhông thấy chữ "Xin chào"/);
    assert.match(result.warnings.join(), /khongTonTai/);
    assert.ok(existsSync(path.join(result.reportDir, result.images[0].file)));
  });

  test('có hai nút trùng tên thì không đoán bừa', async (t) => {
    const result = await run(t, 'steps:\n  - open: /trung-ten\n  - click: Gửi\n  - expectText: Hủy');
    assert.equal(result.status, 'fail');
    assert.match(result.error, /2 phần tử, không rõ chọn cái nào/);
    assert.match(result.error, /Đang có trên trang: "Gửi", "Hủy"/);
    assert.equal(result.steps[2].status, 'skip');
  });

  test('phần tử hiện chậm thì chờ, không vội dùng cách dự phòng', async (t) => {
    const result = await run(t, 'steps:\n  - open: /tai-cham\n  - click: { testId: gui, text: Gửi }');
    assert.equal(result.status, 'pass', result.error);
    assert.deepEqual(result.warnings, []);
  });

  test('trang chưa chạy hoặc trả về 404', async (t) => {
    const off = await run(t, 'steps:\n  - open: /', 'http://127.0.0.1:9');
    assert.equal(off.status, 'fail');
    const missing = await run(t, 'steps:\n  - open: /khong-co');
    assert.match(missing.warnings[0], /HTTP 404/);
  });

  test('mật khẩu lấy từ biến môi trường không lọt vào kết quả', async (t) => {
    process.env.TESTKIT_PASSWORD = 'bi-mat-123';
    t.after(() => delete process.env.TESTKIT_PASSWORD);
    const result = await run(t, 'steps:\n  - open: /goc\n  - fill: Tên\n    value: ${TESTKIT_PASSWORD}\n  - expectText: ${TESTKIT_PASSWORD}');
    assert.equal(result.status, 'fail');
    assert.doesNotMatch(JSON.stringify(result), /bi-mat-123/);
    const missing = await run(t, 'steps:\n  - open: /goc\n  - fill: Tên\n    value: ${KHONG_CO_BIEN_NAY}');
    assert.match(missing.error, /Chưa đặt biến môi trường KHONG_CO_BIEN_NAY/);
  });
});
