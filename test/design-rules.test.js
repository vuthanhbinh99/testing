// Quy tắc so trang với ảnh thiết kế: đúng thì không báo, lệch thì nói đúng chỗ lệch.

import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { compare, drawDesign, shop } from './design-helpers.js';
import { tempProject } from './helpers.js';
import { startSite } from './ui-helpers.js';

const PAGES = {
  '/dung': shop(),
  '/thap-hon': shop({ css: '.hero{padding-bottom:64px}' }),
  '/lech-phai': shop({ css: 'h2{padding-left:20px}' }),
  '/co-chu': shop({ css: 'h2{font-size:22px;line-height:39px}' }),
  '/mau-nen': shop({ css: '.hero button{background:#b00}' }),
  '/mau-chu': shop({ css: '.price{color:#222}' }),
  '/nen-trang': shop({ css: 'body{background:#fff}' }),
  '/nut-rong': shop({ css: '#dk{padding:12px 48px}' }),
  '/thieu': shop({ css: '.form{visibility:hidden}' }),
  '/thua': shop({ before: '<p style="background:#ffd;padding:12px;margin:0 0 16px">Khuyến mãi mùa hè</p>' }),
  '/mat-nen': shop({ css: '.hero{background:none;color:#222}' }),
  '/nhieu-loi': shop({ css: '.hero{padding-bottom:90px}h2{font-size:22px;line-height:39px}' }),
  '/noi-dung': shop({ first: 'Xương rồng tai thỏ' }),
  '/khac-han': '<!DOCTYPE html><meta charset="utf-8"><title>x</title><body style="font:16px Arial">' + Array.from({ length: 12 }, (_, i) => `<p>Điều khoản số ${i + 1} của hợp đồng thuê nhà</p>`).join(''),
};
const EXPECTED = {
  '/thap-hon': /phần tử, bắt đầu từ chữ "Bán chạy trong tuần" \(h2\), nằm thấp hơn thiết kế 24px\./,
  '/lech-phai': /Chữ "Bán chạy trong tuần" \(h2\) nằm lệch sang phải 20px\./,
  '/co-chu': /Cỡ chữ là 22px, thiết kế khoảng 2[567]px: chữ "Bán chạy trong tuần"/,
  '/mau-nen': /Màu nền là #bb0000, thiết kế #00a[9a]6[56]: nút "Mua ngay"/,
  '/mau-chu': /Màu chữ là #222222, thiết kế khoảng #\w{6}: .*320\.000đ/,
  '/nen-trang': /Màu nền là #ffffff, thiết kế #f6f7f9: nền trang\./,
  '/nut-rong': /Nút "Đăng ký nhận tin" \(button#dk\) rộng \d+px, thiết kế khoảng \d+px\./,
  '/thieu': /Thiết kế có khu vực rộng \d+px, cao \d+px .* mang màu nền #00a[9a]6[56] mà trang không có/,
  '/mat-nen': /Thiết kế có khu vực rộng 1280px, cao \d+px .* mang màu nền #0[ab]3d2e mà trang không có/,
  '/nhieu-loi': /section\.hero\) cao \d+px, thiết kế khoảng \d+px/,
  '/khac-han': /số dòng chữ trên trang không khớp với thiết kế/,
};

let site;
before(async () => {
  site = await startSite(PAGES);
});
after(() => site.close());

describe('so với bản thiết kế', { timeout: 100_000 }, () => {
  test('mỗi kiểu lệch được báo đúng, trang đúng thì không báo gì', async (t) => {
    const root = await tempProject(t, {
      'kiemthu/cau-hinh.yaml': `url: ${site.url}\nthiết kế:\n  trang:\n${Object.keys(PAGES).map((page) => `    ${page}: mau@2x.png\n`).join('')}`,
    });
    await drawDesign(path.join(root, 'kiemthu/thiet-ke/mau@2x.png'), PAGES['/dung']);
    const { results, problems } = await compare(root);
    assert.deepEqual(problems, []);
    const of = Object.fromEntries(results.map((result) => [result.name.split(' ')[0], result]));
    assert.equal(Object.keys(of).length, Object.keys(PAGES).length);

    assert.equal(of['/dung'].status, 'pass', of['/dung'].error);
    assert.deepEqual(of['/dung'].warnings, []);
    for (const [page, message] of Object.entries(EXPECTED)) {
      assert.equal(of[page].status, 'fail', `${page} phải bị báo lỗi`);
      assert.match(of[page].error, message, page);
    }
    // Chỉ sai một thứ thì chỉ báo một lỗi, để người dùng không phải tự lọc.
    for (const page of ['/lech-phai', '/co-chu', '/mau-nen', '/mau-chu', '/nen-trang', '/nut-rong', '/khac-han']) assert.equal(of[page].error.split('\n').length, 1, of[page].error);

    // Tiêu đề vừa dời xa vừa đổi cỡ vẫn phải nhận ra.
    assert.match(of['/nhieu-loi'].error, /Cỡ chữ là 22px, thiết kế khoảng 2[567]px: chữ "Bán chạy trong tuần"/);
    assert.doesNotMatch(of['/nhieu-loi'].error, /trang không có/);

    // Khác nội dung thường do dữ liệu thật, nên chỉ cảnh báo.
    assert.equal(of['/noi-dung'].status, 'pass', of['/noi-dung'].error);
    assert.match(of['/noi-dung'].warnings.join('\n'), /Khác nội dung.*Xương rồng tai thỏ/);
    assert.match(of['/thua'].warnings.join('\n'), /Trang có mà thiết kế không có: chữ "Khuyến mãi mùa hè"/);
  });

  test('ảnh JPG, ảnh 3x và ảnh có ghi "màn hình" đều không bị báo oan', async (t) => {
    const root = await tempProject(t, {
      'kiemthu/cau-hinh.yaml': `url: ${site.url}\nthiet ke:\n  trang:\n    /dung: [a.jpg, "dien-thoai@3x.png", { ảnh: b.png, màn hình: 1024 }]\n    /mau-chu: a.jpg\n`,
    });
    const dir = path.join(root, 'kiemthu/thiet-ke');
    await Promise.all([
      drawDesign(path.join(dir, 'a.jpg'), PAGES['/dung'], { scale: 1 }),
      drawDesign(path.join(dir, 'dien-thoai@3x.png'), PAGES['/dung'], { width: 390, scale: 3 }),
      drawDesign(path.join(dir, 'b.png'), PAGES['/dung'], { width: 1024, scale: 1.5 }),
    ]);
    const { results } = await compare(root);
    assert.deepEqual(results.map(({ name }) => name), ['/dung so với a.jpg (máy tính, 1280px)', '/dung so với dien-thoai@3x.png (điện thoại, 390px)', '/dung so với b.png (máy tính, 1024px)', '/mau-chu so với a.jpg (máy tính, 1280px)']);
    for (const result of results.slice(0, 3)) {
      assert.equal(result.status, 'pass', `${result.name}: ${result.error}`);
      assert.deepEqual(result.warnings, []);
    }
    assert.match(results[3].error, /Màu chữ là #222222/);
  });
});
