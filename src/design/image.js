// Đọc ảnh thiết kế (PNG, JPG, WebP) và đưa về đúng chiều rộng của trang.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { MAX_HEIGHT } from '../ui/capture.js';

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
export const IMAGE_TYPES = Object.keys(TYPES);

// Các chiều rộng hay gặp khi xuất ảnh 2x hoặc 3x của màn hình điện thoại mà quên ghi "@2x" trong tên.
const LIKELY_SCALED = { 720: 2, 750: 2, 780: 2, 786: 2, 804: 2, 824: 2, 828: 2, 860: 2, 880: 2, 1080: 3, 1125: 3, 1170: 3, 1179: 3, 1206: 3, 1242: 3, 1290: 3, 1320: 3, 2880: 2, 3840: 2 };

// width: chiều rộng màn hình của thiết kế nếu người dùng có ghi. Không ghi thì tính theo ảnh và đuôi "@2x" trong tên file.
// Trả về { width, height, png, lossy, hint }: ảnh đã đưa về đúng cỡ màn hình, có bị nén mất màu không, và lời nhắc nếu nghi cỡ ảnh bị hiểu sai.
export async function loadDesign(browser, file, width) {
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw new Error(`ảnh thiết kế phải là ${IMAGE_TYPES.join(', ')}, không dùng được ${path.basename(file)}`);
  const buffer = await readFile(file).catch(async (error) => {
    throw error.code === 'ENOENT' ? new Error(`không thấy ảnh thiết kế ${file}. ${await listImages(path.dirname(file))}`) : error;
  });

  // Nhờ trình duyệt giải mã và thu nhỏ, vì nó đọc được mọi loại ảnh thông dụng và đổi đúng hệ màu.
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const scale = Number(path.basename(file).match(/@(\d(?:\.\d)?)x\.\w+$/i)?.[1] ?? 1);
    const read = await page.evaluate(readImage, { base64: buffer.toString('base64'), type, scale, width, maxHeight: MAX_HEIGHT });
    if (read.error) throw new Error(`không đọc được ảnh thiết kế ${file}`);
    const likely = !width && scale === 1 ? LIKELY_SCALED[read.sourceWidth] : null;
    const hint = likely
      ? `Tool hiểu ảnh thiết kế là màn hình rộng ${read.width}px. Nếu đây là ảnh ${likely}x của màn hình ${Math.round(read.width / likely)}px, hãy đổi tên ảnh cho có đuôi "@${likely}x", ví dụ trang-chu@${likely}x.png.`
      : null;
    return { width: read.width, height: read.height, png: Buffer.from(read.png, 'base64'), lossy: type !== 'image/png', hint };
  } finally {
    await context.close().catch(() => {});
  }
}

async function listImages(dir) {
  const names = (await readdir(dir).catch(() => [])).filter((name) => TYPES[path.extname(name).toLowerCase()]);
  return names.length ? `Thư mục đó đang có: ${names.slice(0, 10).join(', ')}` : 'Thư mục đó chưa có ảnh nào';
}

export const pixelsOf = (png) => PNG.sync.read(png);

// Chạy trong trình duyệt nên không dùng được gì bên ngoài hàm.
async function readImage({ base64, type, scale, width, maxHeight }) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const source = await createImageBitmap(new Blob([bytes], { type })).catch(() => null);
  if (!source) return { error: true };
  const target = width ?? Math.round(source.width / scale);
  const height = Math.max(1, Math.round((source.height * target) / source.width));
  const canvas = new OffscreenCanvas(target, Math.min(height, maxHeight));
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; // ảnh PNG có phần trong suốt
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(source, 0, 0, target, height);
  const data = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let text = '';
  for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { sourceWidth: source.width, width: canvas.width, height: canvas.height, png: btoa(text) };
}
