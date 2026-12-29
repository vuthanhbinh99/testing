// Kiểm tra giao diện của trang đang mở ở một hoặc nhiều cỡ màn hình.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { shortMessage } from '../browser.js';
import { makeResult } from '../results.js';
import { compareWithBaseline, screenKey } from './baseline.js';
import { describeIssues, deviceOf, markOf, PHONE_MAX, settle, takeScreenshot, viewportOf } from './capture.js';
import { inspectPage } from './inspect.js';

export const UI_TOOL = 'Giao diện';

const uiResult = (fields) => makeResult({ tool: UI_TOOL, level: 'ui', ...fields });

// Không kiểm tra được thì phải tính là lỗi, không được im lặng bỏ qua.
export const notChecked = ({ title, file, reason }) => uiResult({ file, name: title, status: 'fail', error: `Chưa kiểm tra được giao diện vì ${reason.replace(/\.$/, '')}.` });

// Theo dõi file tải lỗi. Chuyển sang trang khác thì tính lại từ đầu.
export function watchNetwork(page) {
  let failures = new Map();
  const isPageLoad = (request) => {
    try {
      return request.isNavigationRequest() && request.frame() === page.mainFrame();
    } catch {
      return false; // Yêu cầu của service worker không thuộc khung nào.
    }
  };
  const note = (request, reason) => failures.set(request.url(), { url: request.url(), type: request.resourceType(), reason });
  page.on('request', (request) => {
    if (isPageLoad(request)) failures = new Map();
  });
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? 'không rõ lý do';
    if (reason !== 'net::ERR_ABORTED') note(request, reason);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) note(response.request(), `HTTP ${response.status()}`);
  });
  return () => [...failures.values()];
}

const FILE_KINDS = { stylesheet: 'file CSS', script: 'file JavaScript', font: 'phông chữ', image: 'ảnh' };

// Ảnh từ trang khác mà không thấy trên màn hình thường là ảnh theo dõi của quảng cáo và thống kê, nên không báo.
function networkIssues(failures, brokenImages, pageUrl) {
  const isHidden = ({ type, url }) => type === 'image' && (brokenImages.includes(url) || new URL(url).origin !== new URL(pageUrl).origin);
  return failures
    .filter((failure) => FILE_KINDS[failure.type] && !isHidden(failure))
    .map(({ type, url, reason }) => ({ severity: type === 'stylesheet' ? 'error' : 'warning', message: `Không tải được ${FILE_KINDS[type]}: ${url} (${reason}).` }));
}

// Kiểm tra trang ở đúng cỡ màn hình đang mở. source: phân biệt các trang trùng tên ở những file test khác nhau.
export async function checkScreen(page, { title, file, source = '', width, ignore, network, root, reportDir, extra = [] }) {
  const started = Date.now();
  const result = uiResult({ file, name: `${title} (${deviceOf(width)}, ${width}px)` });
  try {
    await settle(page);
    const found = await page.evaluate(inspectPage, { ignore, checkViewportTag: width < PHONE_MAX });
    if (found.badSelector) throw new Error(`Mục "bỏ qua" có bộ chọn CSS sai: "${found.badSelector}".`);
    const key = screenKey({ title, source, width });
    const image = await takeScreenshot(page);
    const imageFile = `giao-dien-${key}.png`;
    await writeFile(path.join(reportDir, imageFile), image);
    result.screen = { key, title, width, image: imageFile };

    const issues = [...found.issues, ...networkIssues(network(), found.brokenImages, page.url()), ...extra];
    if (found.tooLarge) issues.push({ severity: 'warning', message: 'Trang có quá nhiều nội dung nên chỉ kiểm tra được phần đầu.' });
    const images = [];
    const comparison = await compareWithBaseline(root, key, image, found.ignoredAreas);
    result.screen.compared = comparison !== null;
    if (comparison?.changed) {
      const { percent, taller, approved, diff } = comparison;
      const size = taller ? `, trang ${taller > 0 ? 'dài' : 'ngắn'} hơn ${Math.abs(taller)}px` : '';
      issues.push({ severity: 'error', message: `Khác với ảnh đã duyệt ${percent < 0.1 ? 'dưới 0,1' : percent.toFixed(1).replace('.', ',')}%${size}. Nếu thay đổi này là đúng, gõ /approve.` });
      for (const [suffix, data, caption] of [['khac', diff, 'Chỗ khác nhau (màu đỏ)'], ['da-duyet', approved, 'Ảnh đã duyệt']]) {
        await writeFile(path.join(reportDir, `giao-dien-${key}-${suffix}.png`), data);
        images.push({ file: `giao-dien-${key}-${suffix}.png`, caption });
      }
    }

    const listed = describeIssues(result, issues);
    const marks = listed.map((issue, index) => (issue.rect ? markOf(issue, index + 1, image) : null)).filter(Boolean);
    result.images = [{ file: imageFile, caption: 'Ảnh chụp trang', marks }, ...images];
  } catch (error) {
    Object.assign(result, { status: 'fail', error: `Không kiểm tra được giao diện: ${shortMessage(error)}` });
  }
  result.ms = Date.now() - started;
  return result;
}

// Dùng trong test E2E: đổi cỡ cửa sổ của trang đang mở, giữ nguyên trạng thái như đã đăng nhập.
export async function checkAllScreens(page, { screens, ...options }) {
  const results = [];
  for (const width of screens) {
    await page.setViewportSize(viewportOf(width));
    results.push(await checkScreen(page, { ...options, source: options.file, width }));
  }
  return results;
}
