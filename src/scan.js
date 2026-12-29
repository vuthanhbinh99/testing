// Quét dự án: có công cụ test nào, bao nhiêu file test, thiếu gì. Không ghi gì vào dự án.

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { designDir, e2eDir, loadConfig, TOOL_DIR, UserError } from './config.js';
import { IMAGE_TYPES } from './design/image.js';
import { loadTest } from './e2e/testfile.js';
import { levelOf, TEST_LEVELS } from './levels.js';
import { detectRunners } from './runners.js';
import { toPosix } from './text.js';

const IGNORED_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', 'venv', 'target', 'bin', 'obj', TOOL_DIR]);
const OLD_TOOL_DIR = 'kiemthu'; // tên thư mục trước khi đổi sang tiếng Anh
const MAX_ENTRIES = 100_000;

const JS_TEST = /(\.(test|spec)\.[cm]?[jt]sx?$)|((^|\/)__tests__\/.*\.[cm]?[jt]sx?$)/;
const PHP_TEST = /(^|\/)tests\/.*\.php$/i;
const PHP_SUPPORT_FILE = /(^|\/)(Pest|TestCase|CreatesApplication|bootstrap)\.php$/;

// Có dự án thuộc loại này nhưng tool chưa tự chạy được, cần khai báo lệnh.
const OTHER_PROJECTS = [
  [/(^|\/)(pyproject\.toml|requirements\.txt|setup\.py)$/, 'Python'],
  [/(^|\/)pom\.xml$/, 'Java (Maven)'],
  [/(^|\/)build\.gradle(\.kts)?$/, 'Java/Kotlin (Gradle)'],
  [/\.(cs|fs|vb)proj$/, '.NET'],
  [/(^|\/)go\.mod$/, 'Go'],
  [/(^|\/)Gemfile$/, 'Ruby'],
];

async function listFiles(root) {
  const files = [];
  const queue = [''];
  let entries = 0;
  while (queue.length) {
    const dir = queue.shift();
    const children = await readdir(path.join(root, dir), { withFileTypes: true }).catch((error) => {
      if (dir === '') throw error;
      return []; // Thư mục con không đọc được thì bỏ qua.
    });
    entries += children.length;
    if (entries > MAX_ENTRIES) throw new UserError(`${root} quá lớn. Hãy chọn đúng thư mục của dự án.`);
    for (const child of children) {
      const relative = dir ? `${dir}/${child.name}` : child.name;
      if (child.isFile()) files.push(relative);
      else if (child.isDirectory() && !child.name.startsWith('.') && !IGNORED_DIRS.has(child.name)) queue.push(relative);
    }
  }
  return files;
}

export async function scanProject(folder) {
  const root = path.resolve(folder);
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) throw new UserError(`Không tìm thấy thư mục: ${root}`);

  const config = await loadConfig(root);
  const files = await listFiles(root);
  const warnings = [];
  const exists = (name) => stat(path.join(root, name)).then(() => true, () => false);
  if ((await exists(OLD_TOOL_DIR)) && !(await exists(TOOL_DIR))) warnings.push(`Thư mục ${OLD_TOOL_DIR} là của bản cũ nên không được dùng. Bản này dùng thư mục ${TOOL_DIR}, gõ /init <địa chỉ web> để tạo`);

  const runners = [];
  for (const file of files.filter((name) => /(^|\/)(package|composer)\.json$/.test(name))) {
    let detected;
    try {
      detected = detectRunners(path.join(root, file));
    } catch (error) {
      warnings.push(`Không đọc được ${file}: ${error.message}`);
      continue;
    }
    for (const item of detected) {
      // Trong monorepo, công cụ khai báo ở thư mục cha đã chạy luôn test của thư mục con.
      const covered = runners.some((other) => other.runner.id === item.runner.id && isInside(item.dir, other.dir));
      if (!covered) runners.push(item);
    }
  }

  const playwrightFiles = new Set();
  if (runners.some((item) => item.runner.id === 'playwright')) {
    for (const file of files.filter((name) => JS_TEST.test(name))) {
      const text = await readFile(path.join(root, file), 'utf8').catch(() => '');
      if (text.includes('@playwright/test')) playwrightFiles.add(file);
    }
  }

  const targets = runners.map(({ runner, dir, bin }) => {
    const prefix = toPosix(path.relative(root, dir));
    const own = files.filter((file) => (!prefix || file.startsWith(`${prefix}/`)) && isTestOf(runner, file, playwrightFiles));
    const counts = Object.fromEntries(TEST_LEVELS.map((level) => [level, 0]));
    for (const file of own) counts[runner.level ?? levelOf(file)] += 1;
    if (!bin) warnings.push(`${runner.name} chưa được cài. Hãy chạy "${runner.install}" trong ${dir}`);
    return { runner, dir, bin, counts, label: prefix ? `${runner.name} (${prefix})` : runner.name };
  });

  if (!config.tools.length) {
    for (const [pattern, language] of OTHER_PROJECTS) {
      const sample = files.find((file) => pattern.test(file));
      if (sample) warnings.push(`Có dự án ${language} (${sample}). Muốn chạy test, hãy khai báo lệnh ở mục "tools" trong testkit/config.yaml`);
    }
  }

  const e2eFiles = await listE2eFiles(root);
  const steps = await listSteps(e2eFiles);
  const design = await planDesign(root, config, steps);
  if (design.unused.length) {
    const names = design.unused.slice(0, 5).join(', ');
    warnings.push(`Có ${design.unused.length} ảnh thiết kế chưa được dùng: ${names}${design.unused.length > 5 ? '...' : ''}. Hãy ghi ảnh thuộc trang nào ở mục "design" trong testkit/config.yaml`);
  }
  return { root, config, files, targets, e2eFiles, ui: planUi(config, steps), design, warnings };
}

// pages: các trang mở trực tiếp để kiểm tra giao diện. e2eFiles: file E2E có bước "checkUi".
function planUi({ url, ui }, steps) {
  const opened = steps.filter((step) => step.action === 'open').map((step) => step.arg);
  // Địa chỉ chứa ${VAR_NAME} có thể là thông tin bí mật nên không tự mở.
  const usable = opened.filter((page) => !page.includes('${') && (url || /^https?:/i.test(page)));
  const pages = ui.pages ?? (usable.length ? [...new Set(usable)] : url ? ['/'] : []);
  return { pages, screens: ui.screens, ignore: ui.ignore, e2eFiles: filesWith('checkUi', steps) };
}

async function planDesign(root, { ui, design }, steps) {
  const dir = designDir(root);
  const names = await readdir(dir, { recursive: true }).catch(() => []);
  const images = names.filter((name) => IMAGE_TYPES.includes(path.extname(name).toLowerCase())).map(toPosix).sort();
  const used = new Set([...design.designs.map(({ image }) => image), ...steps.filter((step) => step.action === 'checkDesign').map((step) => path.resolve(dir, step.arg))].map((file) => file.toLowerCase()));
  return { ...design, dir, ignore: ui.ignore, images, unused: images.filter((name) => !used.has(path.resolve(dir, name).toLowerCase())), e2eFiles: filesWith('checkDesign', steps) };
}

// Mọi bước của các file E2E, kèm file chứa nó.
async function listSteps(e2eFiles) {
  const all = [];
  for (const file of e2eFiles) {
    const test = await loadTest(file).catch(() => null);
    // File viết sai cũng được giữ lại, để lúc chạy báo lỗi thay vì lặng lẽ bỏ qua.
    if (!test) all.push({ file, action: null });
    else all.push(...test.steps.map((step) => ({ ...step, file })));
  }
  return all;
}

const filesWith = (action, steps) => [...new Set(steps.filter((step) => step.action === action || step.action === null).map((step) => step.file))];

function isTestOf(runner, file, playwrightFiles) {
  if (runner.manifest === 'composer.json') return PHP_TEST.test(file) && !PHP_SUPPORT_FILE.test(file);
  return JS_TEST.test(file) && (runner.id === 'playwright') === playwrightFiles.has(file);
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

async function listE2eFiles(root) {
  const dir = e2eDir(root);
  const entries = await readdir(dir, { recursive: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries.filter((name) => /\.ya?ml$/i.test(name)).sort().map((name) => path.join(dir, name));
}
