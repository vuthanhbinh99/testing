// Trang mẫu và ảnh thiết kế để thử việc so với bản thiết kế.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { runProject } from '../src/run.js';
import { scanProject } from '../src/scan.js';
import { html, shared } from './ui-helpers.js';

const PRODUCTS = [['Trầu bà lá xẻ', '320.000đ'], ['Lưỡi hổ mini', '90.000đ'], ['Kim tiền', '450.000đ']];
const STYLE = `*{box-sizing:border-box}body{padding:0;color:#222;background:#f6f7f9}
header{padding:16px 40px;background:#fff;border-bottom:1px solid #e3e5e8;font-weight:bold}
.hero{padding:40px;background:#0b3d2e;color:#fff}.hero h1{font-size:34px;line-height:1.2;margin:0 0 12px}.hero p{margin:0 0 20px}
button{padding:12px 24px;border:0;border-radius:8px;background:#0a6;color:#fff;font:bold 16px Arial}
main{padding:32px 40px}h2{font-size:26px;margin:0 0 16px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.card{background:#fff;border:1px solid #d5d8dd;border-radius:12px;padding:16px}.card h3{font-size:17px;margin:0 0 4px}.price{color:#c0392b;font-weight:bold;margin:0}
.form{margin-top:32px;display:flex;gap:12px}.form input{width:260px;height:44px;border:1px solid #b8bdc4;border-radius:6px;font:16px Arial;padding:0 12px}
@media(max-width:600px){.grid{grid-template-columns:1fr}header,.hero,main{padding-left:16px;padding-right:16px}.form{flex-wrap:wrap}}`;

// css, first: phần làm cho trang khác với bản thiết kế.
export const shop = ({ css = '', first = PRODUCTS[0][0], before = '' } = {}) =>
  html(
    `<header>Vườn Xanh</header><section class="hero"><h1>Cây cảnh cho góc làm việc</h1><p>Giao trong ngày tại Hà Nội. Đổi trả miễn phí trong 7 ngày.</p><button>Mua ngay</button></section>
    <main>${before}<h2>Bán chạy trong tuần</h2><div class="grid">${PRODUCTS.map(([name, price], i) => `<div class="card"><h3>${i ? name : first}</h3><p class="price">${price}</p></div>`).join('')}</div>
    <div class="form"><input placeholder="Email của bạn"><button id="dk">Đăng ký nhận tin</button></div></main>`,
    STYLE + css,
  );

// Chụp nội dung thành ảnh thiết kế. Ảnh gấp nhiều lần rồi thu nhỏ có nét chữ khác ảnh chụp trang, giống ảnh xuất từ phần mềm thiết kế.
export async function drawDesign(file, content, { width = 1280, scale = 2 } = {}) {
  await mkdir(path.dirname(file), { recursive: true });
  const context = await (await shared.openBrowser()).newContext({ viewport: { width, height: 800 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  await page.setContent(content);
  await page.screenshot({ path: file, fullPage: true, ...(/\.jpe?g$/.test(file) && { type: 'jpeg', quality: 85 }) });
  await context.close();
}

export const compare = async (root) => runProject(await scanProject(root), { level: 'design', openBrowser: shared.openBrowser });
