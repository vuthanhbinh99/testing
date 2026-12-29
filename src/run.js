// Chạy toàn bộ test của dự án và gộp kết quả.
//
// Nguyên tắc: công cụ test không cho ra kết quả rõ ràng thì phải tính là lỗi, không được im lặng coi là đạt.

import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchBrowser } from './browser.js';
import { reportsDir } from './config.js';
import { DESIGN_TOOL, runDesign } from './design/check.js';
import { E2E_TOOL, runE2e } from './e2e/runner.js';
import { runProcess, TIMEOUT_MS } from './process.js';
import { parseJUnit } from './results.js';
import { saveManifest } from './ui/baseline.js';
import { UI_TOOL } from './ui/check.js';
import { runUi } from './ui/runner.js';

const lastLines = (text, count) => text.split('\n').slice(-count).join('\n');

// Trả về danh sách công việc cần chạy, để terminal hiện tiến độ.
function planJobs(project, level) {
  const jobs = [];
  for (const target of project.targets) {
    // Chỉ bỏ qua khi biết chắc công cụ này có test nhưng không có test thuộc loại đang chọn.
    const total = Object.values(target.counts).reduce((sum, count) => sum + count, 0);
    if (level && total > 0 && !target.counts[level]) continue;
    jobs.push({ label: target.label, run: (context) => runTarget(target, context) });
  }
  for (const tool of project.config.tools) {
    if (level && tool.level && tool.level !== level) continue;
    jobs.push({ label: tool.name, run: (context) => runCustomTool(tool, context) });
  }
  // Kiểm tra giao diện và so với thiết kế chỉ cần các file E2E có bước tương ứng.
  const e2eFiles = { ui: project.ui.e2eFiles, design: project.design.e2eFiles }[level] ?? (!level || level === 'e2e' ? project.e2eFiles : []);
  if (e2eFiles.length) jobs.push({ label: E2E_TOOL, run: (context) => runBrowserTests(e2eFiles, context) });
  if (project.ui.pages.length && (!level || level === 'ui')) jobs.push({ label: UI_TOOL, run: runPageChecks });
  if (project.design.designs.length && (!level || level === 'design')) jobs.push({ label: DESIGN_TOOL, run: runDesignChecks });
  return jobs;
}

// Khi máy đang nặng, trình duyệt có lúc rất lâu mới đóng xong. Kết quả đã có thì không bắt người dùng đợi.
const CLOSE_WAIT_MS = 5000;

export async function runProject(project, { level = null, show = false, signal, onJobStart = () => {}, onJobEnd = () => {}, openBrowser = launchBrowser } = {}) {
  const startedAt = new Date();
  const jobs = planJobs(project, level);
  const run = { root: project.root, level, startedAt, results: [], problems: [], warnings: [], aborted: false, reportDir: null };
  if (!jobs.length) return run;

  run.reportDir = await createReportDir(project.root, startedAt);
  const tempDir = await mkdtemp(path.join(tmpdir(), 'kiemthu-'));
  // Test E2E, kiểm tra giao diện và so với thiết kế dùng chung một trình duyệt, chỉ mở khi cần vì mở và đóng mất vài giây.
  let browser = null;
  const getBrowser = async () => (browser ??= await openBrowser(show));
  const closeBrowser = () => browser && Promise.race([browser.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, CLOSE_WAIT_MS).unref())]);
  signal?.addEventListener('abort', closeBrowser, { once: true });
  try {
    for (const [index, job] of jobs.entries()) {
      onJobStart(job.label);
      const jobStart = Date.now();
      let outcome;
      try {
        outcome = await job.run({ project, level, getBrowser, signal, reportDir: run.reportDir, outFile: path.join(tempDir, `ket-qua-${index}`) });
      } catch (error) {
        outcome = { results: [], problem: error.message };
      }
      if (signal?.aborted) {
        run.aborted = true;
        break;
      }
      const results = outcome.results.filter((result) => !level || result.level === level);
      const problem = outcome.problem ? { tool: job.label, message: outcome.problem } : null;
      run.results.push(...results);
      if (problem) run.problems.push(problem);
      onJobEnd({ label: job.label, results, problem, ms: Date.now() - jobStart });
    }
  } finally {
    signal?.removeEventListener('abort', closeBrowser);
    await closeBrowser();
    await rm(tempDir, { recursive: true, force: true });
  }
  run.warnings = run.results.flatMap((result) => result.warnings.map((text) => ({ test: result.name, file: result.file, text })));
  run.ms = Date.now() - startedAt.getTime();
  if (!run.aborted) await saveManifest(run.reportDir, run.results);
  return run;
}

async function createReportDir(root, date) {
  const two = (n) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const time = `${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
  const parent = reportsDir(root);
  await mkdir(parent, { recursive: true });
  // Để git bỏ qua báo cáo mà không phải sửa .gitignore của dự án.
  await writeFile(path.join(parent, '.gitignore'), '*\n');
  for (let attempt = 1; ; attempt += 1) {
    const dir = path.join(parent, `${day}_${time}${attempt > 1 ? `_${attempt}` : ''}`);
    try {
      await mkdir(dir);
      return dir;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function runTarget({ runner, dir, bin, label }, { project, signal, outFile }) {
  if (!bin) return { results: [], problem: `Chưa được cài. Hãy chạy "${runner.install}" trong ${dir}` };
  const { command, args, env } = runner.command(dir, bin, outFile);
  const finished = await runProcess(command, args, { cwd: dir, env, signal });
  return judge(finished, async () => {
    const text = await readFile(outFile, 'utf8').catch(() => null);
    return text === null ? null : runner.parse(text, { tool: label, cwd: dir, root: project.root, level: runner.level });
  });
}

async function runCustomTool(tool, { project, signal }) {
  const startedAt = Date.now();
  const finished = await runProcess(tool.command, [], { cwd: tool.dir, shell: true, signal });
  return judge(finished, async () => {
    const files = await freshXmlFiles(tool.output, startedAt);
    if (!files.length) return null;
    const results = [];
    for (const file of files) {
      results.push(...parseJUnit(await readFile(file, 'utf8'), { tool: tool.name, cwd: tool.dir, root: project.root, level: tool.level }));
    }
    return results;
  }, `Không có kết quả mới ở ${tool.output}. Hãy kiểm tra lệnh "${tool.command}" có xuất file XML vào đó không.`);
}

// Chỉ lấy file được ghi trong lần chạy này, để không báo cáo nhầm kết quả cũ.
async function freshXmlFiles(output, startedAt) {
  const info = await stat(output).catch(() => null);
  if (!info) return [];
  const files = info.isDirectory() ? (await readdir(output)).filter((name) => /\.xml$/i.test(name)).map((name) => path.join(output, name)) : [output];
  const fresh = [];
  for (const file of files) {
    // Một số ổ đĩa chỉ lưu thời gian với độ chính xác 2 giây.
    if ((await stat(file)).mtimeMs >= startedAt - 2000) fresh.push(file);
  }
  return fresh.sort();
}

async function judge(finished, readResults, missingHint = 'Công cụ không xuất ra kết quả.') {
  const { code, startError, stoppedBy, output } = finished;
  const tail = output ? `\n${lastLines(output, 15)}` : '';
  if (stoppedBy === 'timeout') return { results: [], problem: `Chạy quá ${TIMEOUT_MS / 60_000} phút nên đã bị dừng.${tail}` };
  if (stoppedBy) return { results: [], problem: 'Đã dừng.' };
  if (startError) return { results: [], problem: `Không chạy được lệnh: ${startError.message}` };

  const results = await readResults();
  if (results === null) return { results: [], problem: `${missingHint} (mã thoát ${code})${tail}` };
  if (!results.length) return { results, problem: `Không có test nào được chạy. (mã thoát ${code})${tail}` };
  if (code !== 0 && !results.some((result) => result.status === 'fail')) {
    return { results, problem: `Các test đều đạt nhưng công cụ vẫn báo lỗi. (mã thoát ${code})${tail}` };
  }
  return { results, problem: null };
}

async function runBrowserTests(files, { project, level, getBrowser, signal, reportDir }) {
  const checks = { ui: !level || level === 'ui' ? project.ui : null, design: !level || level === 'design' ? project.design : null };
  const only = level === 'e2e' ? null : level;
  const results = await runE2e(files, { browser: await getBrowser(), root: project.root, url: project.config.url, reportDir, signal, ...checks, only });
  return { results, problem: null };
}

async function runPageChecks({ project, getBrowser, signal, reportDir }) {
  const results = await runUi(project.ui, { browser: await getBrowser(), root: project.root, url: project.config.url, reportDir, signal });
  return { results, problem: null };
}

async function runDesignChecks({ project, getBrowser, signal, reportDir }) {
  const results = await runDesign(project.design, { browser: await getBrowser(), root: project.root, url: project.config.url, reportDir, signal });
  return { results, problem: null };
}

export function summarize(run) {
  const count = (status, level) => run.results.filter((r) => r.status === status && (!level || r.level === level)).length;
  return {
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
    byLevel: (level) => ({ passed: count('pass', level), failed: count('fail', level), skipped: count('skip', level) }),
    ok: run.results.length > 0 && !count('fail') && !run.problems.length && !run.aborted,
  };
}
