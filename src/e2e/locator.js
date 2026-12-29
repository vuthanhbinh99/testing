// Tìm một phần tử trên trang bằng nhiều cách, không dùng AI.
//
// Nguyên tắc: chỉ nhận kết quả khi một cách tìm ra ĐÚNG MỘT phần tử đang hiển thị.
// Tìm ra nhiều hơn một thì bỏ qua cách đó, không đoán.

const POLL_MS = 100;
const FALLBACK_DELAY_MS = 1000;

const BY_KEY = {
  testId: (page, t) => page.getByTestId(t.testId),
  role: (page, t) => page.getByRole(t.role, t.name === undefined ? {} : { name: t.name, exact: true }),
  label: (page, t) => page.getByLabel(t.label, { exact: true }),
  placeholder: (page, t) => page.getByPlaceholder(t.placeholder, { exact: true }),
  text: (page, t) => page.getByText(t.text, { exact: true }),
  css: (page, t) => page.locator(t.css),
};

export const TARGET_KEYS = [...Object.keys(BY_KEY), 'name'];

// Khi người dùng chỉ viết một chuỗi (click: Đăng nhập), thử các cách hợp lý với thao tác đó.
const GUESSES = {
  field: (s) => [{ label: s }, { placeholder: s }, { role: 'textbox', name: s }, { testId: s }],
  checkbox: (s) => [{ label: s }, { role: 'checkbox', name: s }, { testId: s }],
  any: (s) => [{ role: 'button', name: s }, { role: 'link', name: s }, { label: s }, { text: s }, { testId: s }],
};

export function describe(target) {
  if (typeof target === 'string') return `"${target}"`;
  return Object.entries(target)
    .filter(([key]) => key !== 'name')
    .map(([key, value]) => (key === 'role' && target.name ? `role=${value} "${target.name}"` : `${key}="${value}"`))
    .join(' | ');
}

function toStrategies(target, kind) {
  if (typeof target === 'string') return GUESSES[kind](target);
  // Thử theo đúng thứ tự viết trong file test.
  return Object.keys(target)
    .filter((key) => key !== 'name')
    .map((key) => (key === 'role' ? { role: target.role, name: target.name } : { [key]: target[key] }));
}

const build = (page, strategy) => BY_KEY[Object.keys(strategy)[0]](page, strategy).filter({ visible: true });

export async function findElement(page, target, { kind, timeout }) {
  const strategies = toStrategies(target, kind);
  const explicit = typeof target !== 'string';
  const start = Date.now();
  const fallbackDelay = Math.min(FALLBACK_DELAY_MS, timeout / 2);
  let counts;

  while (true) {
    const elapsed = Date.now() - start;
    counts = [];
    for (const [index, strategy] of strategies.entries()) {
      // Trang có thể đang tải: chờ cách ưu tiên một lúc rồi mới dùng cách dự phòng.
      if (explicit && index > 0 && elapsed < fallbackDelay) break;
      const locator = build(page, strategy);
      const count = await locator.count();
      counts.push(count);
      if (count === 1) return { locator, warning: explicit && index > 0 ? fallbackWarning(strategies[0], counts[0], strategy) : null };
    }
    if (elapsed >= timeout) break;
    await page.waitForTimeout(POLL_MS);
  }

  const available = await listInteractive(page);
  throw new Error(
    [
      `Không xác định được phần tử ${describe(target)}. Đã thử:`,
      ...strategies.map((s, i) => `  - ${describe(s)}: ${counts[i] ? `${counts[i]} phần tử, không rõ chọn cái nào` : 'không thấy'}`),
      available.length ? `Đang có trên trang: ${available.join(', ')}` : 'Trang không có nút, link hay ô nhập nào đang hiển thị.',
    ].join('\n'),
  );
}

function fallbackWarning(first, firstCount, used) {
  const reason = firstCount === 0 ? 'không còn trên trang' : `khớp ${firstCount} phần tử`;
  return `${describe(first)} ${reason}, đã dùng ${describe(used)}. Nên cập nhật file test.`;
}

// Liệt kê những gì bấm hoặc nhập được, để người viết test tự sửa mà không cần mở DevTools.
async function listInteractive(page) {
  return page
    .evaluate(() => {
      const names = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')]
        .filter((el) => el.checkVisibility())
        .map((el) => {
          const isButton = el.matches('input[type=submit], input[type=button]');
          const name = el.getAttribute('aria-label') || el.labels?.[0]?.innerText || (isButton ? el.value : '') || el.innerText || el.placeholder;
          return (name ?? '').replace(/\s+/g, ' ').trim();
        })
        .filter(Boolean)
        .map((name) => `"${name.slice(0, 40)}"`);
      return [...new Set(names)].slice(0, 12);
    })
    .catch(() => []);
}
