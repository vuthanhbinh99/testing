import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { levelOf } from '../src/levels.js';
import { parseJest, parseJUnit } from '../src/results.js';

const root = path.resolve('/du-an');
const options = { tool: 'X', cwd: path.join(root, 'web'), root };

test('đọc JUnit XML: đạt, lỗi, bỏ qua, suite lồng nhau', () => {
  const xml = `<?xml version="1.0"?><testsuites><testsuite name="ngoài">
    <testsuite name="trong" file="tests/Feature/A.php">
      <testcase name="đạt" time="0.5"/>
      <testcase name="lỗi &lt;a&gt;"><failure message="1 khác 2">chi tiết</failure></testcase>
      <testcase name="hỏng"><error>nổ</error></testcase>
      <testcase name="bỏ"><skipped/></testcase>
    </testsuite></testsuite></testsuites>`;
  const results = parseJUnit(xml, options);
  assert.deepEqual(results.map((r) => [r.name, r.status]), [['đạt', 'pass'], ['lỗi <a>', 'fail'], ['hỏng', 'fail'], ['bỏ', 'skip']]);
  assert.equal(results[0].ms, 500);
  assert.equal(results[0].file, 'web/tests/Feature/A.php');
  assert.equal(results[0].level, 'integration');
  assert.equal(results[1].error, '1 khác 2\nchi tiết');
});

test('đọc JUnit XML không có thẻ testsuites bao ngoài (Maven)', () => {
  const [result] = parseJUnit('<testsuite><testcase classname="com.shop.LoginIT" name="a"/></testsuite>', options);
  assert.equal(result.level, 'integration');
  assert.equal(result.file, 'com.shop.LoginIT');
});

test('thông báo lỗi rất dài, nhiều ký tự đặc biệt vẫn đọc được', () => {
  const xml = `<testsuite><testcase name="a"><failure>${'&lt;div&gt;'.repeat(20_000)}</failure></testcase></testsuite>`;
  assert.equal(parseJUnit(xml, options)[0].error.length, '<div>'.length * 20_000);
});

test('Pest: tên file dính tên test, ký tự mã hóa dạng số', () => {
  const xml = '<testsuite><testcase name="l&#7895;i" file="tests/Feature/A.php::it lỗi"><failure>d&#242;ng 1&#13;&#10;&amp;lt; d&#242;ng 2</failure></testcase></testsuite>';
  const [result] = parseJUnit(xml, options);
  assert.deepEqual([result.file, result.name, result.error], ['web/tests/Feature/A.php', 'lỗi', 'dòng 1\n&lt; dòng 2']);
});

test('XML bị cắt giữa chừng thì báo lỗi, không coi là đạt', () => {
  assert.throws(() => parseJUnit('<testsuite><testcase name="a"/>', options), /không phải XML hợp lệ/);
});

test('đọc kết quả Jest, kể cả file test không chạy được', () => {
  const json = JSON.stringify({
    testResults: [
      { name: path.join(root, 'web', 'a.test.js'), status: 'passed', assertionResults: [{ ancestorTitles: ['nhóm'], title: 'đạt', status: 'passed', duration: 3, failureMessages: [] }] },
      { name: path.join(root, 'web', 'b.test.js'), status: 'failed', message: 'thiếu thư viện', assertionResults: [] },
    ],
  });
  const results = parseJest(json, options);
  assert.deepEqual(results.map((r) => [r.file, r.name, r.status]), [
    ['web/a.test.js', 'nhóm > đạt', 'pass'],
    ['web/b.test.js', 'Không chạy được file test', 'fail'],
  ]);
});

test('đoán loại test theo đường dẫn', () => {
  const cases = {
    'tests/Unit/CartTest.php': 'unit',
    'tests/Feature/OrderTest.php': 'integration',
    'src/features/cart/cart.test.ts': 'unit',
    'test/integration/api.test.js': 'integration',
    'api.integration.test.ts': 'integration',
    'com.shop.OrderIntegrationTest': 'integration',
    'src/AUDIT.test.js': 'unit',
    'e2e/login.spec.ts': 'e2e',
  };
  for (const [file, level] of Object.entries(cases)) assert.equal(levelOf(file), level, file);
});
