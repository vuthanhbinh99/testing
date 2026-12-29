// Chạy chương trình ngoài, giữ lại phần cuối của output để báo lỗi.

import { spawn, spawnSync } from 'node:child_process';
import { stripAnsi } from './text.js';

const KEEP_CHARS = 20_000;
export const TIMEOUT_MS = 10 * 60 * 1000;

// Trên Windows, tắt tiến trình cha không tắt tiến trình con, nên phải tắt cả cây.
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

export function runProcess(command, args, { cwd, env = {}, shell = false, signal, timeout = TIMEOUT_MS }) {
  return new Promise((resolve) => {
    let output = '';
    let stoppedBy = null;
    const child = spawn(command, args, {
      cwd,
      shell,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined, ...env },
    });
    const collect = (chunk) => (output = (output + chunk).slice(-KEEP_CHARS));
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);

    const stop = (reason) => {
      if (stoppedBy) return;
      stoppedBy = reason;
      killTree(child);
    };
    const onAbort = () => stop('abort');
    const timer = setTimeout(() => stop('timeout'), timeout);
    if (signal?.aborted) onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (code, startError) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, startError, stoppedBy, output: stripAnsi(output).trim() });
    };
    child.on('error', (error) => finish(null, error));
    child.on('close', (code) => finish(code, null));
  });
}
