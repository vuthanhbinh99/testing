// Mở từng trang ở từng cỡ màn hình và kiểm tra giao diện.

import { isOffline, PAGE_LOAD_TIMEOUT_MS, resolveUrl, shortMessage } from '../browser.js';
import { viewportOf } from './capture.js';
import { checkScreen, notChecked, watchNetwork } from './check.js';

const LOAD_WAIT_MS = 15_000;
const PARALLEL = 3; // Đã đo: 6 trang một lúc gần như không nhanh hơn mà tốn gấp đôi bộ nhớ.

export async function runUi({ pages, screens, ignore }, { browser, root, url, reportDir, signal }) {
  const jobs = pages.flatMap((title) => screens.map((width) => ({ title, width })));
  return runParallel(jobs, signal, ({ title, width }) => {
    const address = resolveUrl(title, url);
    const step = 'kiểm tra giao diện';
    return visitPage(browser, { address, viewport: viewportOf(width), step }, {
      check: (page, { network, extra }) => checkScreen(page, { title, file: address, width, ignore, network, root, reportDir, extra }),
      failed: (reason) => notChecked({ title: `${title} (${width}px)`, file: address, reason }),
    });
  });
}

export async function runParallel(jobs, signal, work) {
  const results = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && !signal?.aborted) {
      const index = next;
      next += 1;
      results[index] = await work(jobs[index]);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return results.filter(Boolean);
}

// Mở một trang rồi gọi check(page, { network, extra }). Không mở được thì trả về failed(lý do).
// step: tên bước E2E nên dùng khi trang này cần đăng nhập.
export async function visitPage(browser, { address, viewport, step }, { check, failed }) {
  const context = await browser.newContext({ viewport, locale: 'vi-VN' });
  try {
    const page = await context.newPage();
    const network = watchNetwork(page);
    const extra = [];
    page.on('pageerror', (error) => extra.push({ severity: 'warning', message: `Lỗi JavaScript trên trang: ${shortMessage(error)}` }));
    // Có trang không bao giờ tải xong hẳn vì quảng cáo hoặc thống kê, nên chỉ đợi thêm một lúc rồi vẫn kiểm tra.
    const response = await page.goto(address, { timeout: PAGE_LOAD_TIMEOUT_MS, waitUntil: 'domcontentloaded' });
    const loaded = await page.waitForLoadState('load', { timeout: LOAD_WAIT_MS }).then(() => true, () => false);
    if (!loaded) extra.push({ severity: 'warning', message: `Sau ${LOAD_WAIT_MS / 1000} giây trang vẫn chưa tải xong, nên kết quả có thể chưa đủ.` });
    if (response && response.status() >= 400) return failed(`trang trả về lỗi HTTP ${response.status()}`);

    const pathOf = (value) => new URL(value).pathname.replace(/\/+$/, '');
    if (pathOf(page.url()) !== pathOf(address)) {
      extra.push({ severity: 'warning', message: `Trang tự chuyển sang ${new URL(page.url()).pathname}, nên tool kiểm tra trang đó. Trang cần đăng nhập thì hãy dùng bước "${step}" trong test E2E.` });
    }
    return await check(page, { network, extra });
  } catch (error) {
    // Trang web chưa bật thì mọi trang đều lỗi như nhau, nên báo một lần cho cả công việc.
    if (isOffline(error)) throw new Error(shortMessage(error));
    return failed(`không mở được trang.\n${shortMessage(error)}`);
  } finally {
    await context.close().catch(() => {});
  }
}
