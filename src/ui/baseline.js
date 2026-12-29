// So ảnh chụp với ảnh đã được người dùng duyệt, để bắt những thay đổi mà quy tắc không biết là đúng hay sai: màu, vị trí, cỡ chữ.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { reportsDir, TOOL_DIR, UserError } from '../config.js';
import { slug } from '../text.js';

const MIN_CHANGED_PIXELS = 100; // Cùng một máy thì hai ảnh gần như giống hệt, nên chỉ cần bỏ qua sai lệch rất nhỏ.
const MANIFEST = 'giao-dien.json';

export const baselineDir = (root) => path.join(root, TOOL_DIR, 'anh-chuan');

// Tên file ảnh: phần đầu để người đọc nhận ra trang, mã băm để hai trang có tên gần giống không trùng nhau.
export function screenKey({ title, source, width }) {
  const hash = createHash('sha256').update(`${source}|${title}`).digest('hex').slice(0, 8);
  return `${slug(title).slice(0, 40) || 'trang'}-${hash}-${width}`;
}

export async function compareWithBaseline(root, key, buffer, ignoredAreas) {
  const file = path.join(baselineDir(root), `${key}.png`);
  const approved = await readFile(file).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!approved) return null;
  if (approved.equals(buffer)) return { changed: false };

  const [before, after] = [PNG.sync.read(approved), PNG.sync.read(buffer)];
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const mask = new Uint8Array(width * height);
  for (const area of ignoredAreas) {
    const right = Math.min(width, Math.ceil(area.x + area.width));
    for (let y = Math.max(0, Math.floor(area.y)); y < Math.min(height, area.y + area.height); y += 1) {
      mask.fill(1, y * width + Math.min(width, Math.max(0, Math.floor(area.x))), y * width + Math.max(0, right));
    }
  }
  const diff = new PNG({ width, height });
  const pixels = pixelmatch(resize(before, width, height).data, resize(after, width, height).data, diff.data, width, height, { ignoreMask: mask });
  if (pixels < MIN_CHANGED_PIXELS) return { changed: false };
  return { changed: true, approved, diff: PNG.sync.write(diff), percent: (pixels / (width * height)) * 100, taller: after.height - before.height };
}

// Phần thêm vào để trong suốt, nên luôn được tính là khác.
function resize(image, width, height) {
  if (image.width === width && image.height === height) return image;
  const larger = new PNG({ width, height, fill: true });
  larger.data.fill(0);
  PNG.bitblt(image, larger, 0, 0, image.width, image.height, 0, 0);
  return larger;
}

// Ghi lại các ảnh đã chụp trong lần chạy này, để lệnh /approve biết ảnh nào thuộc trang nào.
export async function saveManifest(reportDir, results) {
  const screens = results.filter((result) => result.screen).map(({ screen, status }) => ({ ...screen, failed: status === 'fail' }));
  if (screens.length) await writeFile(path.join(reportDir, MANIFEST), JSON.stringify(screens, null, 2), 'utf8');
}

// Duyệt ảnh của lần kiểm tra giao diện gần nhất. title: chỉ duyệt trang có tên này.
export async function approveLatest(root, title) {
  const reports = (await readdir(reportsDir(root)).catch(() => [])).sort().reverse();
  for (const name of reports) {
    const dir = path.join(reportsDir(root), name);
    const text = await readFile(path.join(dir, MANIFEST), 'utf8').catch(() => null);
    if (text === null) continue;
    const all = JSON.parse(text);
    const screens = all.filter((screen) => !title || screen.title === title);
    if (!screens.length) throw new UserError(`Không có trang "${title}" trong lần kiểm tra gần nhất. Đang có: ${[...new Set(all.map((screen) => screen.title))].join(', ')}`);
    await mkdir(baselineDir(root), { recursive: true });
    for (const { key, image } of screens) await copyFile(path.join(dir, image), path.join(baselineDir(root), `${key}.png`));
    return { report: name, screens };
  }
  throw new UserError('Chưa có ảnh nào để duyệt. Gõ /run ui trước.');
}
