// Các phép đo trên ảnh: tìm một mẩu ảnh trong ảnh lớn, lấy màu, tìm cạnh của khung. Không phụ thuộc trình duyệt.
// Ảnh có dạng { width, height, data } với data là RGBA. Khung có dạng { x, y, width, height }.

const FLAT = 4; // Phương sai độ sáng dưới mức này thì coi như không có nét nào để so.

// ----- Ảnh xám ở ba độ phân giải: tìm nhanh trên ảnh nhỏ rồi chỉnh lại trên ảnh gốc -----

export function grayLevels(image) {
  const full = { width: image.width, height: image.height, values: new Float32Array(image.width * image.height) };
  for (let i = 0; i < full.values.length; i += 1) full.values[i] = 0.299 * image.data[i * 4] + 0.587 * image.data[i * 4 + 1] + 0.114 * image.data[i * 4 + 2];
  const half = halve(full);
  return [full, half, halve(half)].map(withSums);
}

function halve({ width, height, values }) {
  const small = { width: width >> 1, height: height >> 1 };
  small.values = new Float32Array(small.width * small.height);
  for (let y = 0; y < small.height; y += 1) {
    for (let x = 0; x < small.width; x += 1) {
      const i = 2 * y * width + 2 * x;
      small.values[y * small.width + x] = (values[i] + values[i + 1] + values[i + width] + values[i + width + 1]) / 4;
    }
  }
  return small;
}

// Bảng cộng dồn, để tính trung bình và phương sai của một vùng bất kỳ mà không phải duyệt lại từng điểm.
function withSums(image) {
  const { width, height, values } = image;
  const sums = new Float64Array((width + 1) * (height + 1));
  const squares = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    let rowSquare = 0;
    for (let x = 0; x < width; x += 1) {
      const value = values[y * width + x];
      row += value;
      rowSquare += value * value;
      const i = (y + 1) * (width + 1) + x + 1;
      sums[i] = sums[i - width - 1] + row;
      squares[i] = squares[i - width - 1] + rowSquare;
    }
  }
  return { ...image, sums, squares };
}

const areaOf = (table, stride, x, y, width, height) => table[(y + height) * stride + x + width] - table[y * stride + x + width] - table[(y + height) * stride + x] + table[y * stride + x];

// ----- Tìm một mẩu ảnh -----

// Lấy mẩu ảnh, phóng to hoặc thu nhỏ theo scale. Trả về null nếu mẩu này phẳng một màu.
export function cut(image, rect, scale = 1) {
  const left = Math.max(0, Math.round(rect.x));
  const top = Math.max(0, Math.round(rect.y));
  const width = Math.round((Math.min(image.width, Math.round(rect.x + rect.width)) - left) * scale);
  const height = Math.round((Math.min(image.height, Math.round(rect.y + rect.height)) - top) * scale);
  if (width < 4 || height < 3) return null;
  const values = new Float32Array(width * height);
  let sum = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = scale === 1 ? image.values[(top + y) * image.width + left + x] : sample(image, left + (x + 0.5) / scale - 0.5, top + (y + 0.5) / scale - 0.5);
      values[y * width + x] = value;
      sum += value;
    }
  }
  const mean = sum / values.length;
  let energy = 0;
  for (let i = 0; i < values.length; i += 1) {
    values[i] -= mean;
    energy += values[i] ** 2;
  }
  return energy < FLAT * values.length ? null : { left, top, width, height, values, norm: Math.sqrt(energy) };
}

function sample({ width, height, values }, x, y) {
  const left = Math.min(width - 1, Math.max(0, Math.floor(x)));
  const top = Math.min(height - 1, Math.max(0, Math.floor(y)));
  const right = Math.min(width - 1, left + 1);
  const bottom = Math.min(height - 1, top + 1);
  const fx = Math.min(1, Math.max(0, x - left));
  const fy = Math.min(1, Math.max(0, y - top));
  const upper = values[top * width + left] * (1 - fx) + values[top * width + right] * fx;
  const lower = values[bottom * width + left] * (1 - fx) + values[bottom * width + right] * fx;
  return upper * (1 - fy) + lower * fy;
}

// Mức giống nhau từ 0 đến 1, không phụ thuộc màu và độ sáng: chữ trắng nền xanh vẫn giống chữ trắng nền đỏ.
// atLeast: thử trước trên một phần ba số điểm, nếu còn xa mức này thì thôi không tính tiếp cho nhanh.
function similarity(patch, image, x, y, atLeast = 0) {
  const { width, height, values, norm } = patch;
  if (x < 0 || y < 0 || x + width > image.width || y + height > image.height) return 0;
  const stride = image.width + 1;
  const sum = areaOf(image.sums, stride, x, y, width, height);
  const spread = areaOf(image.squares, stride, x, y, width, height) - (sum * sum) / (width * height);
  if (spread < FLAT * width * height) return 0;
  if (atLeast && width * height > 150) {
    let part = 0;
    for (let row = 0; row < height; row += 1) {
      const from = (y + row) * image.width + x;
      const own = row * width;
      for (let column = row % 3; column < width; column += 3) part += values[own + column] * image.values[from + column];
    }
    if ((3 * Math.abs(part)) / (norm * Math.sqrt(spread)) < atLeast - 0.25) return 0;
  }
  let cross = 0;
  for (let row = 0; row < height; row += 1) {
    const from = (y + row) * image.width + x;
    const own = row * width;
    for (let column = 0; column < width; column += 1) cross += values[own + column] * image.values[from + column];
  }
  return Math.abs(cross) / (norm * Math.sqrt(spread));
}

// Tìm quanh (x, y). Nhiều chỗ giống nhau thì chọn chỗ gần hơn, ví dụ các nút "Mua" lặp lại trong danh sách.
const DISTANCE_COST = 0.001;
export function findNear(patch, image, x, y, radiusX, radiusY = radiusX, cost = DISTANCE_COST) {
  let best = { x, y, score: 0, rank: -Infinity };
  for (let top = y - radiusY; top <= y + radiusY; top += 1) {
    for (let left = x - radiusX; left <= x + radiusX; left += 1) {
      const score = similarity(patch, image, left, top);
      const rank = score - cost * Math.hypot(left - x, top - y);
      if (score > 0 && rank > best.rank) best = { x: left, y: top, score, rank };
    }
  }
  return best;
}

// Tìm trong cả một vùng, trả về vài chỗ giống nhất cách xa nhau.
export function findAnywhere(patch, image, { fromX = 0, toX = Infinity, fromY, toY }, count) {
  const found = [];
  for (let y = Math.max(0, fromY); y <= Math.min(image.height - patch.height, toY); y += 1) {
    for (let x = Math.max(0, fromX); x <= Math.min(image.width - patch.width, toX); x += 1) {
      const score = similarity(patch, image, x, y, 0.6);
      if (score < 0.6) continue;
      const near = found.find((spot) => Math.abs(spot.x - x) < 4 && Math.abs(spot.y - y) < 4);
      if (near) {
        if (score > near.score) Object.assign(near, { x, y, score });
      } else {
        found.push({ x, y, score });
        if (found.length > count * 4) found.sort((a, b) => b.score - a.score).length = count * 2;
      }
    }
  }
  return found.sort((a, b) => b.score - a.score).slice(0, count);
}

// ----- Màu -----

export const hex = (color) => `#${color.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('')}`;

// Khoảng cách màu theo cảm nhận của mắt (CIE76). Dưới 3 thì gần như không phân biệt được.
export function colorGap(a, b) {
  const [p, q] = [labOf(a), labOf(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
function labOf(color) {
  const [r, g, b] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089].map((value) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function clamp(rect, image) {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  return { x, y, width: Math.min(image.width, Math.round(rect.x + rect.width)) - x, height: Math.min(image.height, Math.round(rect.y + rect.height)) - y };
}

// Màu chiếm nhiều diện tích nhất, thường là màu nền. share: tỉ lệ diện tích của màu đó.
// accept(i): chỉ tính những điểm được chọn, i là vị trí của điểm trong ảnh.
export function mainColor(image, area, accept = () => true) {
  const { x, y, width, height } = clamp(area, image);
  if (width < 1 || height < 1) return null;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 6000)));
  const bins = new Map();
  let total = 0;
  for (let row = y; row < y + height; row += step) {
    for (let column = x; column < x + width; column += step) {
      if (!accept(row * image.width + column)) continue;
      const i = (row * image.width + column) * 4;
      const [r, g, b] = [image.data[i], image.data[i + 1], image.data[i + 2]];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const bin = bins.get(key) ?? bins.set(key, { count: 0, r: 0, g: 0, b: 0 }).get(key);
      bin.count += 1;
      bin.r += r;
      bin.g += g;
      bin.b += b;
      total += 1;
    }
  }
  if (!total) return null;
  const top = [...bins.values()].reduce((best, bin) => (bin.count > best.count ? bin : best));
  const color = [top.r / top.count, top.g / top.count, top.b / top.count];
  // Ảnh JPG làm một màu bị chia sang các ngăn sát nhau, nên cộng cả những ngăn có màu gần giống.
  let near = 0;
  for (const bin of bins.values()) if (Math.hypot(bin.r / bin.count - color[0], bin.g / bin.count - color[1], bin.b / bin.count - color[2]) < 14) near += bin.count;
  return { color, share: near / total };
}

// Phần diện tích có đúng màu này.
export function shareOf(image, area, color) {
  let hits = 0;
  let total = 0;
  mainColor(image, area, (i) => {
    total += 1;
    if (Math.abs(image.data[i * 4] - color[0]) + Math.abs(image.data[i * 4 + 1] - color[1]) + Math.abs(image.data[i * 4 + 2] - color[2]) <= 9) hits += 1;
    return false;
  });
  return total ? hits / total : 0;
}

// Màu trung bình của những điểm khác nền nhất, tức là lõi của nét chữ.
export function inkColor(image, area, background) {
  const { x, y, width, height } = clamp(area, image);
  const points = [];
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      const i = (row * image.width + column) * 4;
      const color = [image.data[i], image.data[i + 1], image.data[i + 2]];
      const gap = Math.hypot(color[0] - background[0], color[1] - background[1], color[2] - background[2]);
      if (gap > 20) points.push({ color, gap });
    }
  }
  if (points.length < 12) return null;
  points.sort((a, b) => b.gap - a.gap);
  const core = points.slice(0, Math.max(6, Math.ceil(points.length * 0.15)));
  return [0, 1, 2].map((channel) => core.reduce((sum, point) => sum + point.color[channel], 0) / core.length);
}

// ----- Cạnh của khung -----

// Tìm cạnh thẳng gần vị trí cho trước. Trả về các cạnh { at, sign }, at tính bằng px so với vị trí đó.
// sign: 1 nếu sáng lên, -1 nếu tối đi, 0 nếu là đường viền mảnh nên có cả hai.
// side: 'left' | 'right' | 'top' | 'bottom'. Chỉ xét phần giữa cạnh, vì góc có thể bo tròn.
export function findEdges(image, rect, side, radius, minStep) {
  const vertical = side === 'left' || side === 'right';
  const base = Math.round({ left: rect.x, right: rect.x + rect.width, top: rect.y, bottom: rect.y + rect.height }[side]);
  const start = vertical ? rect.y : rect.x;
  const length = vertical ? rect.height : rect.width;
  const limit = vertical ? image.width : image.height;
  const across = vertical ? image.height : image.width;
  const spots = [];
  const count = Math.min(60, Math.max(5, Math.floor(length * 0.4)));
  for (let i = 0; i < count; i += 1) {
    const at = Math.round(start + length * (0.3 + (0.4 * (i + 0.5)) / count));
    if (at >= 0 && at < across) spots.push(at);
  }
  if (spots.length < 3) return [];
  const pixel = (along, at) => (vertical ? at * image.width + along : along * image.width + at) * 4;
  const edges = [];
  let current = null;
  for (let t = -radius; t <= radius; t += 1) {
    const [before, after] = [base + t - 1, base + t + 1]; // cách nhau 2px, để cạnh bị nhòe một chút vẫn thấy rõ
    let hits = 0;
    let sign = 0;
    if (before >= 0 && after < limit) {
      for (const at of spots) {
        const [i, j] = [pixel(before, at), pixel(after, at)];
        const steps = [0, 1, 2].map((channel) => image.data[j + channel] - image.data[i + channel]);
        if (Math.max(...steps.map(Math.abs)) >= minStep) hits += 1;
        const total = steps[0] + steps[1] + steps[2];
        if (Math.abs(total) >= minStep) sign += Math.sign(total);
      }
    }
    if (hits >= spots.length * 0.75) {
      if (current) current.to = t;
      else edges.push((current = { from: t, to: t, up: 0, down: 0 }));
      if (sign > 0) current.up += sign;
      else current.down -= sign;
    } else current = null;
  }
  return edges.filter(({ from, to }) => to - from <= 6).map(({ from, to, up, down }) => ({ at: (from + to) / 2, sign: up > 4 * down ? 1 : down > 4 * up ? -1 : 0 }));
}

// Độ chênh màu lớn nhất ngay tại cạnh, để biết cạnh trên trang đậm hay nhạt.
export function edgeStep(image, rect, side) {
  for (const minStep of [60, 30, 15, 8, 5]) {
    const edge = findEdges(image, rect, side, 2, minStep).sort((a, b) => Math.abs(a.at) - Math.abs(b.at))[0];
    if (edge) return { ...edge, step: minStep };
  }
  return null;
}

// ----- Ô có nét vẽ -----

export const CELL = 8;

// Lưới ô 8x8 px, đánh dấu ô nào có chữ hoặc hình.
export function busyCells(gray) {
  const columns = Math.ceil(gray.width / CELL);
  const rows = Math.ceil(gray.height / CELL);
  const cells = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let [low, high] = [255, 0];
      for (let y = row * CELL; y < Math.min(gray.height, (row + 1) * CELL); y += 1) {
        for (let x = column * CELL; x < Math.min(gray.width, (column + 1) * CELL); x += 1) {
          const value = gray.values[y * gray.width + x];
          if (value < low) low = value;
          if (value > high) high = value;
        }
      }
      cells[row * columns + column] = high - low >= 28 ? 1 : 0;
    }
  }
  return { columns, rows, cells };
}
