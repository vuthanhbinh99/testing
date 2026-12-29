// Đọc testkit/config.yaml của dự án (không bắt buộc phải có).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { TEST_LEVELS } from './levels.js';
import { isPlainObject, slugKeys } from './text.js';

export class UserError extends Error {}

export const TOOL_DIR = 'testkit';
export const configPath = (root) => path.join(root, TOOL_DIR, 'config.yaml');
export const e2eDir = (root) => path.join(root, TOOL_DIR, 'e2e');
export const designDir = (root) => path.join(root, TOOL_DIR, 'designs');
export const reportsDir = (root) => path.join(root, TOOL_DIR, 'reports');

// pages null: tool tự chọn các trang mà test E2E có mở.
export const DEFAULT_UI = { pages: null, screens: [375, 768, 1280], ignore: [] };

// tolerance: số px được phép lệch. designs: [{ page, image, width }], width null thì tính theo ảnh.
export const DEFAULT_DESIGN = { designs: [], tolerance: 4 };

const KNOWN = ['url', 'ui', 'design', 'tools'];
const KNOWN_UI = ['pages', 'screens', 'ignore'];
const KNOWN_DESIGN = ['pages', 'tolerance'];
const KNOWN_TOOL = ['name', 'command', 'results', 'dir', 'type'];

export async function loadConfig(root) {
  const file = configPath(root);
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { url: null, tools: [], ui: DEFAULT_UI, design: DEFAULT_DESIGN };
    throw error;
  }
  try {
    return readConfig(parse(text) ?? {}, root);
  } catch (error) {
    throw new UserError(`${file}: ${error.message}`);
  }
}

export function readConfig(data, root) {
  if (!isPlainObject(data)) throw new Error('nội dung phải có dạng "khóa: giá trị".');
  const config = slugKeys(data);
  rejectUnknown(config, KNOWN, `Các mục hợp lệ: ${KNOWN.join(', ')}.`);
  if (config.url && !/^https?:\/\//i.test(config.url)) throw new Error('"url" phải bắt đầu bằng http:// hoặc https://.');
  const list = config.tools ?? [];
  if (!Array.isArray(list)) throw new Error('"tools" phải là một danh sách.');

  const tools = list.map((raw, index) => {
    const where = `tools, mục ${index + 1}`;
    if (!isPlainObject(raw)) throw new Error(`${where}: cần có name, command và results.`);
    const tool = slugKeys(raw);
    rejectUnknown(tool, KNOWN_TOOL, `${where}: chỉ dùng ${KNOWN_TOOL.join(', ')}.`);
    for (const key of ['name', 'command', 'results']) {
      if (typeof tool[key] !== 'string' || !tool[key].trim()) throw new Error(`${where}: thiếu "${key}".`);
    }
    const level = tool.type?.toLowerCase();
    if (level && !TEST_LEVELS.includes(level)) throw new Error(`${where}: "type" chỉ nhận ${TEST_LEVELS.join(', ')}.`);
    const dir = path.resolve(root, tool.dir ?? '.');
    return { name: tool.name, command: tool.command, dir, output: path.resolve(dir, tool.results), level };
  });
  return { url: config.url ?? null, tools, ui: readUi(config.ui), design: readDesign(config.design, root) };
}

function readUi(raw) {
  if (raw === undefined || raw === null) return DEFAULT_UI;
  if (!isPlainObject(raw)) throw new Error('"ui" phải có dạng "khóa: giá trị".');
  const ui = slugKeys(raw);
  rejectUnknown(ui, KNOWN_UI, `Trong "ui" chỉ dùng: ${KNOWN_UI.join(', ')}.`);
  const listOf = (key, isValid, hint) => {
    if (ui[key] === undefined || ui[key] === null) return null;
    if (!Array.isArray(ui[key]) || !ui[key].every(isValid)) throw new Error(`ui: "${key}" phải là danh sách ${hint}.`);
    return [...new Set(ui[key])];
  };
  const screens = listOf('screens', isScreenWidth, 'chiều rộng từ 240 đến 3840, ví dụ [375, 1280]');
  if (screens && !screens.length) throw new Error('ui: "screens" cần ít nhất một cỡ.');
  return {
    pages: listOf('pages', isText, 'địa chỉ, ví dụ [/, /cart]'),
    screens: screens ?? DEFAULT_UI.screens,
    ignore: listOf('ignore', isText, 'bộ chọn CSS đặt trong dấu nháy, ví dụ ["#clock"]') ?? [],
  };
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isScreenWidth = (value) => Number.isInteger(value) && value >= 240 && value <= 3840;

function readDesign(raw, root) {
  if (raw === undefined || raw === null) return DEFAULT_DESIGN;
  if (!isPlainObject(raw)) throw new Error('"design" phải có dạng "khóa: giá trị".');
  const design = slugKeys(raw);
  rejectUnknown(design, KNOWN_DESIGN, `Trong "design" chỉ dùng: ${KNOWN_DESIGN.join(', ')}.`);
  const tolerance = design.tolerance ?? DEFAULT_DESIGN.tolerance;
  if (typeof tolerance !== 'number' || !(tolerance >= 1 && tolerance <= 50)) throw new Error('design: "tolerance" phải là số px từ 1 đến 50.');
  if (design.pages !== undefined && design.pages !== null && !isPlainObject(design.pages)) throw new Error('design: "pages" phải ghi dạng "địa chỉ: tên ảnh", ví dụ "/cart: cart.png".');

  const designs = Object.entries(design.pages ?? {}).flatMap(([page, value]) => {
    const where = `design, trang "${page}"`;
    if (!/^(\/|https?:\/\/)/i.test(page)) throw new Error(`${where}: địa chỉ phải bắt đầu bằng / hoặc http.`);
    const items = Array.isArray(value) ? value : [value];
    if (!items.length) throw new Error(`${where}: chưa ghi tên ảnh.`);
    return items.map((item) => {
      const { image, screen, ...rest } = isPlainObject(item) ? slugKeys(item) : { image: item };
      rejectUnknown(rest, [], `${where}: chỉ dùng image, screen.`);
      if (!isText(image)) throw new Error(`${where}: cần ghi tên ảnh, ví dụ home.png.`);
      if (screen !== undefined && !isScreenWidth(screen)) throw new Error(`${where}: "screen" phải là chiều rộng từ 240 đến 3840.`);
      return { page, image: path.resolve(designDir(root), image), width: screen ?? null };
    });
  });
  return { designs, tolerance };
}

function rejectUnknown(object, known, hint) {
  const unknown = Object.keys(object).filter((key) => !known.includes(key));
  if (unknown.length) throw new Error(`không hiểu mục "${unknown.join(', ')}". ${hint}`);
}

const CONFIG_TEMPLATE = (url) => `# Địa chỉ trang web dùng cho test E2E và kiểm tra giao diện. Hãy khởi động trang web trước khi chạy.
url: ${url}

# Kiểm tra giao diện vỡ. Bỏ trống thì tool tự kiểm tra các trang mà test E2E có mở.
# ui:
#   pages: [/, /cart]
#   screens: [375, 768, 1280]    # chiều rộng: điện thoại, máy tính bảng, máy tính
#   ignore: ["#clock", ".ads"]   # phần luôn thay đổi, viết bằng bộ chọn CSS

# So trang với ảnh thiết kế. Đặt ảnh PNG hoặc JPG vào thư mục testkit/designs.
# Ảnh xuất gấp đôi thì thêm @2x vào cuối tên, ví dụ cart@2x.png.
# design:
#   pages:
#     /: home.png
#     /cart: [cart.png, cart-mobile@2x.png]
#   tolerance: 4   # số px được phép lệch

# Dùng cho công cụ test mà tool chưa tự nhận ra. Công cụ đó phải xuất được kết quả dạng JUnit XML.
# "results" là một file .xml, hoặc thư mục chứa các file .xml.
# tools:
#   - name: pytest
#     command: python -m pytest --junitxml=results.xml
#     results: results.xml
#   - name: Maven
#     command: mvn test
#     results: target/surefire-reports
`;

const E2E_TEMPLATE = (page) => `name: ${page === '/' ? 'Home page' : 'First page'} opens
steps:
  - open: ${page === '/' ? page : JSON.stringify(page)}
  # Thêm bước ở đây. Ví dụ:
  # - fill: Email
  #   value: an@example.com
  # - click: Đăng nhập
  # - expectText: Xin chào
`;

// Chỉ tạo file chưa có, không ghi đè file của người dùng.
export async function initProject(root, url, page = '/') {
  if (!/^https?:\/\//i.test(url)) throw new UserError('Địa chỉ trang phải bắt đầu bằng http:// hoặc https://.');
  await mkdir(e2eDir(root), { recursive: true });
  const created = [];
  const files = [
    [configPath(root), CONFIG_TEMPLATE(JSON.stringify(url))],
    [path.join(e2eDir(root), '01-home.yaml'), E2E_TEMPLATE(page)],
  ];
  for (const [file, content] of files) {
    try {
      await writeFile(file, content, { encoding: 'utf8', flag: 'wx' });
      created.push(file);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  return created;
}
