// Đọc kiemthu/cau-hinh.yaml của dự án (không bắt buộc phải có).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { TEST_LEVELS } from './levels.js';
import { isPlainObject, slugKeys } from './text.js';

export class UserError extends Error {}

export const TOOL_DIR = 'kiemthu';
export const configPath = (root) => path.join(root, TOOL_DIR, 'cau-hinh.yaml');
export const e2eDir = (root) => path.join(root, TOOL_DIR, 'e2e');
export const designDir = (root) => path.join(root, TOOL_DIR, 'thiet-ke');
export const reportsDir = (root) => path.join(root, TOOL_DIR, 'bao-cao');

// pages null: tool tự chọn các trang mà test E2E có mở.
export const DEFAULT_UI = { pages: null, screens: [375, 768, 1280], ignore: [] };

// tolerance: số px được phép lệch. designs: [{ page, image, width }], width null thì tính theo ảnh.
export const DEFAULT_DESIGN = { designs: [], tolerance: 4 };

const KNOWN = ['url', 'congcukhac', 'giaodien', 'thietke'];
const KNOWN_UI = ['trang', 'manhinh', 'boqua'];
const KNOWN_TOOL = ['ten', 'lenh', 'thumuc', 'ketqua', 'loai'];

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
  rejectUnknown(config, KNOWN, 'Các mục hợp lệ: url, giao diện, thiết kế, công cụ khác.');
  if (config.url && !/^https?:\/\//i.test(config.url)) throw new Error('"url" phải bắt đầu bằng http:// hoặc https://.');
  const list = config.congcukhac ?? [];
  if (!Array.isArray(list)) throw new Error('"công cụ khác" phải là một danh sách.');

  const tools = list.map((raw, index) => {
    const where = `công cụ khác, mục ${index + 1}`;
    if (!isPlainObject(raw)) throw new Error(`${where}: cần có tên, lệnh và kết quả.`);
    const tool = slugKeys(raw);
    rejectUnknown(tool, KNOWN_TOOL, `${where}: chỉ dùng tên, lệnh, thư mục, kết quả, loại.`);
    for (const [key, label] of [['ten', 'tên'], ['lenh', 'lệnh'], ['ketqua', 'kết quả']]) {
      if (typeof tool[key] !== 'string' || !tool[key].trim()) throw new Error(`${where}: thiếu "${label}".`);
    }
    const level = tool.loai?.toLowerCase();
    if (level && !TEST_LEVELS.includes(level)) throw new Error(`${where}: "loại" chỉ nhận ${TEST_LEVELS.join(', ')}.`);
    const dir = path.resolve(root, tool.thumuc ?? '.');
    return { name: tool.ten, command: tool.lenh, dir, output: path.resolve(dir, tool.ketqua), level };
  });
  return { url: config.url ?? null, tools, ui: readUi(config.giaodien), design: readDesign(config.thietke, root) };
}

function readUi(raw) {
  if (raw === undefined || raw === null) return DEFAULT_UI;
  if (!isPlainObject(raw)) throw new Error('"giao diện" phải có dạng "khóa: giá trị".');
  const ui = slugKeys(raw);
  rejectUnknown(ui, KNOWN_UI, 'Trong "giao diện" chỉ dùng: trang, màn hình, bỏ qua.');
  const listOf = (key, label, isValid, hint) => {
    if (ui[key] === undefined || ui[key] === null) return null;
    if (!Array.isArray(ui[key]) || !ui[key].every(isValid)) throw new Error(`giao diện: "${label}" phải là danh sách ${hint}.`);
    return [...new Set(ui[key])];
  };
  const screens = listOf('manhinh', 'màn hình', isScreenWidth, 'chiều rộng từ 240 đến 3840, ví dụ [375, 1280]');
  if (screens && !screens.length) throw new Error('giao diện: "màn hình" cần ít nhất một cỡ.');
  return {
    pages: listOf('trang', 'trang', isText, 'địa chỉ, ví dụ [/, /gio-hang]'),
    screens: screens ?? DEFAULT_UI.screens,
    ignore: listOf('boqua', 'bỏ qua', isText, 'bộ chọn CSS đặt trong dấu nháy, ví dụ ["#dong-ho"]') ?? [],
  };
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isScreenWidth = (value) => Number.isInteger(value) && value >= 240 && value <= 3840;

function readDesign(raw, root) {
  if (raw === undefined || raw === null) return DEFAULT_DESIGN;
  if (!isPlainObject(raw)) throw new Error('"thiết kế" phải có dạng "khóa: giá trị".');
  const design = slugKeys(raw);
  rejectUnknown(design, ['trang', 'saiso'], 'Trong "thiết kế" chỉ dùng: trang, sai số.');
  const tolerance = design.saiso ?? DEFAULT_DESIGN.tolerance;
  if (typeof tolerance !== 'number' || !(tolerance >= 1 && tolerance <= 50)) throw new Error('thiết kế: "sai số" phải là số px từ 1 đến 50.');
  if (design.trang !== undefined && design.trang !== null && !isPlainObject(design.trang)) throw new Error('thiết kế: "trang" phải ghi dạng "địa chỉ: tên ảnh", ví dụ "/gio-hang: gio-hang.png".');

  const designs = Object.entries(design.trang ?? {}).flatMap(([page, value]) => {
    const where = `thiết kế, trang "${page}"`;
    if (!/^(\/|https?:\/\/)/i.test(page)) throw new Error(`${where}: địa chỉ phải bắt đầu bằng / hoặc http.`);
    const items = Array.isArray(value) ? value : [value];
    if (!items.length) throw new Error(`${where}: chưa ghi tên ảnh.`);
    return items.map((item) => {
      const { anh, manhinh, ...rest } = isPlainObject(item) ? slugKeys(item) : { anh: item };
      rejectUnknown(rest, [], `${where}: chỉ dùng ảnh, màn hình.`);
      if (!isText(anh)) throw new Error(`${where}: cần ghi tên ảnh, ví dụ trang-chu.png.`);
      if (manhinh !== undefined && !isScreenWidth(manhinh)) throw new Error(`${where}: "màn hình" phải là chiều rộng từ 240 đến 3840.`);
      return { page, image: path.resolve(designDir(root), anh), width: manhinh ?? null };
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
# giao diện:
#   trang: [/, /gio-hang]
#   màn hình: [375, 768, 1280]      # chiều rộng: điện thoại, máy tính bảng, máy tính
#   bỏ qua: ["#dong-ho", ".quang-cao"]   # phần luôn thay đổi, viết bằng bộ chọn CSS

# So trang với ảnh thiết kế. Đặt ảnh PNG hoặc JPG vào thư mục kiemthu/thiet-ke.
# Ảnh xuất gấp đôi thì thêm @2x vào cuối tên, ví dụ gio-hang@2x.png.
# thiết kế:
#   trang:
#     /: trang-chu.png
#     /gio-hang: [gio-hang.png, gio-hang-dien-thoai@2x.png]
#   sai số: 4      # số px được phép lệch

# Dùng cho công cụ test mà tool chưa tự nhận ra. Công cụ đó phải xuất được kết quả dạng JUnit XML.
# "kết quả" là một file .xml, hoặc thư mục chứa các file .xml.
# công cụ khác:
#   - tên: pytest
#     lệnh: python -m pytest --junitxml=ket-qua.xml
#     kết quả: ket-qua.xml
#   - tên: Maven
#     lệnh: mvn test
#     kết quả: target/surefire-reports
`;

const E2E_TEMPLATE = (page) => `tên: Mở được trang ${page === '/' ? 'chủ' : 'đầu tiên'}
các bước:
  - mở: ${page === '/' ? page : JSON.stringify(page)}
  # Thêm bước ở đây. Ví dụ:
  # - nhập: Email
  #   giá trị: an@example.com
  # - bấm: Đăng nhập
  # - thấy chữ: Xin chào
`;

// Chỉ tạo file chưa có, không ghi đè file của người dùng.
export async function initProject(root, url, page = '/') {
  if (!/^https?:\/\//i.test(url)) throw new UserError('Địa chỉ trang phải bắt đầu bằng http:// hoặc https://.');
  await mkdir(e2eDir(root), { recursive: true });
  const created = [];
  const files = [
    [configPath(root), CONFIG_TEMPLATE(JSON.stringify(url))],
    [path.join(e2eDir(root), '01-trang-chu.yaml'), E2E_TEMPLATE(page)],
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
