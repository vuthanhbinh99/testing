// Các loại kiểm tra mà tool phân biệt, theo thứ tự chạy.

import { slug, toPosix } from './text.js';

export const TEST_LEVELS = ['unit', 'integration', 'e2e']; // loại test do công cụ test hoặc file YAML cung cấp
export const LEVELS = [...TEST_LEVELS, 'ui', 'design'];
export const LEVEL_NAMES = { unit: 'Unit', integration: 'Integration', e2e: 'E2E', ui: 'Giao diện', design: 'Bản thiết kế' };

// Đổi các từ người dùng gõ về dạng slug, coi "giao diện" là một từ có nghĩa "ui", "bản thiết kế" là "design".
export const normalizeWords = (words) =>
  words.map(slug).filter(Boolean).join(' ')
    .replace(/\b(giao dien|giaodien)\b/g, 'ui')
    .replace(/\b(ban )?(thiet ke|thietke)\b/g, 'design')
    .split(' ').filter(Boolean);

// Đoán loại test theo tên thư mục hoặc tên file. "Feature" là thư mục integration test của Laravel.
export function levelOf(file) {
  const path = toPosix(file);
  if (/(^|[/._-])(e2e|end-to-end)([/._-]|$)/i.test(path)) return 'e2e';
  if (/(^|[/._-])(integration|feature)([/._-]|$)/i.test(path) || /([a-z]IT|IntegrationTests?)(\.\w+)?$/.test(path)) return 'integration';
  return 'unit';
}
