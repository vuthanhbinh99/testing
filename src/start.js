// Hỏi người dùng muốn kiểm tra dự án nào, khi họ bấm đúp vào start.cmd chứ không gõ lệnh kèm thư mục.
// Tester thường chỉ có địa chỉ trang web, không có mã nguồn. Khi đó tool tự tạo một thư mục để chứa test và báo cáo.

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { initProject } from './config.js';
import { slug, toolHome } from './text.js';

const lastFile = () => path.join(toolHome(), 'du-an-gan-nhat.txt');
const isFolder = async (folder) => (await stat(folder).catch(() => null))?.isDirectory() ?? false;

// Trả về thư mục dự án, hoặc null nếu người dùng thoát.
export async function chooseProject({ ask, log, sites = path.join(homedir(), 'KiemThu') }) {
  const saved = (await readFile(lastFile(), 'utf8').catch(() => '')).trim();
  const last = saved && (await isFolder(saved)) ? saved : null;
  log('Bạn muốn kiểm tra gì?');
  log('  - Trang web: dán địa chỉ trang, ví dụ https://example.com');
  log('  - Dự án có mã nguồn: kéo thư mục dự án thả vào cửa sổ này');
  if (last) log(`  - Mở lại lần trước (${last}): chỉ cần nhấn Enter`);

  while (true) {
    const answer = await ask('\nĐịa chỉ hoặc thư mục: ');
    if (answer === null || ['exit', 'thoat'].includes(slug(answer))) return null;
    const text = answer.trim().replace(/^(["'])(.*)\1$/, '$2'); // Windows tự thêm dấu nháy khi kéo thả
    const folder = text ? await openTarget(text, { sites, log }) : last;
    if (folder) {
      await mkdir(toolHome(), { recursive: true });
      await writeFile(lastFile(), folder, 'utf8');
      return folder;
    }
    log(text ? `Không thấy thư mục "${text}". Địa chỉ trang web thì cần có dạng https://ten-trang.com` : 'Bạn chưa nhập gì.');
  }
}

async function openTarget(text, { sites, log }) {
  if (await isFolder(text)) return path.resolve(text);
  const url = readUrl(text);
  if (!url) return null;
  const folder = path.join(sites, url.host.replace(':', '-'));
  const created = await initProject(folder, url.origin, url.pathname + url.search);
  log(created.length ? `Đã tạo thư mục chứa test và báo cáo của trang này: ${folder}` : `Mở lại thư mục đã có của trang này: ${folder}`);
  return folder;
}

// Người dùng hay gõ thiếu https://. Trang chạy trên máy mình thì thường chỉ có http.
function readUrl(text) {
  const isLocal = /^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(text);
  const isSite = /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?(\/|$)/i.test(text);
  const full = /^https?:\/\//i.test(text) ? text : isLocal ? `http://${text}` : isSite ? `https://${text}` : null;
  return full && URL.canParse(full) ? new URL(full) : null;
}
