// So trang đang mở với ảnh thiết kế, ở đúng chiều rộng của ảnh.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveUrl, shortMessage } from '../browser.js';
import { makeResult } from '../results.js';
import { toPosix } from '../text.js';
import { describeIssues, deviceOf, markOf, MAX_HEIGHT, PHONE_MAX, settle, takeScreenshot, viewportOf } from '../ui/capture.js';
import { inspectPage } from '../ui/inspect.js';
import { runParallel, visitPage } from '../ui/runner.js';
import { compareDesign } from './compare.js';
import { loadDesign, pixelsOf } from './image.js';

export const DESIGN_TOOL = 'So với bản thiết kế';

const designResult = (fields) => makeResult({ tool: DESIGN_TOOL, level: 'design', ...fields });
const nameOf = ({ title, image }) => (image ? `${title} so với ${path.basename(image)}` : title);

// designs: [{ page, image, width }], image là đường dẫn đầy đủ của ảnh.
export async function runDesign({ designs, tolerance, ignore }, { browser, root, url, reportDir, signal }) {
  let number = 0;
  const jobs = designs.map((design) => ({ ...design, number: (number += 1) }));
  return runParallel(jobs, signal, async ({ page: title, image, width, number: id }) => {
    const options = { title, file: toPosix(path.relative(root, image)), image, width, tolerance, ignore, reportDir, key: `trang-${id}` };
    const loaded = await openDesign(browser, options);
    if (loaded.failed) return loaded.failed;
    return visitPage(browser, { address: resolveUrl(title, url), viewport: designViewport(loaded.design), step: 'so với thiết kế' }, {
      check: (page, { extra }) => compareOpenPage(page, loaded.design, { ...options, extra }),
      failed: (reason) => notCompared(options, reason),
    });
  });
}

// Dùng trong test E2E: so trang đang mở, giữ nguyên trạng thái như đã đăng nhập.
export async function checkDesign(page, options) {
  const { design, failed } = await openDesign(page.context().browser(), options);
  if (failed) return failed;
  await page.setViewportSize(designViewport(design));
  return compareOpenPage(page, design, options);
}

// Không so được thì phải tính là lỗi, không được im lặng bỏ qua.
export const notCompared = (target, reason) =>
  designResult({ file: target.file, name: nameOf(target), status: 'fail', error: `Chưa so được với thiết kế vì ${reason.replace(/\.$/, '')}.` });

async function openDesign(browser, options) {
  try {
    const design = await loadDesign(browser, options.image, options.width);
    if (design.width < 240 || design.width > 3840) throw new Error(`ảnh thiết kế rộng ${design.width}px, tool chỉ mở được màn hình rộng từ 240 đến 3840px`);
    return { design };
  } catch (error) {
    return { failed: notCompared(options, shortMessage(error)) };
  }
}

// Ảnh thiết kế chỉ cao bằng một màn hình thì mở cửa sổ đúng cỡ đó, để phần canh theo chiều cao màn hình nằm đúng chỗ.
function designViewport({ width, height }) {
  const isOneScreen = height >= 500 && height <= (width < PHONE_MAX ? 1000 : 1400);
  return isOneScreen ? { width, height } : viewportOf(width);
}

async function compareOpenPage(page, design, { title, file, image, tolerance, ignore, reportDir, key, extra = [] }) {
  const started = Date.now();
  const result = designResult({ file, name: `${nameOf({ title, image })} (${deviceOf(design.width)}, ${design.width}px)` });
  try {
    await settle(page);
    const found = await page.evaluate(inspectPage, { ignore, partsOnly: true });
    if (found.badSelector) throw new Error(`Mục "bỏ qua" có bộ chọn CSS sai: "${found.badSelector}".`);
    const screenshot = await takeScreenshot(page);
    const pageFile = `thiet-ke-${key}-trang.png`;
    const designFile = `thiet-ke-${key}-mau.png`;
    await Promise.all([writeFile(path.join(reportDir, pageFile), screenshot), writeFile(path.join(reportDir, designFile), design.png)]);

    const issues = compareDesign({ page: pixelsOf(screenshot), design: pixelsOf(design.png), ...found, tolerance, lossy: design.lossy });
    issues.push(...extra);
    if (design.hint) issues.push({ severity: 'warning', message: design.hint });
    if (design.height >= MAX_HEIGHT) issues.push({ severity: 'warning', message: `Ảnh thiết kế quá dài nên chỉ so ${MAX_HEIGHT}px đầu.` });

    const listed = describeIssues(result, issues);
    const marksOn = (picture, side) => listed.flatMap((issue, index) => (issue[side] ?? []).map((rect) => markOf({ rect, severity: issue.severity }, index + 1, picture))).filter(Boolean);
    result.images = [
      { file: pageFile, caption: 'Trang web', marks: marksOn(screenshot, 'pageRects') },
      { file: designFile, caption: 'Bản thiết kế', marks: marksOn(design.png, 'designRects') },
    ];
  } catch (error) {
    Object.assign(result, { status: 'fail', error: `Không so được với thiết kế: ${shortMessage(error)}` });
  }
  result.ms = Date.now() - started;
  return result;
}
