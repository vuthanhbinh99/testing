// Các lệnh của tool và cách hiển thị trong terminal.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { styleText } from 'node:util';
import { assist, parseLocalCommand, startConversation } from './ai/assistant.js';
import { AiError, explainAiError, findProvider, PROVIDERS } from './ai/providers.js';
import { loadAiSettings, saveAiSettings } from './ai/settings.js';
import { initProject, reportsDir, UserError } from './config.js';
import { LEVEL_NAMES, LEVELS, normalizeWords, TEST_LEVELS } from './levels.js';
import { buildHtml } from './report/html.js';
import { writeExcel } from './report/excel.js';
import { runProject, summarize } from './run.js';
import { scanProject } from './scan.js';
import { formatMs, slug } from './text.js';
import { approveLatest } from './ui/baseline.js';

const MAX_FAILURES_SHOWN = 10;
const MAX_ERROR_LINES = 8;
const MAX_MODELS_SHOWN = 20;
const MAX_NOTES = 5;

export const HELP = `Gõ yêu cầu bằng tiếng Việt để nhờ AI, ví dụ: viết test cho chức năng đăng nhập

Các lệnh:
  /scan [thư mục]                     Quét dự án (bỏ trống: thư mục đang chọn)
  /run [loại] [show]                  Chạy test và xuất báo cáo. "show": hiện cửa sổ trình duyệt
                                      Loại: unit, integration, e2e, ui (giao diện), design (bản thiết kế)
                                      Bỏ trống loại: chạy hết
  /approve [trang]                    Duyệt ảnh giao diện của lần chạy gần nhất làm ảnh chuẩn
  /report                             Mở báo cáo gần nhất
  /init <địa chỉ web>                 Tạo file cấu hình và một test E2E mẫu cho dự án
  /ai [claude|chatgpt|gemini] [model] Xem hoặc chọn AI
  /help                               Hiện hướng dẫn này
  /exit                               Thoát (đang chạy test hoặc chờ AI thì nhấn Ctrl+C để dừng)`;

const indent = (text, spaces) => text.replace(/^(?=.)/gm, ' '.repeat(spaces));
const clip = (text, lines) => {
  const all = text.split('\n');
  return all.length > lines ? [...all.slice(0, lines), '...'].join('\n') : text;
};

// ask(câu hỏi) trả về câu người dùng gõ, hoặc null nếu họ đã thoát.
export function createSession({ folder, log = console.log, ask = null }) {
  const state = { folder, controller: null, lastRun: null, notes: [], usage: { calls: 0, input: 0, cached: 0, output: 0 } };
  const red = (text) => styleText('red', text);
  const green = (text) => styleText('green', text);
  const yellow = (text) => styleText('yellow', text);
  const gray = (text) => styleText('gray', text);

  async function scan([...words]) {
    const project = await scanProject(words.length ? path.resolve(state.folder, words.join(' ')) : state.folder);
    if (state.folder !== project.root) Object.assign(state, { folder: project.root, lastRun: null, notes: [] });
    log(`Dự án: ${project.root}`);
    for (const { label, counts } of project.targets) {
      const parts = TEST_LEVELS.filter((level) => counts[level]).map((level) => `${counts[level]} file ${LEVEL_NAMES[level]}`);
      log(`  ${label}: ${parts.join(', ') || 'chưa có file test'}`);
    }
    for (const tool of project.config.tools) log(`  ${tool.name}: chạy lệnh "${tool.command}"`);
    if (project.e2eFiles.length) log(`  Trình duyệt: ${project.e2eFiles.length} file E2E${project.config.url ? ` (${project.config.url})` : ''}`);
    else log(gray('  Chưa có test E2E dạng YAML. Gõ /init <địa chỉ web> để tạo mẫu.'));
    const { pages, screens, e2eFiles } = project.ui;
    if (pages.length || e2eFiles.length) log(`  Giao diện: ${[pages.length ? `${pages.length} trang` : '', e2eFiles.length ? `${e2eFiles.length} file E2E` : ''].filter(Boolean).join(' và ')}, ở ${screens.length} cỡ màn hình`);
    const { designs, e2eFiles: designFiles } = project.design;
    if (designs.length || designFiles.length) log(`  Bản thiết kế: ${[designs.length ? `${designs.length} ảnh` : '', designFiles.length ? `${designFiles.length} file E2E` : ''].filter(Boolean).join(' và ')}`);
    for (const warning of project.warnings) log(yellow(`  ! ${warning}`));
    return true;
  }

  async function run(words) {
    let level = null;
    let show = false;
    for (const word of normalizeWords(words)) {
      if (LEVELS.includes(word)) level = word;
      else if (word === 'show') show = true;
      else throw new UserError(`Không hiểu "${words.join(' ')}". Dùng: /run [unit|integration|e2e|ui|design] [show]`);
    }

    const project = await scanProject(state.folder);
    for (const warning of project.warnings) log(yellow(`! ${warning}`));
    state.controller = new AbortController();
    let result;
    try {
      result = await runProject(project, {
        level,
        show,
        signal: state.controller.signal,
        onJobStart: (label) => log(gray(`Đang chạy ${label}...`)),
        onJobEnd: printJob,
      });
    } finally {
      state.controller = null;
    }

    if (result.aborted) {
      log(yellow('Đã dừng, không xuất báo cáo.'));
      return false;
    }
    if (!result.reportDir) {
      log(yellow(`Không có test${level ? ` ${LEVEL_NAMES[level]}` : ''} nào để chạy trong ${project.root}`));
      return false;
    }
    state.lastRun = result;
    printDetails(result);
    return exportReports(result);
  }

  function printJob({ label, results, problem, ms }) {
    const count = (status) => results.filter((r) => r.status === status).length;
    const parts = [`${count('pass')} đạt`];
    if (count('fail')) parts.push(red(`${count('fail')} lỗi`));
    if (count('skip')) parts.push(`${count('skip')} bỏ qua`);
    if (problem) parts.push(red('công cụ gặp lỗi'));
    log(`${count('fail') || problem ? red('✗') : green('✓')} ${label}: ${parts.join(', ')} ${gray(`(${formatMs(ms)})`)}`);
  }

  function printDetails(result) {
    for (const { tool, message } of result.problems) {
      log(`\n${red(`✗ ${tool}`)}`);
      log(indent(message, 4));
    }
    const failures = result.results.filter((r) => r.status === 'fail');
    for (const failure of failures.slice(0, MAX_FAILURES_SHOWN)) {
      log(`\n${red('✗')} ${failure.name} ${gray(failure.file)}`);
      log(indent(clip(failure.error ?? '', MAX_ERROR_LINES), 4));
    }
    if (failures.length > MAX_FAILURES_SHOWN) log(`\nCòn ${failures.length - MAX_FAILURES_SHOWN} test lỗi nữa, xem trong báo cáo.`);
    if (result.warnings.length) log('');
    for (const { test, text } of result.warnings) log(yellow(`! ${test}: ${text}`));
  }

  async function exportReports(result) {
    const summary = summarize(result);
    const html = path.join(result.reportDir, 'bao-cao.html');
    const excel = path.join(result.reportDir, 'bao-cao.xlsx');
    await writeFile(html, buildHtml(result), 'utf8');
    await writeExcel(excel, result);
    const text = `${summary.passed} đạt, ${summary.failed} lỗi, ${summary.skipped} bỏ qua, ${result.warnings.length} cảnh báo`;
    log(`\n${summary.ok ? green(text) : red(text)}`);
    log(`Đã xuất báo cáo, gõ /report để mở:\n  ${html}\n  ${excel}`);
    const screens = result.results.filter((r) => r.screen);
    if (screens.length && !screens.some((r) => r.screen.compared)) log(gray('Nếu ảnh giao diện trong báo cáo đã đúng, gõ /approve để tool báo khi giao diện thay đổi.'));
    return summary.ok;
  }

  async function openReport() {
    // Tên thư mục báo cáo bắt đầu bằng ngày giờ, nên cái cuối cùng theo thứ tự chữ là mới nhất.
    const dir = reportsDir(state.folder);
    const names = await readdir(dir).catch(() => []);
    const latest = names.sort().map((name) => path.join(dir, name, 'bao-cao.html')).filter((file) => existsSync(file)).at(-1);
    if (!latest) throw new UserError('Dự án này chưa có báo cáo nào. Gõ /run trước.');
    const command = { win32: 'explorer.exe', darwin: 'open' }[process.platform] ?? 'xdg-open';
    spawn(command, [latest], { detached: true, stdio: 'ignore' })
      .on('error', () => log(`Không tự mở được. Hãy mở file: ${latest}`))
      .unref();
    log(`Đang mở ${latest}`);
    return true;
  }

  async function approve(words) {
    const { report, screens } = await approveLatest(state.folder, words.join(' '));
    log(green(`Đã duyệt ${screens.length} ảnh của lần chạy ${report}.`));
    log('Từ lần chạy sau, tool báo lỗi khi giao diện khác các ảnh này. Ảnh nằm trong kiemthu/anh-chuan.');
    const failed = screens.filter((screen) => screen.failed).length;
    if (failed) log(yellow(`! ${failed} ảnh đang có lỗi trong báo cáo. Duyệt ảnh chỉ nhận giao diện hiện tại làm chuẩn, không tắt các lỗi khác như chữ tràn hay ảnh hỏng.`));
    return true;
  }

  async function init([url, ...extra]) {
    if (!url || extra.length) throw new UserError('Dùng: /init <địa chỉ web>, ví dụ /init http://localhost:3000');
    const created = await initProject(state.folder, url);
    log(created.length ? `Đã tạo:\n${created.map((file) => `  ${file}`).join('\n')}` : 'Các file đã có sẵn, không thay đổi gì.');
    return true;
  }

  const formatUsage = ({ calls, input, cached, output }) => {
    const number = (value) => value.toLocaleString('vi-VN');
    return `${calls} lần gọi, ${number(input)} token vào${cached ? ` (${number(cached)} đọc lại từ bộ nhớ đệm)` : ''}, ${number(output)} token ra`;
  };

  // Hỏi một lần cho mỗi máy chủ. Nếu biến môi trường đổi sang máy chủ khác thì hỏi lại.
  async function approveHost(provider, host) {
    log(`Khi bạn nhờ AI, tool gửi tới ${host}: câu bạn gõ, danh sách file, lỗi của lần chạy test gần nhất và nội dung các file mã nguồn liên quan.`);
    if (host !== provider.officialHost) log(yellow(`! Đây không phải máy chủ của ${provider.company}. Địa chỉ này lấy từ biến môi trường ${provider.baseUrlEnv}.`));
    return ['c', 'co'].includes(slug((await ask('Đồng ý gửi tới máy chủ này? (c/k) ')) ?? ''));
  }

  async function connect(id) {
    try {
      return await PROVIDERS[id].connect();
    } catch (error) {
      throw new UserError(explainAiError(error, PROVIDERS[id]));
    }
  }

  async function chooseModel(id, client) {
    const provider = PROVIDERS[id];
    let models = [];
    try {
      models = (await client.listModels()).slice(0, MAX_MODELS_SHOWN);
    } catch (error) {
      log(yellow(`! Không lấy được danh sách model. ${explainAiError(error, provider)}`));
    }
    if (models.length) log(models.map((name, index) => `  ${index + 1}. ${name}`).join('\n'));
    const answer = (await ask(models.length ? 'Chọn số hoặc gõ tên model: ' : 'Gõ tên model: '))?.trim();
    return /^\d+$/.test(answer ?? '') ? models[Number(answer) - 1] : answer;
  }

  async function configureAi([name, model, ...extra]) {
    if (!name) {
      const settings = await loadAiSettings();
      log(settings ? `Đang dùng ${PROVIDERS[settings.provider].name}, model ${settings.model}, máy chủ ${settings.approvedHost}` : 'Chưa chọn AI.');
      log('Đổi bằng lệnh: /ai claude, /ai chatgpt hoặc /ai gemini');
      if (state.usage.calls) log(`Phiên này: ${formatUsage(state.usage)}`);
      return true;
    }
    const id = findProvider(name);
    if (!id || extra.length) throw new UserError('Dùng: /ai [claude|chatgpt|gemini] [model]');
    const client = await connect(id);
    const chosen = model || (await chooseModel(id, client));
    if (!chosen) throw new UserError('Chưa chọn model nên chưa thay đổi gì.');
    if (!(await approveHost(PROVIDERS[id], client.host))) {
      log('Chưa thay đổi gì.');
      return false;
    }
    await saveAiSettings({ provider: id, model: chosen, approvedHost: client.host });
    log(green(`Đã chọn ${PROVIDERS[id].name}, model ${chosen}.`));
    return true;
  }

  async function chat(text) {
    const local = parseLocalCommand(text);
    if (local) return commands[local.name](local.words);

    const settings = await loadAiSettings();
    if (!settings) throw new UserError('Chưa chọn AI. Gõ /ai claude, /ai chatgpt hoặc /ai gemini.');
    const provider = PROVIDERS[settings.provider];
    const client = await connect(settings.provider);
    if (client.host !== settings.approvedHost) {
      if (!(await approveHost(provider, client.host))) return false;
      await saveAiSettings({ ...settings, approvedHost: client.host });
    }

    const project = await scanProject(state.folder);
    const controller = new AbortController();
    state.controller = controller;
    const used = { calls: 0, input: 0, cached: 0, output: 0 };
    let outcome;
    try {
      outcome = await assist(text, {
        project,
        provider,
        conversation: startConversation(client, settings.model),
        ui: { log, ask, note: (line) => log(gray(line)), warn: (line) => log(yellow(`! ${line}`)) },
        lastRun: state.lastRun,
        notes: state.notes,
        signal: controller.signal,
        onUsage: (usage) => {
          for (const total of [used, state.usage]) {
            total.calls += 1;
            for (const key of ['input', 'cached', 'output']) total[key] += usage[key];
          }
        },
      });
    } catch (error) {
      if (controller.signal.aborted) {
        log(yellow('Đã dừng.'));
        return false;
      }
      throw error instanceof AiError ? new UserError(error.message) : error;
    } finally {
      state.controller = null;
      if (used.calls) log(gray(`AI: ${formatUsage(used)}`));
    }
    state.notes = [...state.notes, outcome.summary].slice(-MAX_NOTES);
    return outcome.run ? run(outcome.run === 'all' ? [] : [outcome.run]) : true;
  }

  const commands = {
    ai: configureAi,
    scan,
    run,
    approve,
    report: openReport,
    init,
    help: async () => (log(HELP), true),
  };

  return {
    // Trả về true nếu lệnh thành công. Với /run: chỉ true khi mọi test đều đạt.
    async execute(name, words) {
      const command = Object.hasOwn(commands, slug(name)) ? commands[slug(name)] : null;
      if (!command) throw new UserError(`Không có lệnh "${name}". Gõ /help để xem các lệnh.`);
      return command(words);
    },
    chat,
    // Trả về true nếu có việc đang chạy để dừng.
    stop() {
      if (!state.controller || state.controller.signal.aborted) return false;
      state.controller.abort();
      return true;
    },
  };
}
