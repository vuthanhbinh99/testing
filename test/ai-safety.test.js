import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { parseChoice, parseLocalCommand } from '../src/ai/assistant.js';
import { describeProject, readForAi } from '../src/ai/context.js';
import { checkNewFile } from '../src/ai/testwriter.js';
import { scanProject } from '../src/scan.js';
import { tempProject } from './helpers.js';

const E2E = 'tên: A\ncác bước:\n  - mở: /\n';

test('chỉ cho tạo file test mới, nằm trong dự án', async (t) => {
  const root = await tempProject(t, { 'src/a.js': '', 'test/co-san.test.js': '' });
  const check = (file, content = 'x') => checkNewFile(root, { path: file, content });
  for (const good of ['test/moi.test.js', 'src/a.spec.ts', 'tests/Unit/GioHangTest.php', 'tests/test_a.py', 'src/test/java/LoginTest.java']) {
    assert.equal(await check(good), null, good);
  }
  assert.equal(await check('kiemthu/e2e/01-a.yaml', E2E), null);
  const bad = [
    '../ngoai.test.js', 'test/../../ngoai.test.js', '/tmp/a.test.js', 'C:/a.test.js', 'C:a.test.js', 'test\\a.test.js', 'a.test.js:an', 'a//b.test.js', 'test /a.test.js', '',
    'src/a.js', 'package.json', 'vitest.config.js', '.env', '.github/a.test.js', 'node_modules/x/a.test.js', 'vendor/tests/ATest.php',
    'kiemthu/cau-hinh.yaml', 'kiemthu/a.test.js', 'test/co-san.test.js',
  ];
  for (const file of bad) assert.notEqual(await check(file, E2E), null, file);
  assert.match(await check('kiemthu/e2e/x.yaml', 'các bước:\n  - bay: /'), /không có thao tác "bay"/);
  assert.match(await check('test/rong.test.js', ' \n'), /không có nội dung/);
});

test('không ghi qua thư mục liên kết trỏ ra ngoài dự án', async (t) => {
  const outside = await tempProject(t, {});
  const root = await tempProject(t, {});
  await symlink(outside, path.join(root, 'test'), 'junction');
  assert.match(await checkNewFile(root, { path: 'test/a.test.js', content: 'x' }), /trỏ ra ngoài/);
  await mkdir(path.join(root, 'that'));
  assert.equal(await checkNewFile(root, { path: 'that/sau/a.test.js', content: 'x' }), null);
});

test('không gửi file bí mật, file lạ hay file ngoài danh sách cho AI', async (t) => {
  const root = await tempProject(t, {
    'src/tot.js': 'export {}',
    'src/lo-key.js': `const k = "sk-${'a1B2'.repeat(10)}"`,
    'src/dai.js': 'x'.repeat(70_000),
    '.env': 'MAT_KHAU=1',
    'config.json': '{}',
    'khoa.pem': 'x',
  });
  const project = await scanProject(root);
  const overview = describeProject(project, { lastRun: null, notes: [] }).text;
  assert.match(overview, /tot\.js/);
  assert.doesNotMatch(overview, /\.env|config\.json|khoa\.pem/);
  assert.ok(!overview.includes(root), 'không gửi đường dẫn đầy đủ trên máy');

  const { sent, skipped } = await readForAi(project, ['./src/tot.js', 'src/tot.js', 'src/lo-key.js', 'src/dai.js', '.env', '../ngoai.js']);
  assert.deepEqual(sent.map((file) => file.name), ['src/tot.js']);
  assert.deepEqual(skipped.map((file) => file.name), ['src/lo-key.js', 'src/dai.js', '.env', '../ngoai.js']);
});

test('hiểu câu trả lời khi chọn đề xuất', () => {
  assert.deepEqual(parseChoice('c', 3), { picked: [1, 2, 3] });
  assert.deepEqual(parseChoice(' 1, 3 3 ', 3), { picked: [1, 3] });
  assert.deepEqual(parseChoice('Không', 3), { cancelled: true });
  assert.deepEqual(parseChoice(null, 3), { cancelled: true });
  assert.deepEqual(parseChoice('4', 3), { invalid: true });
  assert.deepEqual(parseChoice('', 3), { invalid: true });
  assert.deepEqual(parseChoice('thêm email trống', 3), { feedback: 'thêm email trống' });
});

test('câu lệnh đơn giản được hiểu tại chỗ, không tốn token', () => {
  assert.deepEqual(parseLocalCommand('chạy hết các test đi'), { name: 'run', words: [] });
  assert.deepEqual(parseLocalCommand('Chạy unit test'), { name: 'run', words: ['unit'] });
  assert.deepEqual(parseLocalCommand('quét lại dự án'), { name: 'scan', words: [] });
  for (const text of ['kiểm tra giao diện', 'Chạy giao diện', 'chạy kiểm tra giao diện đi']) assert.deepEqual(parseLocalCommand(text), { name: 'run', words: ['ui'] }, text);
  assert.equal(parseLocalCommand('kiểm tra giao diện trang giỏ hàng'), null);
  assert.deepEqual(parseLocalCommand('run unit'), { name: 'run', words: ['unit'] });
  assert.deepEqual(parseLocalCommand('mở báo cáo'), { name: 'report', words: [] });
  for (const text of ['chạy test đăng nhập', 'viết test cho giỏ hàng', 'chạy unit và e2e', 'quét mã độc']) assert.equal(parseLocalCommand(text), null, text);
});
