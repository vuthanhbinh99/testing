#!/usr/bin/env node
// Mở terminal:  node kiemthu.js [thư mục dự án], hoặc bấm đúp vào start.cmd
// Chạy trong CI: node kiemthu.js run [unit|integration|e2e|ui|design] --project <thư mục>
// Mã thoát khi chạy một lệnh: 0 = đạt, 1 = có lỗi, 2 = gọi sai lệnh hoặc cấu hình sai.

import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { styleText } from 'node:util';
import { UserError } from './src/config.js';
import { chooseProject } from './src/start.js';
import { createSession, HELP } from './src/terminal.js';
import { slug } from './src/text.js';

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const COMMANDS = ['scan', 'run', 'approve', 'report', 'init', 'help'];

function printError(error) {
  console.error(styleText('red', error instanceof UserError ? error.message : `Tool gặp lỗi: ${error.stack}`));
}

async function runOnce(words) {
  const at = words.indexOf('--project');
  let folder = process.cwd();
  if (at !== -1) {
    folder = words[at + 1];
    if (!folder) throw new UserError('Sau --project cần có đường dẫn thư mục.');
    words.splice(at, 2);
  }
  const session = createSession({ folder });
  process.on('SIGINT', () => session.stop() || process.exit(130));
  return (await session.execute(words[0], words.slice(1))) ? 0 : 1;
}

// folder null: hỏi người dùng muốn kiểm tra dự án nào.
async function interactive(folder) {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const queue = [];
  let closed = false;
  let waiting = null;
  let session = null;

  const answer = (line) => {
    const { resolve } = waiting;
    waiting = null;
    resolve(line);
  };
  input.on('line', (line) => (waiting ? answer(line) : queue.push(line)));
  input.on('close', () => {
    closed = true;
    if (waiting) answer(null);
  });
  input.on('SIGINT', () => {
    if (!waiting?.isReply) return session?.stop() || input.close();
    input.write(null, { ctrl: true, name: 'u' }); // xóa phần đang gõ dở
    console.log();
    return answer(null);
  });

  // Trả về null nếu người dùng thoát, hoặc nhấn Ctrl+C ở một câu hỏi của tool (isReply).
  function ask(question, isReply = false) {
    // Dòng gõ trước khi câu hỏi hiện ra không phải là câu trả lời cho nó, nhất là khi hỏi có lưu file không.
    if (isReply && input.terminal) queue.length = 0;
    if (!closed) {
      input.setPrompt(question);
      input.prompt();
    }
    if (queue.length) return Promise.resolve(queue.shift());
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => (waiting = { resolve, isReply }));
  }

  console.log('Trợ lý kiểm thử\n');
  const askReply = (question) => ask(question, true);
  folder ??= await chooseProject({ ask: askReply, log: console.log });
  if (folder) {
    session = createSession({ folder, ask: askReply });
    console.log();
    await session.execute('scan', []).catch(printError);
    console.log('\nGõ /run để kiểm tra, /help để xem các lệnh, hoặc gõ yêu cầu bằng tiếng Việt để nhờ AI.\n');
  }

  while (folder) {
    const line = (await ask(styleText('cyan', 'kiemthu> ')))?.trim();
    if (line === undefined || ['exit', 'thoat'].includes(slug(line))) break;
    const [name, ...words] = line.split(/\s+/);
    if (name.startsWith('/')) await session.execute(name, words).catch(printError);
    else if (line) await session.chat(line).catch(printError);
  }
  input.close();
  process.stdin.destroy(); // nếu không, chương trình không thoát được trong Git Bash
}

const words = process.argv.slice(2);
try {
  if (words.includes('--help')) console.log(HELP);
  else if (words.length && COMMANDS.includes(words[0].toLowerCase())) process.exitCode = await runOnce(words);
  else await interactive(words.join(' ') || (path.relative(TOOL_DIR, process.cwd()) ? process.cwd() : null));
} catch (error) {
  printError(error);
  process.exitCode = 2;
}

// Còn sót việc gì, ví dụ trình duyệt chưa đóng xong, thì cũng thoát sau vài giây.
setTimeout(() => process.exit(), 3000).unref();
