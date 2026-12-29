// Đọc và kiểm tra file test E2E trước khi mở trình duyệt.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { isPlainObject, slug, slugKeys } from '../text.js';
import { TARGET_KEYS } from './locator.js';

// arg: "target" là phần tử cần tìm, "text" là một chuỗi.
const ACTIONS = [
  { name: 'open', arg: 'text' },
  { name: 'click', arg: 'target' },
  { name: 'fill', arg: 'target', needsValue: true },
  { name: 'select', arg: 'target', needsValue: true },
  { name: 'check', arg: 'target' },
  { name: 'uncheck', arg: 'target' },
  { name: 'press', arg: 'text' },
  { name: 'expectText', arg: 'text' },
  { name: 'expectNoText', arg: 'text' },
  { name: 'expectVisible', arg: 'target' },
  { name: 'expectUrl', arg: 'text' },
  { name: 'checkUi', arg: 'text' },
  { name: 'checkDesign', arg: 'text' },
];
const BY_SLUG = new Map(ACTIONS.map((action) => [slug(action.name), action]));

export async function loadTest(file) {
  return parseTest(await readFile(file, 'utf8'), path.basename(file));
}

export function parseTest(text, fallbackName) {
  const raw = parse(text);
  if (!isPlainObject(raw)) throw new Error('File cần có "name" và "steps".');
  const data = slugKeys(raw);
  const unknown = Object.keys(data).filter((key) => !['name', 'steps'].includes(key));
  if (unknown.length) throw new Error(`Không hiểu mục "${unknown.join(', ')}". Chỉ dùng "name" và "steps".`);
  if (!Array.isArray(data.steps) || !data.steps.length) throw new Error('Cần có "steps" với ít nhất một bước.');
  const steps = data.steps.map((step, index) => {
    try {
      return parseStep(step);
    } catch (error) {
      throw new Error(`Bước ${index + 1}: ${error.message}`);
    }
  });
  // Tên này dùng để tìm lại ảnh đã duyệt nên không được trùng.
  const uiNames = steps.filter((step) => step.action === 'checkUi').map((step) => step.arg);
  const repeated = uiNames.find((name, index) => uiNames.indexOf(name) !== index);
  if (repeated) throw new Error(`Có hai bước "checkUi" cùng tên "${repeated}". Hãy đặt tên khác nhau.`);
  return { name: data.name ? String(data.name) : fallbackName, steps };
}

function parseStep(raw) {
  if (!isPlainObject(raw)) throw new Error('mỗi bước phải có dạng "thao tác: giá trị", ví dụ "click: Đăng nhập".');
  const { value, ...rest } = slugKeys(raw);
  const names = Object.keys(raw).filter((key) => slug(key) !== 'value');
  if (names.length !== 1) throw new Error(names.length ? `mỗi bước chỉ có một thao tác, đang có: ${names.join(', ')}.` : 'thiếu thao tác.');

  const action = BY_SLUG.get(slug(names[0]));
  if (!action) throw new Error(`không có thao tác "${names[0]}". Các thao tác: ${ACTIONS.map((a) => a.name).join(', ')}.`);
  const hasValue = value !== undefined && value !== null;
  if (action.needsValue && !hasValue) throw new Error(`"${action.name}" cần có thêm "value".`);
  if (!action.needsValue && value !== undefined) throw new Error(`"${action.name}" không dùng "value".`);

  const content = rest[slug(names[0])];
  return {
    action: action.name,
    arg: action.arg === 'target' ? parseTarget(content, action.name) : parseText(content, action.name),
    value: hasValue ? String(value) : undefined,
  };
}

function parseText(value, name) {
  if (value === null || typeof value === 'object' || String(value).trim() === '') throw new Error(`"${name}" cần có nội dung.`);
  return String(value);
}

function parseTarget(value, action) {
  if (!isPlainObject(value)) return parseText(value, action);
  const entries = Object.entries(value);
  const unknown = entries.map(([key]) => key).filter((key) => !TARGET_KEYS.includes(key));
  if (unknown.length) throw new Error(`cách tìm "${unknown.join(', ')}" không hợp lệ. Dùng: ${TARGET_KEYS.join(', ')}.`);
  if (!entries.length) throw new Error('chưa ghi cách tìm phần tử.');
  if ('name' in value && !('role' in value)) throw new Error('"name" phải đi kèm "role".');
  return Object.fromEntries(entries.map(([key, v]) => [key, parseText(v, key)]));
}
