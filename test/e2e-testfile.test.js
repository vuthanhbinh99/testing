import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveUrl } from '../src/browser.js';
import { parseTest } from '../src/e2e/testfile.js';

const step = (text) => parseTest(`steps:\n  - ${text}`, 'x').steps[0];

test('viết hoa, viết liền hay viết cách đều được', () => {
  assert.deepEqual(step('click: Đăng nhập'), step('Click: Đăng nhập'));
  assert.equal(parseTest('Name: A\nSteps:\n  - Open: /', 'x').name, 'A');
  assert.deepEqual(step('expect text: Xin chào'), step('expectText: Xin chào'));
  assert.equal(step('expectNoText: Lỗi').action, 'expectNoText');
  assert.equal(step('expectText: 100').arg, '100');
});

test('file viết sai thì chỉ rõ sai ở đâu', () => {
  const cases = [
    ['bam nut: OK', /không có thao tác "bam nut"/],
    ['fill: Email', /cần có thêm "value"/],
    ['{ click: OK, value: x }', /không dùng "value"/],
    ['{ click: OK, open: / }', /mỗi bước chỉ có một thao tác/],
    ['click: { id: ok }', /cách tìm "id" không hợp lệ/],
    ['click: { name: OK }', /"name" phải đi kèm "role"/],
    ['click:', /cần có nội dung/],
    ['bấm', /mỗi bước phải có dạng/],
  ];
  for (const [text, expected] of cases) assert.throws(() => step(text), expected, text);
  assert.throws(() => parseTest('name: A', 'x'), /Cần có "steps"/);
  assert.throws(() => parseTest('', 'x'), /File cần có/);
});

test('ghép địa chỉ trang', () => {
  assert.equal(resolveUrl('/login', 'http://a.test/app/'), 'http://a.test/app/login');
  assert.equal(resolveUrl('https://b.test/x', 'http://a.test'), 'https://b.test/x');
  assert.throws(() => resolveUrl('/login', null), /Chưa biết địa chỉ/);
});
