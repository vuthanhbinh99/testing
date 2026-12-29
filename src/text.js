// Hàm nhỏ dùng chung.

import { homedir } from 'node:os';
import path from 'node:path';

// Nơi lưu lựa chọn của người dùng trên máy này.
export const toolHome = () => process.env.TESTKIT_HOME || path.join(homedir(), '.testkit');

// "Giao diện" và "giao dien" đều thành "giaodien", "expectText" và "expect text" đều thành "expecttext", để người dùng gõ kiểu nào cũng được.
export function slug(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z\d]/g, '');
}

// Đổi tên khóa trong file YAML về dạng slug. Báo lỗi nếu hai khóa trùng nhau sau khi đổi.
export function slugKeys(object) {
  const result = {};
  for (const [key, value] of Object.entries(object)) {
    const name = slug(key);
    if (Object.hasOwn(result, name)) throw new Error(`"${key}" bị ghi hai lần.`);
    result[name] = value;
  }
  return result;
}

export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const stripAnsi = (text) => String(text).replace(/\u001b\[[\d;]*[A-Za-z]/g, '');

export const toPosix = (file) => file.replaceAll('\\', '/');

export function formatMs(ms) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
