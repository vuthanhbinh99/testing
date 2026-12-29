// Báo cáo HTML, mở bằng trình duyệt, không cần máy chủ.

import { LEVEL_NAMES, LEVELS } from '../levels.js';
import { summarize } from '../run.js';
import { formatMs } from '../text.js';

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICON = { pass: '✓', fail: '✗', skip: '–' };
const STATUS_TEXT = { pass: 'Đạt', fail: 'Lỗi', skip: 'Bỏ qua' };
const icon = (status) => `<span class="icon ${status}" role="img" aria-label="${STATUS_TEXT[status]}">${ICON[status]}</span>`;

const imageHtml = ({ file, caption, marks = [] }) => `<figure><figcaption>${escapeHtml(caption)}</figcaption>
<a class="shot" href="${escapeHtml(file)}"><img src="${escapeHtml(file)}" alt="${escapeHtml(caption)}" loading="lazy">${marks
  .map((m) => `<span class="mark ${m.severity}" style="left:${m.x}%;top:${m.y}%;width:${m.width}%;height:${m.height}%"><b>${m.number}</b></span>`)
  .join('')}</a></figure>`;

function testHtml(test) {
  const steps = test.steps?.length
    ? `<ol>${test.steps.map((step) => `<li>${icon(step.status)} ${escapeHtml(step.label)}</li>`).join('')}</ol>`
    : '';
  const details = [
    test.error ? `<pre>${escapeHtml(test.error)}</pre>` : '',
    ...test.warnings.map((text) => `<p class="warning">${escapeHtml(text)}</p>`),
    steps,
    test.images?.length ? `<div class="shots${test.level === 'design' ? ' pair' : ''}">${test.images.map(imageHtml).join('')}</div>` : '',
  ].join('');
  const more = details ? `<span class="more">${test.images?.length ? 'Xem ảnh' : 'Chi tiết'}</span>` : '';
  const heading = `${icon(test.status)}<span class="name">${escapeHtml(test.name)}</span>${more}<span class="meta">${escapeHtml(test.file)} · ${formatMs(test.ms)}</span>`;
  if (!details) return `<div class="test">${heading}</div>`;
  return `<details class="test"${test.status === 'fail' ? ' open' : ''}><summary>${heading}</summary>${details}</details>`;
}

const ORDER = { fail: 0, pass: 1, skip: 2 };

export function buildHtml(run) {
  const summary = summarize(run);
  const rows = LEVELS.map((level) => {
    const { passed, failed, skipped } = summary.byLevel(level);
    return `<tr><th scope="row">${LEVEL_NAMES[level]}</th><td>${passed}</td><td class="${failed ? 'fail' : ''}">${failed}</td><td>${skipped}</td></tr>`;
  }).join('');
  const sections = LEVELS.map((level) => {
    const tests = run.results.filter((r) => r.level === level).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    return tests.length ? `<section><h2>${LEVEL_NAMES[level]}</h2>${tests.map(testHtml).join('')}</section>` : '';
  }).join('');
  const problems = run.problems.length
    ? `<section><h2>Công cụ test gặp lỗi</h2>${run.problems.map((p) => `<h3>${escapeHtml(p.tool)}</h3><pre>${escapeHtml(p.message)}</pre>`).join('')}</section>`
    : '';
  const warnings = run.warnings.length
    ? `<section><h2>Cảnh báo</h2><ul>${run.warnings.map((w) => `<li><strong>${escapeHtml(w.test)}</strong>: ${escapeHtml(w.text)}</li>`).join('')}</ul></section>`
    : '';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Báo cáo kiểm thử</title>
<style>
  :root { color-scheme: light dark; --line: light-dark(#d9dce1, #3a3f47); --muted: light-dark(#5c6470, #a0a8b4);
    --pass: light-dark(#1a7f37, #4ac26b); --fail: light-dark(#c62828, #ff7b72); --warn: light-dark(#8a5a00, #e3b341); }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.6rem; margin: 0; } h2 { font-size: 1.2rem; margin: 2rem 0 .5rem; } h3 { font-size: 1rem; margin: 1rem 0 0; }
  .verdict { font-size: 1.1rem; font-weight: 600; margin: .5rem 0; }
  .meta { color: var(--muted); font-size: .85rem; margin-left: auto; overflow-wrap: anywhere; }
  table { border-collapse: collapse; } th, td { padding: .35rem 1rem .35rem 0; text-align: left; border-bottom: 1px solid var(--line); }
  .test { border-top: 1px solid var(--line); padding: .5rem 0; }
  div.test, summary { display: flex; flex-wrap: wrap; gap: .5rem; align-items: baseline; }
  summary { cursor: pointer; } .more { color: var(--muted); font-size: .85rem; text-decoration: underline; } details[open] .more { display: none; } .name { overflow-wrap: anywhere; min-width: 0; }
  .pass { color: var(--pass); } .fail { color: var(--fail); } .icon.skip { color: var(--muted); } .warning { color: var(--warn); }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .85rem; border-left: 3px solid var(--fail); padding-left: .75rem; }
  ol { list-style: none; padding-left: 1.5rem; } .shots { display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-start; }
  .shots.pair { display: grid; grid-template-columns: 1fr 1fr; }
  figure { margin: .5rem 0; max-width: 100%; } figcaption { color: var(--muted); font-size: .85rem; }
  .shot { position: relative; display: block; width: fit-content; max-width: 100%; border: 1px solid var(--line); } .shot img { display: block; max-width: 100%; }
  .mark { position: absolute; box-sizing: border-box; outline: 2px solid #d00000; } .mark.warning { outline-color: #b36b00; }
  .mark b { position: absolute; left: -2px; bottom: 100%; padding: 0 5px; background: #d00000; color: #fff; font-size: 12px; line-height: 16px; } .mark.warning b { background: #b36b00; }
</style>
</head>
<body>
<h1>Báo cáo kiểm thử</h1>
<p class="verdict ${summary.ok ? 'pass' : 'fail'}">${summary.ok ? 'Tất cả đều đạt' : `Cần xem lại: ${summary.failed} test lỗi, ${run.problems.length} công cụ gặp lỗi`}</p>
<p class="meta">${escapeHtml(run.root)} · ${escapeHtml(run.startedAt.toLocaleString('vi-VN'))} · ${formatMs(run.ms)}</p>
<table><thead><tr><th scope="col">Loại</th><th scope="col">Đạt</th><th scope="col">Lỗi</th><th scope="col">Bỏ qua</th></tr></thead><tbody>${rows}</tbody></table>
${problems}${warnings}${sections}
</body>
</html>
`;
}
