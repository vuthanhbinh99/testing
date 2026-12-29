import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const PAGES = { '/': 'login.html', '/home': 'home.html' };
const USER = { email: 'an@example.com', password: 'demo123' }; // Tài khoản giả, chỉ dùng cho dự án mẫu.

export const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/login') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { email, password } = JSON.parse(body);
    const ok = email === USER.email && password === USER.password;
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok }));
  }
  const page = PAGES[req.url];
  if (!page) return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(await readFile(new URL(`../public/${page}`, import.meta.url)));
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  server.listen(4173, () => console.log('Trang mẫu: http://localhost:4173'));
}
