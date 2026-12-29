// Đọc và kiểm tra file test E2E trước khi mở trình duyệt.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { isPlainObject, slug, slugKeys } from '../text.js';
import { TARGET_KEYS } from './locator.js';

// arg: "target" là phần tử cần tìm, "text" là một chuỗi.
const ACTIONS = [
  { id: 'open', verb: 'mở', arg: 'text' },
  { id: 'click', verb: 'bấm', arg: 'target' },
  { id: 'fill', verb: 'nhập', arg: 'target', needsValue: true },
  { id: 'select', verb: 'chọn', arg: 'target', needsValue: true },
  { id: 'check', verb: 'đánh dấu', arg: 'target' },
  { id: 'uncheck', verb: 'bỏ đánh dấu', arg: 'target' },
  { id: 'press', verb: 'nhấn phím', arg: 'text' },
  { id: 'expectText', verb: 'thấy chữ', arg: 'text' },
  { id: 'expectNoText', verb: 'không thấy chữ', arg: 'text' },
  { id: 'expectVisible', verb: 'thấy phần tử', arg: 'target' },
  { id: 'expectUrl', verb: 'địa chỉ có', arg: 'text' },
  { id: 'checkUi', verb: 'kiểm tra giao diện', arg: 'text' },
  { id: 'checkDesign', verb: 'so với thiết kế', arg: 'text' },
];
const BY_SLUG = new Map(ACTIONS.map((action) => [slug(action.verb), action]));

export async function loadTest(file) {
  return parseTest(await readFile(file, 'utf8'), path.basename(file));
}

export function parseTest(text, fallbackName) {
  const raw = parse(text);
  if (!isPlainObject(raw)) throw new Error('File cần có "tên" và "các bước".');
  const data = slugKeys(raw);
  const unknown = Object.keys(data).filter((key) => !['ten', 'cacbuoc'].includes(key));
  if (unknown.length) throw new Error(`Không hiểu mục "${unknown.join(', ')}". Chỉ dùng "tên" và "các bước".`);
  if (!Array.isArray(data.cacbuoc) || !data.cacbuoc.length) throw new Error('Cần có "các bước" với ít nhất một bước.');
  const steps = data.cacbuoc.map((step, index) => {
    try {
      return parseStep(step);
    } catch (error) {
      throw new Error(`Bước ${index + 1}: ${error.message}`);
    }
  });
  // Tên này dùng để tìm lại ảnh đã duyệt nên không được trùng.
  const uiNames = steps.filter((step) => step.action === 'checkUi').map((step) => step.arg);
  const repeated = uiNames.find((name, index) => uiNames.indexOf(name) !== index);
  if (repeated) throw new Error(`Có hai bước "kiểm tra giao diện" cùng tên "${repeated}". Hãy đặt tên khác nhau.`);
  return { name: data.ten ? String(data.ten) : fallbackName, steps };
}

function parseStep(raw) {
  if (!isPlainObject(raw)) throw new Error('mỗi bước phải có dạng "thao tác: giá trị", ví dụ "bấm: Đăng nhập".');
  const { giatri: value, ...rest } = slugKeys(raw);
  const names = Object.keys(raw).filter((key) => slug(key) !== 'giatri');
  if (names.length !== 1) throw new Error(names.length ? `mỗi bước chỉ có một thao tác, đang có: ${names.join(', ')}.` : 'thiếu thao tác.');

  const action = BY_SLUG.get(slug(names[0]));
  if (!action) throw new Error(`không có thao tác "${names[0]}". Các thao tác: ${ACTIONS.map((a) => a.verb).join(', ')}.`);
  const hasValue = value !== undefined && value !== null;
  if (action.needsValue && !hasValue) throw new Error(`"${action.verb}" cần có thêm "giá trị".`);
  if (!action.needsValue && value !== undefined) throw new Error(`"${action.verb}" không dùng "giá trị".`);

  const content = rest[slug(names[0])];
  return {
    action: action.id,
    verb: action.verb,
    arg: action.arg === 'target' ? parseTarget(content, action.verb) : parseText(content, action.verb),
    value: hasValue ? String(value) : undefined,
  };
}

function parseText(value, name) {
  if (value === null || typeof value === 'object' || String(value).trim() === '') throw new Error(`"${name}" cần có nội dung.`);
  return String(value);
}

function parseTarget(value, verb) {
  if (!isPlainObject(value)) return parseText(value, verb);
  const entries = Object.entries(value);
  const unknown = entries.map(([key]) => key).filter((key) => !TARGET_KEYS.includes(key));
  if (unknown.length) throw new Error(`cách tìm "${unknown.join(', ')}" không hợp lệ. Dùng: ${TARGET_KEYS.join(', ')}.`);
  if (!entries.length) throw new Error('chưa ghi cách tìm phần tử.');
  if ('name' in value && !('role' in value)) throw new Error('"name" phải đi kèm "role".');
  return Object.fromEntries(entries.map(([key, v]) => [key, parseText(v, key)]));
}
