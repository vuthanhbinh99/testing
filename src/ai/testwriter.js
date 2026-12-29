// Kiểm tra và lưu file test do AI viết.
//
// AI chỉ được TẠO file test MỚI bên trong dự án: không sửa mã nguồn, không ghi đè, không ghi ra ngoài.

import { mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TOOL_DIR } from '../config.js';
import { parseTest } from '../e2e/testfile.js';
import { levelOf } from '../levels.js';

const E2E_PREFIX = `${TOOL_DIR}/e2e/`;
const CODE_TEST = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)__tests__\/.+\.[cm]?[jt]sx?$|(^|\/)tests\/.+Test\.php$|(^|\/)(test_[^/]+|[^/]+_test)\.py$|(^|\/)[^/]+(Tests?|IT)\.(java|kt|cs)$|_test\.go$|_(spec|test)\.rb$/;
const FORBIDDEN_FOLDER = /(^|\/)(node_modules|vendor|\.[^/]+)(\/|$)/;
const UNSAFE_CHARS = /[<>:"|?*\\\u0000-\u001f]/;

export const levelOfNewFile = (file) => (file.startsWith(E2E_PREFIX) ? 'e2e' : levelOf(file));

// Trả về lý do không lưu được, hoặc null nếu file hợp lệ.
export async function checkNewFile(root, { path: file, content }) {
  const parts = file.split('/');
  if (!file || path.isAbsolute(file) || UNSAFE_CHARS.test(file) || parts.some((part) => !part || part === '.' || part === '..' || /[. ]$/.test(part))) {
    return 'đường dẫn không hợp lệ, cần là đường dẫn tương đối trong dự án, dùng dấu "/"';
  }
  if (!content.trim()) return 'file không có nội dung';
  if (file.startsWith(`${TOOL_DIR}/`)) {
    if (!file.startsWith(E2E_PREFIX) || !/\.ya?ml$/.test(file)) return `trong ${TOOL_DIR}/ chỉ được tạo file .yaml ở ${E2E_PREFIX}`;
    try {
      parseTest(content, file);
    } catch (error) {
      return `file E2E viết sai: ${error.message}`;
    }
  } else if (FORBIDDEN_FOLDER.test(file) || !CODE_TEST.test(file)) {
    return 'không phải file test theo quy ước đặt tên, ví dụ cart.test.js hoặc tests/Unit/CartTest.php';
  }

  const target = path.join(root, file);
  if (await stat(target).catch(() => null)) return 'file đã tồn tại, hãy đặt tên khác';
  if (!(await staysInside(root, path.dirname(target)))) return 'thư mục này trỏ ra ngoài dự án';
  return null;
}

// Thư mục trong dự án có thể là liên kết trỏ ra ngoài, nên phải so đường dẫn thật.
async function staysInside(root, folder) {
  let existing = folder;
  while (!(await stat(existing).catch(() => null))) existing = path.dirname(existing);
  const relative = path.relative(await realpath(root), await realpath(existing));
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function saveNewFile(root, { path: file, content }) {
  const target = path.join(root, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content.endsWith('\n') ? content : `${content}\n`, { encoding: 'utf8', flag: 'wx' });
}
