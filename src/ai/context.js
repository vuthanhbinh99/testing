// Chọn những gì được gửi cho AI: gửi ít để tiết kiệm token, và không gửi file có thể chứa bí mật.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { LEVEL_NAMES } from '../levels.js';
import { summarize } from '../run.js';
import { toPosix } from '../text.js';

// Chỉ gửi mã nguồn. Nhờ vậy .env, .pem, file cấu hình và dữ liệu không bao giờ được gửi.
const SOURCE_FILE = /\.(jsx?|tsx?|mjs|cjs|mts|cts|vue|svelte|astro|php|py|java|kt|cs|go|rb|html?)$/i;
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[\w-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_\w{36}|\bAIza[\w-]{35}|\bxox[baprs]-[\w-]{10,}/;

const MAX_LIST_CHARS = 24_000;
const MAX_FILES = 12;
const MAX_FILE_CHARS = 60_000;
const MAX_TOTAL_CHARS = 160_000;
const MAX_FAILURES = 5;
const MAX_FAILURE_CHARS = 1200;

export const sourceFiles = (project) => project.files.filter((file) => SOURCE_FILE.test(file)).sort();

// Gom theo thư mục để không lặp lại đường dẫn: "src/cart: index.js, total.js".
function listByFolder(files) {
  const folders = new Map();
  for (const file of files) {
    const folder = path.posix.dirname(file);
    folders.set(folder, [...(folders.get(folder) ?? []), path.posix.basename(file)]);
  }
  const lines = [];
  let length = 0;
  let listed = 0;
  for (const [folder, names] of folders) {
    const line = `${folder}: ${names.join(', ')}`;
    if (length + line.length > MAX_LIST_CHARS) break;
    lines.push(line);
    length += line.length;
    listed += names.length;
  }
  return { text: lines.join('\n'), omitted: files.length - listed };
}

export function describeProject(project, { lastRun, notes }) {
  const list = listByFolder(sourceFiles(project));
  const tools = [
    ...project.targets.map(({ runner, dir }) => `${runner.name} (thư mục ${toPosix(path.relative(project.root, dir)) || '.'})`),
    ...project.config.tools.map((tool) => `${tool.name}: ${tool.command}`),
  ];
  const parts = [
    `Dự án: ${path.basename(project.root)}`,
    `Công cụ test: ${tools.join('; ') || 'chưa có'}`,
    `Địa chỉ web cho E2E: ${project.config.url ?? 'chưa cấu hình'}`,
    `File E2E đã có: ${project.e2eFiles.map((file) => path.basename(file)).join(', ') || 'chưa có'}`,
    `File mã nguồn và file test (thư mục: các file):\n${list.text || '(trống)'}`,
  ];
  if (project.design.images.length) parts.splice(4, 0, `Ảnh thiết kế: ${project.design.images.slice(0, 50).join(', ')}`);
  if (list.omitted) parts.push(`(Còn ${list.omitted} file không liệt kê vì dự án quá lớn.)`);
  if (lastRun) parts.push(describeRun(lastRun));
  if (notes.length) parts.push(`Việc đã làm trong phiên này:\n${notes.map((note) => `- ${note}`).join('\n')}`);
  return { text: parts.join('\n\n'), omitted: list.omitted };
}

function describeRun(run) {
  const { passed, failed } = summarize(run);
  // Bỏ đường dẫn tuyệt đối vì thường chứa tên người dùng của máy.
  const clean = (text) => String(text ?? '').replaceAll(run.root, '.').replaceAll(toPosix(run.root), '.').slice(0, MAX_FAILURE_CHARS);
  const failures = run.results.filter((result) => result.status === 'fail').slice(0, MAX_FAILURES);
  return [
    `Lần chạy test gần nhất: ${passed} đạt, ${failed} lỗi, ${run.problems.length} công cụ gặp lỗi.`,
    ...failures.map((f) => `- [${LEVEL_NAMES[f.level]}] ${f.name} (${f.file}): ${clean(f.error)}`),
    ...run.problems.map((p) => `- ${p.tool}: ${clean(p.message)}`),
  ].join('\n');
}

// Đọc các file AI yêu cầu. Chỉ nhận file có trong danh sách đã gửi, nên AI không thể đòi file khác.
export async function readForAi(project, wanted) {
  const allowed = new Set(sourceFiles(project));
  const sent = [];
  const skipped = [];
  let total = 0;
  for (const name of new Set(wanted.map((file) => toPosix(file).replace(/^\.\//, '')))) {
    const skip = (reason) => skipped.push({ name, reason });
    if (!allowed.has(name)) skip('không có trong danh sách file');
    else if (sent.length >= MAX_FILES) skip(`đã đủ ${MAX_FILES} file`);
    else {
      const content = await readFile(path.join(project.root, name), 'utf8').catch(() => null);
      if (content === null) skip('không đọc được');
      else if (SECRET.test(content)) skip('có vẻ chứa key hoặc mật khẩu');
      else if (content.length > MAX_FILE_CHARS) skip('file quá dài');
      else if (total + content.length > MAX_TOTAL_CHARS) skip('tổng dung lượng quá lớn');
      else {
        sent.push({ name, content });
        total += content.length;
      }
    }
  }
  return { sent, skipped, total };
}
