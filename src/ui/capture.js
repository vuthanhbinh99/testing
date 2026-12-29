// Chụp trang và trình bày lỗi, dùng chung cho kiểm tra giao diện và so với bản thiết kế.

import { PNG } from 'pngjs';

const MAX_ISSUES = 15;
export const MAX_HEIGHT = 12_000; // Trang dài hơn thì chỉ chụp phần đầu.
export const PHONE_MAX = 600;

export const deviceOf = (width) => (width < PHONE_MAX ? 'điện thoại' : width < 1024 ? 'máy tính bảng' : 'máy tính');
export const viewportOf = (width) => ({ width, height: width < PHONE_MAX ? 812 : width < 1024 ? 1024 : 800 });

// Đợi trang tải xong và đứng yên. Cuộn hết trang một lượt để ảnh tải chậm và hiệu ứng khi cuộn hiện ra.
export async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  await page.evaluate(async (maxHeight) => {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const start = scrollY;
    const height = Math.min(document.documentElement.scrollHeight, maxHeight);
    for (let y = 0; y < height; y += innerHeight) {
      scrollTo({ top: y, behavior: 'instant' });
      await pause(50);
    }
    scrollTo({ top: start, behavior: 'instant' });
    const images = [...document.images].filter((image) => !image.complete);
    const loaded = images.map((image) => new Promise((resolve) => ['load', 'error'].forEach((name) => image.addEventListener(name, resolve, { once: true }))));
    await Promise.race([Promise.all([document.fonts.ready, ...loaded]), pause(3000)]);

    const root = document.documentElement;
    let before = '';
    for (let round = 0; round < 15; round += 1) {
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
      }
      await pause(100);
      const now = `${root.scrollWidth}x${root.scrollHeight}x${document.querySelectorAll('*').length}`;
      if (now === before) break;
      before = now;
    }
  }, MAX_HEIGHT);
}

export async function takeScreenshot(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  if (height <= MAX_HEIGHT) return page.screenshot({ fullPage: true, animations: 'disabled' });

  // Trình duyệt bị treo khi chụp cả trang quá dài, nên chụp từng màn hình rồi ghép lại.
  const view = page.viewportSize();
  const whole = new PNG({ width: view.width, height: MAX_HEIGHT });
  for (let top = 0; top < MAX_HEIGHT; top += view.height) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), top);
    const part = PNG.sync.read(await page.screenshot({ animations: 'disabled' }));
    PNG.bitblt(part, whole, 0, 0, view.width, Math.min(view.height, MAX_HEIGHT - top), 0, top);
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  return PNG.sync.write(whole);
}

// Vị trí lỗi tính theo phần trăm của ảnh, để báo cáo vẽ khung lên ảnh ở mọi kích thước.
export function markOf({ rect, severity }, number, image) {
  const size = { width: image.readUInt32BE(16), height: image.readUInt32BE(20) }; // phần đầu của file PNG
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(size.width, rect.x + rect.width);
  const bottom = Math.min(size.height, rect.y + rect.height);
  if (right <= left || bottom <= top) return null;
  const percent = (value, total) => Number(((value / total) * 100).toFixed(3));
  return { number, severity, x: percent(left, size.width), y: percent(top, size.height), width: percent(right - left, size.width), height: percent(bottom - top, size.height) };
}

// Ghi các lỗi vào kết quả, đánh số để đối chiếu với khung trên ảnh. Trả về các lỗi được liệt kê, theo đúng thứ tự số.
export function describeIssues(result, issues) {
  const sorted = [...issues].sort((a, b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1));
  const listed = sorted.slice(0, MAX_ISSUES);
  const lines = (severity) => listed.flatMap((issue, index) => (issue.severity === severity ? [`${index + 1}. ${issue.message}`] : []));
  const errors = lines('error');
  if (sorted.length > listed.length) (errors.length ? errors : result.warnings).push(`Còn ${sorted.length - listed.length} chỗ khác không liệt kê.`);
  if (errors.length) Object.assign(result, { status: 'fail', error: errors.join('\n') });
  result.warnings.unshift(...lines('warning'));
  return listed;
}
