// Mở tool bằng cách bấm đúp: hỏi địa chỉ web hoặc thư mục, không bắt người dùng gõ đường dẫn trong lệnh.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { loadTest } from '../src/e2e/testfile.js';
import { chooseProject } from '../src/start.js';
import { tempProject } from './helpers.js';
import { setEnv } from './fake-ai.js';

async function setup(t) {
  const home = await tempProject(t, {});
  const old = process.env.KIEMTHU_HOME;
  setEnv({ KIEMTHU_HOME: path.join(home, 'cai-dat') });
  t.after(() => setEnv({ KIEMTHU_HOME: old }));
  const sites = path.join(home, 'KiemThu');
  // Trả lời lần lượt từng câu hỏi; hết câu trả lời thì coi như người dùng đóng cửa sổ.
  const choose = async (...answers) => {
    const output = [];
    const folder = await chooseProject({ ask: async () => answers.shift() ?? null, log: (line) => output.push(line), sites });
    return { folder, output: output.join('\n') };
  };
  return { home, sites, choose };
}

test('dán địa chỉ web thì có ngay thư mục để chạy, lần sau mở lại đúng thư mục đó', async (t) => {
  const { sites, choose } = await setup(t);
  const first = await choose('https://shop.example.com/gio-hang?ma=1#dau');
  assert.equal(first.folder, path.join(sites, 'shop.example.com'));
  assert.equal((await loadConfig(first.folder)).url, 'https://shop.example.com');
  assert.equal((await loadTest(path.join(first.folder, 'kiemthu/e2e/01-trang-chu.yaml'))).steps[0].arg, '/gio-hang?ma=1');
  assert.match((await choose('shop.example.com')).output, /Mở lại thư mục đã có/);

  assert.equal((await choose('localhost:3000')).folder, path.join(sites, 'localhost-3000'));
  assert.equal((await loadConfig(path.join(sites, 'localhost-3000'))).url, 'http://localhost:3000');
  const again = await choose('');
  assert.equal(again.folder, path.join(sites, 'localhost-3000'));
  assert.match(again.output, /Mở lại lần trước/);
});

test('kéo thả thư mục có dấu nháy, gõ sai thì hỏi lại, thoát thì không tạo gì', async (t) => {
  const { home, sites, choose } = await setup(t);
  const project = await tempProject(t, { 'du an (1)/package.json': '{}' });
  const folder = path.join(project, 'du an (1)');
  const { folder: chosen, output } = await choose('', 'D:\\khong co\\thu muc', 'chào bạn', `"${folder}"`);
  assert.equal(chosen, folder);
  assert.match(output, /Bạn chưa nhập gì/);
  assert.match(output, /Không thấy thư mục "D:\\khong co\\thu muc"/);
  assert.match(output, /Không thấy thư mục "chào bạn"/);
  await assert.rejects(access(path.join(folder, 'kiemthu'))); // chỉ mở, không ghi gì vào dự án
  await assert.rejects(access(sites));

  assert.equal((await choose('thoát')).folder, null);
  assert.equal((await choose()).folder, null);
  assert.equal(await readFile(path.join(home, 'cai-dat/du-an-gan-nhat.txt'), 'utf8'), folder);
});

test('mở từ chính thư mục của tool thì hỏi, không quét nhầm tool', async (t) => {
  const home = await tempProject(t, {});
  const root = fileURLToPath(new URL('..', import.meta.url));
  const child = spawn(process.execPath, ['kiemthu.js'], { cwd: root, env: { ...process.env, KIEMTHU_HOME: home, NO_COLOR: '1' } });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk));
  child.stdin.end('exit\n');
  assert.equal(await new Promise((resolve) => child.on('close', resolve)), 0);
  assert.match(output, /Bạn muốn kiểm tra gì\?/);
  assert.doesNotMatch(output, /Dự án: /);
});

test('start.cmd xuống dòng kiểu Windows, lệnh goto nào cũng có chỗ để nhảy tới', async () => {
  const text = await readFile(new URL('../start.cmd', import.meta.url), 'utf8');
  assert.equal(text.split('\n').length, text.split('\r\n').length);
  const labels = [...text.matchAll(/^:(\S+)/gm)].map((match) => match[1]);
  for (const [, target] of text.matchAll(/goto (\S+)/g)) assert.ok(labels.includes(target), target);
});
