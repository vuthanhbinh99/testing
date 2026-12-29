// Mở trình duyệt có sẵn trên máy (Edge hoặc Chrome), dùng chung cho test E2E và kiểm tra giao diện.

import { stripAnsi } from './text.js';

export const PAGE_LOAD_TIMEOUT_MS = 30_000;
const SLOW_MO_MS = 400; // Khi hiện cửa sổ, chạy chậm lại để người xem theo kịp.

export async function launchBrowser(show) {
  const { chromium } = await import('playwright-core'); // Nạp mất gần một giây, nên chỉ nạp khi cần.
  const errors = [];
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: !show, slowMo: show ? SLOW_MO_MS : 0 });
    } catch (error) {
      errors.push(`${channel}: ${shortMessage(error)}`);
    }
  }
  throw new Error(`Không mở được trình duyệt. Hãy kiểm tra máy đã cài Microsoft Edge hoặc Google Chrome chưa.\n${errors.join('\n')}`);
}

export function resolveUrl(target, base) {
  if (/^https?:\/\//i.test(target)) return target;
  if (!base) throw new Error(`Chưa biết địa chỉ trang web cho "${target}". Hãy ghi "url" trong kiemthu/cau-hinh.yaml.`);
  return `${base.replace(/\/+$/, '')}/${target.replace(/^\/+/, '')}`;
}

const NO_CONNECTION = /ERR_CONNECTION_REFUSED|ERR_CONNECTION_TIMED_OUT|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_UNREACHABLE/;
export const isOffline = (error) => NO_CONNECTION.test(error?.message ?? '');

export function shortMessage(error) {
  const text = stripAnsi(error?.message ?? error).split(/\n\s*(?:Call log:|Browser logs:|=+ logs =+)/)[0].trim();
  if (NO_CONNECTION.test(text)) {
    return `Không kết nối được trang web. Hãy khởi động trang web trước rồi chạy lại.\n${text}`;
  }
  return text;
}
