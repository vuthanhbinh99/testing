// Dựng trang web tạm và chạy kiểm tra giao diện trên đó.

import { createServer } from 'node:http';
import { runProject } from '../src/run.js';
import { scanProject } from '../src/scan.js';
import { sharedBrowser, tempProject } from './helpers.js';

export const shared = sharedBrowser();
export const runShared = (project, options) => runProject(project, { ...options, openBrowser: shared.openBrowser });

export const html = (body, css = '', head = '<meta name="viewport" content="width=device-width">') =>
  `<!DOCTYPE html><html lang="vi"><meta charset="utf-8">${head}<link rel="icon" href="data:,"><title>x</title><style>body{margin:0;font:16px/1.5 Arial;padding:16px}${css}</style>${body}`;

// pages: { '/đường-dẫn': nội dung hoặc hàm trả về nội dung }. Giá trị dạng { redirect } sẽ chuyển hướng.
export async function startSite(pages) {
  const server = createServer((req, res) => {
    const page = pages[req.url];
    if (page?.redirect) return res.writeHead(302, { location: page.redirect }).end();
    return res.writeHead(page ? 200 : 404, { 'content-type': 'text/html' }).end(typeof page === 'function' ? page() : page ?? 'không có');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    await shared.close();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  return { url, close };
}

export const configOf = (url, pages, more = '') => `url: ${url}\ngiao diện:\n  trang: [${pages.join(', ')}]\n${more}`;

export const check = async (root) => runShared(await scanProject(root), { level: 'ui' });

export async function checkPages(t, url, pages, more) {
  const root = await tempProject(t, { 'kiemthu/cau-hinh.yaml': configOf(url, pages, more) });
  return { root, run: await check(root) };
}
