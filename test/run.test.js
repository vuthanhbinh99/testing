import assert from 'node:assert/strict';
import { readdir, readFile, utimes } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_DESIGN, DEFAULT_UI, initProject, loadConfig } from '../src/config.js';
import { runProject, summarize } from '../src/run.js';
import { scanProject } from '../src/scan.js';
import { tempProject } from './helpers.js';

const PASS_XML = '<testsuite><testcase name="a" classname="AppTest"/></testsuite>';
const FAIL_XML = '<testsuite><testcase name="a"><failure>sai</failure></testcase></testsuite>';

// Giả lập một công cụ test: ghi file XML rồi thoát với mã cho trước.
const fakeTool = (xml, code) => `require('fs').writeFileSync('kq.xml', ${JSON.stringify(xml)}); console.log('dòng log'); process.exitCode = ${code};`;
const config = (command = 'node tool.cjs') => `tools:\n  - name: Giả\n    command: ${command}\n    results: kq.xml\n`;

async function runWith(t, files, options) {
  const root = await tempProject(t, { 'testkit/config.yaml': config(), ...files });
  return runProject(await scanProject(root), options);
}

test('công cụ khai báo thêm: đạt', async (t) => {
  const run = await runWith(t, { 'tool.cjs': fakeTool(PASS_XML, 0) });
  assert.deepEqual(run.problems, []);
  assert.equal(summarize(run).ok, true);
});

test('công cụ khai báo thêm: có test lỗi', async (t) => {
  const run = await runWith(t, { 'tool.cjs': fakeTool(FAIL_XML, 1) });
  assert.equal(run.results[0].error, 'sai');
  assert.equal(summarize(run).ok, false);
});

test('mọi test đạt nhưng mã thoát khác 0 thì vẫn báo lỗi', async (t) => {
  const run = await runWith(t, { 'tool.cjs': fakeTool(PASS_XML, 3) });
  assert.match(run.problems[0].message, /vẫn báo lỗi. \(mã thoát 3\)\ndòng log/);
  assert.equal(summarize(run).ok, false);
});

test('kết quả cũ còn sót lại không được tính', async (t) => {
  const root = await tempProject(t, { 'testkit/config.yaml': config(), 'tool.cjs': '', 'kq.xml': PASS_XML });
  const old = new Date(Date.now() - 60_000);
  await utimes(path.join(root, 'kq.xml'), old, old);
  const run = await runProject(await scanProject(root));
  assert.equal(run.results.length, 0);
  assert.match(run.problems[0].message, /Không có kết quả mới/);
});

test('lệnh không tồn tại hoặc không có test nào thì báo lỗi', async (t) => {
  const missing = await runWith(t, { 'testkit/config.yaml': config('lenh-khong-ton-tai') });
  assert.equal(missing.problems.length, 1);
  const empty = await runWith(t, { 'tool.cjs': fakeTool('<testsuite/>', 0) });
  assert.match(empty.problems[0].message, /Không có test nào được chạy/);
});

test('dừng giữa chừng', async (t) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 500);
  const started = Date.now();
  const run = await runWith(t, { 'tool.cjs': 'setTimeout(() => {}, 60000)' }, { signal: controller.signal });
  assert.equal(run.aborted, true);
  assert.ok(Date.now() - started < 15_000);
});

test('quét: phân loại file, bỏ qua node_modules, báo thư viện chưa cài', async (t) => {
  const root = await tempProject(t, {
    'web/package.json': { devDependencies: { vitest: '1', '@playwright/test': '1' } },
    'web/src/a.test.ts': '',
    'web/test/integration/b.test.ts': '',
    'web/e2e/c.spec.ts': "import { test } from '@playwright/test';",
    'web/node_modules/x/d.test.js': '',
    'api/composer.json': { 'require-dev': { 'pestphp/pest': '3', 'phpunit/phpunit': '11' } },
    'api/tests/Pest.php': '',
    'api/tests/Feature/OrderTest.php': '',
    'pom.xml': '',
  });
  const project = await scanProject(root);
  const byLabel = Object.fromEntries(project.targets.map((target) => [target.label, target.counts]));
  assert.deepEqual(byLabel, {
    'Vitest (web)': { unit: 1, integration: 1, e2e: 0 },
    'Playwright (web)': { unit: 0, integration: 0, e2e: 1 },
    'Pest (api)': { unit: 0, integration: 1, e2e: 0 },
  });
  const warnings = project.warnings.join('\n');
  assert.match(warnings, /Vitest chưa được cài/);
  assert.match(warnings, /Java \(Maven\)/);
});

test('công cụ chưa cài thì /run phải báo lỗi', async (t) => {
  const root = await tempProject(t, { 'package.json': { devDependencies: { jest: '1' } }, 'a.test.js': '' });
  const run = await runProject(await scanProject(root));
  assert.match(run.problems[0].message, /Chưa được cài/);
  assert.equal(summarize(run).ok, false);
});

test('khởi tạo không ghi đè file có sẵn, file tạo ra đọc được', async (t) => {
  const root = await tempProject(t, { 'testkit/config.yaml': 'url: http://cu.test' });
  assert.equal((await initProject(root, 'http://moi.test')).length, 1);
  assert.equal((await loadConfig(root)).url, 'http://cu.test');
  const fresh = await tempProject(t, {});
  await initProject(fresh, 'http://moi.test');
  assert.deepEqual(await loadConfig(fresh), { url: 'http://moi.test', tools: [], ui: DEFAULT_UI, design: DEFAULT_DESIGN });
});

test('dự án còn thư mục của bản cũ thì nhắc, không lặng lẽ bỏ qua', async (t) => {
  const old = { 'kiemthu/cau-hinh.yaml': 'url: http://cu.test' };
  assert.match((await scanProject(await tempProject(t, old))).warnings.join(), /Thư mục kiemthu là của bản cũ/);
  assert.deepEqual((await scanProject(await tempProject(t, { ...old, 'testkit/config.yaml': '' }))).warnings, []);
});

test('cấu hình sai thì chỉ rõ sai ở đâu', async (t) => {
  const cases = [
    ['url: localhost:3000', /"url" phải bắt đầu/],
    ['địa chỉ: http://a', /không hiểu mục/],
    ['tools:\n  - name: A', /mục 1: thiếu "command"/],
  ];
  for (const [text, expected] of cases) {
    const root = await tempProject(t, { 'testkit/config.yaml': text });
    await assert.rejects(loadConfig(root), expected);
  }
});

test('mỗi lần chạy có thư mục báo cáo riêng và git bỏ qua', async (t) => {
  const root = await tempProject(t, { 'testkit/config.yaml': config(), 'tool.cjs': fakeTool(PASS_XML, 0) });
  const project = await scanProject(root);
  await Promise.all([runProject(project), runProject(project)]);
  const reports = path.join(root, 'testkit', 'reports');
  assert.equal((await readdir(reports)).filter((name) => name !== '.gitignore').length, 2);
  assert.equal(await readFile(path.join(reports, '.gitignore'), 'utf8'), '*\n');
});
