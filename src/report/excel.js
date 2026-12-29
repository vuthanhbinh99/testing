// Báo cáo Excel để gửi đi hoặc lọc theo cột.

import { LEVEL_NAMES, LEVELS } from '../levels.js';
import { summarize } from '../run.js';

const STATUS_TEXT = { pass: 'Đạt', fail: 'Lỗi', skip: 'Bỏ qua' };
const MAX_CELL = 32_000; // Excel giới hạn 32.767 ký tự mỗi ô.

// Luôn ghi kiểu chữ, để nội dung bắt đầu bằng "=" không bị Excel hiểu là công thức.
const text = (value, style = {}) => {
  // Excel không mở được file chứa ký tự điều khiển.
  const clean = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, MAX_CELL);
  return clean ? { type: String, value: clean, alignVertical: 'top', ...style } : null;
};
const number = (value) => ({ type: Number, value, alignVertical: 'top' });
const header = (...names) => names.map((name) => text(name, { fontWeight: 'bold' }));

export async function writeExcel(file, run) {
  const { default: writeExcelFile } = await import('write-excel-file/node'); // Chỉ nạp khi xuất báo cáo, để tool mở nhanh.
  const summary = summarize(run);
  const overview = [
    header('Loại', 'Đạt', 'Lỗi', 'Bỏ qua'),
    ...LEVELS.map((level) => {
      const { passed, failed, skipped } = summary.byLevel(level);
      return [text(LEVEL_NAMES[level]), number(passed), number(failed), number(skipped)];
    }),
    [text('Tổng', { fontWeight: 'bold' }), number(summary.passed), number(summary.failed), number(summary.skipped)],
    [],
    [text('Kết luận', { fontWeight: 'bold' }), text(summary.ok ? 'Tất cả đều đạt' : 'Cần xem lại')],
    [text('Công cụ gặp lỗi', { fontWeight: 'bold' }), number(run.problems.length)],
    [text('Cảnh báo', { fontWeight: 'bold' }), number(run.warnings.length)],
    [text('Thời gian', { fontWeight: 'bold' }), text(run.startedAt.toLocaleString('vi-VN'))],
    [text('Dự án', { fontWeight: 'bold' }), text(run.root)],
  ];
  const details = [
    header('Loại', 'Công cụ', 'File', 'Tên test', 'Kết quả', 'Thời gian (ms)', 'Lỗi'),
    ...run.results.map((r) => [
      text(LEVEL_NAMES[r.level]),
      text(r.tool),
      text(r.file),
      text(r.name, { wrap: true }),
      text(STATUS_TEXT[r.status], r.status === 'fail' ? { color: '#C62828' } : {}),
      number(Math.round(r.ms)),
      text(r.error, { wrap: true }),
    ]),
  ];
  const alerts = [
    header('Mức độ', 'Nguồn', 'Nội dung'),
    ...run.problems.map((p) => [text('Lỗi công cụ'), text(p.tool), text(p.message, { wrap: true })]),
    ...run.warnings.map((w) => [text('Cảnh báo'), text(w.test, { wrap: true }), text(w.text, { wrap: true })]),
  ];

  const widths = (...values) => values.map((width) => ({ width }));
  await writeExcelFile([
    { sheet: 'Tổng hợp', data: overview, columns: widths(18, 24, 10, 10) },
    { sheet: 'Chi tiết', data: details, columns: widths(12, 20, 36, 44, 10, 15, 80), stickyRowsCount: 1 },
    { sheet: 'Cảnh báo', data: alerts, columns: widths(14, 36, 100), stickyRowsCount: 1 },
  ]).toFile(file);
}
