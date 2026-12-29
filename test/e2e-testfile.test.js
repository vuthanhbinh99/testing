import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveUrl } from '../src/browser.js';
import { parseTest } from '../src/e2e/testfile.js';

const step = (text) => parseTest(`các bước:\n  - ${text}`, 'x').steps[0];

test('viết có dấu hay không dấu đều được', () => {
  assert.deepEqual(step('bấm: Đăng nhập'), step('bam: Đăng nhập'));
  assert.equal(parseTest('ten: A\ncac buoc:\n  - mo: /', 'x').name, 'A');
  assert.equal(step('không thấy chữ: Lỗi').action, 'expectNoText');
  assert.equal(step('thấy chữ: 100').arg, '100');
});

test('file viết sai thì chỉ rõ sai ở đâu', () => {
  const cases = [
    ['bam nut: OK', /không có thao tác "bam nut"/],
    ['nhập: Email', /cần có thêm "giá trị"/],
    ['{ bấm: OK, giá trị: x }', /không dùng "giá trị"/],
    ['{ bấm: OK, mở: / }', /mỗi bước chỉ có một thao tác/],
    ['bấm: { id: ok }', /cách tìm "id" không hợp lệ/],
    ['bấm: { name: OK }', /"name" phải đi kèm "role"/],
    ['bấm:', /cần có nội dung/],
    ['bấm', /mỗi bước phải có dạng/],
  ];
  for (const [text, expected] of cases) assert.throws(() => step(text), expected, text);
  assert.throws(() => parseTest('tên: A', 'x'), /Cần có "các bước"/);
  assert.throws(() => parseTest('', 'x'), /File cần có/);
});

test('ghép địa chỉ trang', () => {
  assert.equal(resolveUrl('/login', 'http://a.test/app/'), 'http://a.test/app/login');
  assert.equal(resolveUrl('https://b.test/x', 'http://a.test'), 'https://b.test/x');
  assert.throws(() => resolveUrl('/login', null), /Chưa biết địa chỉ/);
});
