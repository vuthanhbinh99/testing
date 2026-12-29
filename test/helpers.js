import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchBrowser } from '../src/browser.js';

// Tạo một dự án tạm từ danh sách { 'đường/dẫn': 'nội dung' }, tự xóa khi test xong.
export async function tempProject(t, files) {
  const root = await mkdtemp(path.join(tmpdir(), 'kiemthu-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

// Một trình duyệt dùng chung cho cả file test, vì mở và đóng trình duyệt mất vài giây.
export function sharedBrowser() {
  let browser;
  return {
    openBrowser: async () => {
      browser ??= launchBrowser(false);
      const real = await browser;
      return { newContext: (options) => real.newContext(options), close: async () => {} };
    },
    close: async () => (await browser)?.close(),
  };
}
