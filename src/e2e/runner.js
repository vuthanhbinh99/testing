// Chạy test E2E trong trình duyệt thật.

import path from 'node:path';
import { PAGE_LOAD_TIMEOUT_MS, resolveUrl, shortMessage } from '../browser.js';
import { makeResult } from '../results.js';
import { toPosix } from '../text.js';
import { checkDesign, notCompared } from '../design/check.js';
import { checkAllScreens, notChecked, watchNetwork } from '../ui/check.js';
import { describe, findElement } from './locator.js';
import { loadTest } from './testfile.js';

const STEP_TIMEOUT_MS = 5000;
const VIEWPORT = { width: 1280, height: 720 };
export const E2E_TOOL = 'Trình duyệt';

// ui: { screens, ignore }, hoặc null để bỏ qua các bước "kiểm tra giao diện".
// design: { dir, tolerance, ignore }, hoặc null để bỏ qua các bước "so với thiết kế".
// only: 'ui' hoặc 'design' khi người dùng chỉ chạy loại kiểm tra đó.
// Kết quả gồm một mục cho mỗi file, cộng các mục của từng bước kiểm tra giao diện và so với thiết kế.
export async function runE2e(files, { browser, root, url, reportDir, signal, stepTimeout = STEP_TIMEOUT_MS, ui = null, design = null, only = null }) {
  const results = [];
  for (const [index, file] of files.entries()) {
    if (signal?.aborted) break;
    const result = makeResult({ tool: E2E_TOOL, level: 'e2e', file: toPosix(path.relative(root, file)), name: path.basename(file), steps: [] });
    const screenResults = [];
    const started = Date.now();
    try {
      const test = await loadTest(file);
      result.name = test.name;
      await runTest(browser, test, result, { url, stepTimeout, screenshot: path.join(reportDir, `loi-${index + 1}.png`), checks: screenChecks({ ui, design, root, reportDir, key: index + 1 }), screenResults });
    } catch (error) {
      result.status = 'fail';
      result.error = shortMessage(error);
      const reason = 'không chạy được file test này';
      if (only === 'ui') screenResults.push(notChecked({ title: result.name, file: result.file, reason }));
      if (only === 'design') screenResults.push(notCompared({ title: result.name, file: result.file }, reason));
    }
    result.ms = Date.now() - started;
    if (!signal?.aborted) results.push(result, ...screenResults);
  }
  return results;
}

// Hai loại bước kiểm tra màn hình đang mở. run và fail trả về danh sách kết quả riêng, không tính vào kết quả của file test.
function screenChecks({ ui, design, root, reportDir, key }) {
  const checks = {};
  if (ui) {
    checks.checkUi = {
      run: (page, step, { file, network }) => checkAllScreens(page, { title: step.arg, file, network, screens: ui.screens, ignore: ui.ignore, root, reportDir }),
      fail: (step, { file, reason }) => [notChecked({ title: step.arg, file, reason })],
    };
  }
  if (design) {
    const target = (step, { file, name }) => ({ title: name, file, image: path.resolve(design.dir, step.arg) });
    checks.checkDesign = {
      run: async (page, step, context) => [await checkDesign(page, { ...target(step, context), tolerance: design.tolerance, ignore: design.ignore, reportDir, key: `e2e-${key}-${context.index + 1}` })],
      fail: (step, context) => [notCompared(target(step, context), context.reason)],
    };
  }
  return checks;
}

async function runTest(browser, test, result, { url, stepTimeout, screenshot, checks, screenResults }) {
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'vi-VN' });
  try {
    const page = await context.newPage();
    const network = watchNetwork(page);
    page.on('pageerror', (error) => result.warnings.push(`Lỗi JavaScript trên trang: ${shortMessage(error)}`));

    for (const [index, step] of test.steps.entries()) {
      const entry = { label: labelOf(step), status: result.status === 'fail' ? 'skip' : 'pass' };
      result.steps.push(entry);
      if (step.action === 'checkUi' || step.action === 'checkDesign') {
        const check = checks[step.action];
        const target = { file: result.file, name: result.name, index, network };
        if (!check) entry.status = 'skip';
        else if (entry.status === 'skip') screenResults.push(...check.fail(step, { ...target, reason: 'một bước trước đó bị lỗi' }));
        else {
          screenResults.push(...(await check.run(page, step, target)));
          await page.setViewportSize(VIEWPORT);
        }
        continue;
      }
      if (entry.status === 'skip') continue;
      const env = createEnv();
      try {
        const warning = await runStep(page, env.apply(step), { url, timeout: stepTimeout });
        if (warning) result.warnings.push(env.mask(`Bước ${index + 1}: ${warning}`));
      } catch (error) {
        entry.status = 'fail';
        result.status = 'fail';
        result.error = env.mask(`Bước ${index + 1}, ${entry.label}:\n${shortMessage(error)}`);
        const saved = await page.screenshot({ path: screenshot }).then(() => true, () => false);
        if (saved) result.images = [{ file: path.basename(screenshot), caption: 'Màn hình lúc bị lỗi' }];
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
}

async function runStep(page, { action, arg, value }, { url, timeout }) {
  const find = (kind) => findElement(page, arg, { kind, timeout });

  switch (action) {
    case 'open': {
      const response = await page.goto(resolveUrl(arg, url), { timeout: PAGE_LOAD_TIMEOUT_MS });
      return response && response.status() >= 400 ? `Trang trả về lỗi HTTP ${response.status()}.` : null;
    }
    case 'click':
    case 'check':
    case 'uncheck': {
      const { locator, warning } = await find(action === 'click' ? 'any' : 'checkbox');
      await locator[action]({ timeout });
      return warning;
    }
    case 'fill': {
      const { locator, warning } = await find('field');
      await locator.fill(value, { timeout });
      return warning;
    }
    case 'select': {
      const { locator, warning } = await find('field');
      await locator.selectOption(value, { timeout });
      return warning;
    }
    case 'press':
      await page.keyboard.press(arg);
      return null;
    case 'expectVisible':
      return (await find('any')).warning;
    case 'expectText':
      if (await waitUntil(page, timeout, async () => (await countVisibleText(page, arg)) > 0)) return null;
      throw new Error(`Không thấy chữ "${arg}" trên trang sau ${timeout / 1000} giây.`);
    case 'expectNoText':
      if (await waitUntil(page, timeout, async () => (await countVisibleText(page, arg)) === 0)) return null;
      throw new Error(`Chữ "${arg}" vẫn còn trên trang sau ${timeout / 1000} giây.`);
    case 'expectUrl':
      if (await waitUntil(page, timeout, () => page.url().includes(arg))) return null;
      throw new Error(`Địa chỉ trang không có "${arg}". Đang ở: ${page.url()}`);
    default:
      throw new Error(`Chưa hỗ trợ thao tác "${action}".`);
  }
}

const countVisibleText = (page, text) => page.getByText(text).filter({ visible: true }).count();

async function waitUntil(page, timeout, condition) {
  const deadline = Date.now() + timeout;
  while (true) {
    if (await condition()) return true;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(100);
  }
}

// Thay ${TEN_BIEN} bằng biến môi trường để không phải ghi mật khẩu vào file test,
// và che lại giá trị đó trong thông báo lỗi.
function createEnv() {
  const used = new Map();
  const replace = (text) =>
    text.replace(/\$\{(\w+)\}/g, (_, name) => {
      const value = process.env[name];
      if (value === undefined) throw new Error(`Chưa đặt biến môi trường ${name}.`);
      if (value) used.set(name, value);
      return value;
    });
  return {
    apply: (step) => ({
      ...step,
      arg: typeof step.arg === 'string' ? replace(step.arg) : Object.fromEntries(Object.entries(step.arg).map(([k, v]) => [k, replace(v)])),
      value: step.value === undefined ? undefined : replace(step.value),
    }),
    mask: (text) => [...used].reduce((masked, [name, value]) => masked.replaceAll(value, `\${${name}}`), text),
  };
}

// Dùng nội dung gốc trong file (còn nguyên ${...}) nên mật khẩu không lọt vào báo cáo.
function labelOf({ verb, arg, value }) {
  const target = typeof arg === 'string' ? `"${arg}"` : describe(arg);
  return value === undefined ? `${verb} ${target}` : `${verb} ${target} = "${value}"`;
}
