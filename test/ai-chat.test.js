// Mở terminal thật của tool bằng một tiến trình riêng, trò chuyện với máy chủ AI giả lập.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakeEnv, reply, startFakeAi } from './fake-ai.js';
import { tempProject } from './helpers.js';

const TOOL = fileURLToPath(new URL('../kiemthu.js', import.meta.url));

// Công cụ test giả: báo đạt nếu file test mới đã được tạo.
const PROJECT = {
  'src/tong.js': 'export const tong = (a, b) => a + b;',
  'kiemthu/cau-hinh.yaml': 'công cụ khác:\n  - tên: Giả\n    lệnh: node tool.cjs\n    kết quả: kq.xml\n    loại: unit\n',
  'tool.cjs': "require('fs').writeFileSync('kq.xml', '<testsuite><testcase name=\"a\"/></testsuite>')",
};
const PROPOSE = reply({ action: 'propose', message: 'Có 2 test nên viết.', proposals: [{ title: 'Cộng hai số', level: 'unit', covers: 'src/tong.js' }, { title: 'Cộng số âm', level: 'unit', covers: 'src/tong.js' }] });
const write = (...files) => reply({ action: 'write', files });
const READ = reply({ action: 'read', read_files: ['src/tong.js', '.env'] });

// Giả làm terminal thật để phím Ctrl+C và chế độ gõ từng phím hoạt động.
const AS_TERMINAL = `data:text/javascript,${encodeURIComponent('process.stdin.isTTY = process.stdout.isTTY = true; process.stdin.setRawMode = () => process.stdin;')}`;

async function open(t, replies, { approved = true, files = {}, flags = [] } = {}) {
  const ai = await startFakeAi(t, replies);
  const root = await tempProject(t, { ...PROJECT, ...files });
  const home = await tempProject(t, { 'ai.json': { provider: 'claude', model: 'model-x', approvedHost: approved ? ai.host : 'api.anthropic.com' } });
  const child = spawn(process.execPath, [...flags, TOOL, root], { env: { ...process.env, ...fakeEnv(ai.url), KIEMTHU_HOME: home, NO_COLOR: '1', FORCE_COLOR: undefined } });
  t.after(() => child.kill());
  const opened = { ai, root, home, child, output: '', closed: new Promise((resolve) => child.on('close', resolve)) };
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk) => (opened.output += chunk));
  return opened;
}

async function chat(t, replies, input, options) {
  const opened = await open(t, replies, options);
  opened.child.stdin.end(`${input.join('\n')}\n`);
  await opened.closed;
  return opened;
}

async function until(condition, describe) {
  const deadline = Date.now() + 15_000;
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(describe());
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// Gõ từng bước: đợi màn hình hiện chữ cần thấy (tính từ lần trước) rồi mới gõ tiếp.
async function type(opened, steps) {
  opened.seen ??= 0;
  for (const [expected, keys] of steps) {
    const find = () => opened.output.indexOf(expected, opened.seen);
    await until(() => find() >= 0, () => `Không thấy "${expected}" trong:\n${opened.output.slice(opened.seen)}`);
    opened.seen = find() + expected.length;
    opened.child.stdin.write(keys);
  }
}

describe('trò chuyện', { concurrency: 3, timeout: 120_000 }, () => {
  test('đề xuất, duyệt, viết, lưu rồi chạy thử', async (t) => {
    const file = { path: 'test/tong.test.js', content: '// test do AI viết' };
    const { ai, root, output } = await chat(t, [READ, PROPOSE, write(file)], ['viết test cho hàm cộng', '1', 'x', 'c', 'c', '/ai']);
    assert.equal(await readFile(path.join(root, file.path), 'utf8'), '// test do AI viết\n');
    assert.match(output, /Gửi 1 file \(1 KB\): src\/tong\.js/);
    assert.match(output, /Không gửi \.env/);
    assert.match(output, /2\. \[Unit\] Cộng số âm/);
    assert.match(output, /----- test\/tong\.test\.js/);
    assert.match(output, /✓ Giả: 1 đạt/);
    assert.match(output, /Phiên này: 3 lần gọi, 420 token vào \(120 đọc lại từ bộ nhớ đệm\), 60 token ra/);
    const last = JSON.stringify(ai.requests[2].body.messages.at(-1));
    assert.match(last, /Cộng hai số/);
    assert.doesNotMatch(last, /Cộng số âm/);
  });

  test('góp ý thì AI đề xuất lại, bỏ thì không viết gì', async (t) => {
    const { ai, root, output } = await chat(t, [PROPOSE, PROPOSE], ['viết test', 'thêm số 0', 'k']);
    assert.match(JSON.stringify(ai.requests[1].body.messages.at(-1)), /thêm số 0/);
    assert.match(output, /Đã bỏ qua, chưa viết gì/);
    assert.ok(!existsSync(path.join(root, 'test')));
  });

  test('AI ghi ra ngoài dự án hoặc sửa mã nguồn thì bị chặn', async (t) => {
    const evil = write({ path: '../thoat.test.js', content: 'x' }, { path: 'src/tong.js', content: 'x' });
    const { ai, root, output } = await chat(t, [PROPOSE, evil, evil], ['viết test', 'c', 'c']);
    assert.match(JSON.stringify(ai.requests[2].body.messages.at(-1)), /đường dẫn không hợp lệ/);
    assert.match(output, /AI không viết được file test hợp lệ/);
    assert.ok(!existsSync(path.join(root, '..', 'thoat.test.js')));
    assert.equal(await readFile(path.join(root, 'src/tong.js'), 'utf8'), PROJECT['src/tong.js']);
  });

  test('AI viết khi chưa được duyệt thì không lưu', async (t) => {
    const file = { path: 'test/a.test.js', content: 'x' };
    const { root, output } = await chat(t, [write(file), write(file)], ['viết test', 'c', 'c']);
    assert.match(output, /chưa được duyệt/);
    assert.ok(!existsSync(path.join(root, file.path)));
  });

  test('trả lời sai định dạng thì hỏi lại một lần', async (t) => {
    const { output } = await chat(t, ['xin chào', `\`\`\`json\n${JSON.stringify(reply({ message: 'Đây là câu trả lời' }))}\n\`\`\``], ['test là gì']);
    assert.match(output, /Đây là câu trả lời/);
    const failed = await chat(t, ['a', 'b'], ['test là gì', '/help']);
    assert.match(failed.output, /AI không trả lời đúng định dạng/);
    assert.match(failed.output, /Các lệnh:/);
  });

  test('máy chủ chưa được đồng ý thì hỏi trước, không đồng ý thì không gửi gì', async (t) => {
    const no = await chat(t, [reply({ message: 'x' })], ['test là gì', 'k'], { approved: false });
    assert.match(no.output, /không phải máy chủ của Anthropic/);
    assert.equal(no.ai.requests.length, 0);
    const yes = await chat(t, [reply({ message: 'câu trả lời' })], ['test là gì', 'c'], { approved: false });
    assert.match(yes.output, /câu trả lời/);
    assert.equal(JSON.parse(await readFile(path.join(yes.home, 'ai.json'), 'utf8')).approvedHost, yes.ai.host);
  });

  test('lỗi của lần chạy trước được gửi kèm để AI giải thích', async (t) => {
    const files = { 'tool.cjs': "require('fs').writeFileSync('kq.xml', '<testsuite><testcase name=\"cong\"><failure>mong 3 nhan 4</failure></testcase></testsuite>'); process.exitCode = 1" };
    const { ai, output } = await chat(t, [reply({ message: 'Hàm cộng bị sai' })], ['chạy test', 'vì sao lỗi'], { files });
    assert.equal(ai.requests.length, 1);
    assert.match(JSON.stringify(ai.requests[0].body.messages), /mong 3 nhan 4/);
    assert.match(output, /Hàm cộng bị sai/);
  });

  test('Ctrl+C: dừng khi chờ AI, bỏ câu hỏi, rồi thoát ở dòng lệnh', async (t) => {
    const opened = await open(t, [{ hang: true }, PROPOSE], { flags: ['--import', AS_TERMINAL] });
    await type(opened, [['kiemthu> ', 'viết test\r']]);
    await until(() => opened.ai.requests.length === 1, () => 'AI không nhận được yêu cầu');
    await type(opened, [
      ['AI đang xử lý', '\x03'],
      ['Đã dừng.', ''],
      ['kiemthu> ', 'viết test\r'],
      ['Viết test nào?', '1\x03'],
      ['Đã bỏ qua', ''],
      ['kiemthu> ', '\x03'],
    ]);
    await opened.closed;
    assert.equal(opened.ai.requests.length, 2);
    assert.equal(opened.child.exitCode, 0);
  });

  test('phím gõ sớm khi AI đang xử lý không được tính là đồng ý', async (t) => {
    const file = { path: 'test/a.test.js', content: '// x' };
    const opened = await open(t, [{ ...PROPOSE, delay: 600 }, { ...write(file), delay: 600 }], { flags: ['--import', AS_TERMINAL] });
    await type(opened, [
      ['kiemthu> ', 'viết test\r'],
      ['AI đang xử lý', 'c\r'],
      ['Viết test nào?', '1\r'],
      ['AI đang xử lý', 'c\r'],
      ['Lưu các file này?', 'k\r'],
      ['Đã bỏ, không lưu file nào', ''],
      ['kiemthu> ', '\x03'],
    ]);
    await opened.closed;
    assert.ok(!existsSync(path.join(opened.root, file.path)));
  });

  test('chọn AI: liệt kê model, lưu lựa chọn, không lưu key', async (t) => {
    const { home, output } = await chat(t, [], ['/ai chatgpt', '1', 'c', '/ai', '/ai abc']);
    assert.match(output, /1\. gpt-moi/);
    const saved = await readFile(path.join(home, 'ai.json'), 'utf8');
    assert.match(saved, /"model": "gpt-moi"/);
    assert.doesNotMatch(saved, /key-gia/);
    assert.match(output, /Đang dùng ChatGPT, model gpt-moi/);
    assert.match(output, /Dùng: \/ai \[claude\|chatgpt\|gemini\]/);
  });
});
