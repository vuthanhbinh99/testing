// So ảnh chụp trang với ảnh thiết kế, theo từng phần tử thay vì từng điểm ảnh.
//
// Phần mềm thiết kế và trình duyệt vẽ chữ hơi khác nhau, nên so từng điểm ảnh sẽ báo lỗi khắp nơi.
// Ở đây tool lấy từng dòng chữ, nút, khung trên trang, tìm nó trong ảnh thiết kế, rồi mới so vị trí, cỡ và màu.
// Nội dung khác nhau (tên sản phẩm, ảnh minh họa) thường do dữ liệu thật khác dữ liệu mẫu nên chỉ là cảnh báo.

import { busyCells, CELL, clamp, colorGap, cut, edgeStep, findAnywhere, findEdges, findNear, grayLevels, hex, inkColor, mainColor, shareOf } from './pixels.js';

const NEAR = 40; // px, tìm quanh vị trí dự kiến trước
const EDGE_REACH = 60; // px, cạnh của khung được tìm xa hơn vì khung hay cao thêm theo nội dung
const FAR = 1500; // px, không thấy ở gần thì tìm lên xuống trong khoảng này
const GOOD = 0.75; // giống từ mức này thì coi là cùng một phần tử
const SURE = 0.88; // tìm ở xa dễ nhầm hơn nên phải giống hơn
const LIKELY = 0.62; // vẫn ở gần chỗ cũ, chỉ khác khoảng cách chữ chút ít
const CLEARLY = 0.12; // chỗ ở xa phải giống hơn chỗ ở gần ít nhất chừng này
const SEGMENT = 140; // px, chữ dài hơn thì so từng đầu, để sai khác nhỏ về khoảng cách chữ không cộng dồn
// Tìm ở xa và tìm theo cỡ chữ khác đều tốn thời gian, nên thôi tìm sau chừng này lần không thấy.
const MAX_FAR = 30;
const MAX_SCALED = 40;
const FILL_GAP = 2.5; // độ lệch màu nền được bỏ qua, mắt thường khó thấy
const INK_GAP = 14; // màu chữ khó đo chính xác hơn vì nét chữ mảnh
const MIN_INK_WIDTH = 28; // px, chữ ngắn hơn thì quá ít nét để đo màu
const MISSING_SHOWN = 5;
const MAX_LAYERS = 12; // nhiều màu hơn nữa thì là ảnh hoặc dải màu
const NAMES_SHOWN = 4;

// page, design: { width, height, data }. parts: danh sách phần tử trên trang, theo thứ tự xuất hiện.
// Trả về [{ severity, message, pageRects, designRects }].
// lossy: ảnh thiết kế là JPG, màu bị nén nên không còn chính xác, nhất là màu chữ.
export function compareDesign({ page, design, parts, ignoredAreas = [], background = null, tolerance, lossy = false }) {
  const [pageGray, designGray] = [grayLevels(page), grayLevels(design)];
  // Phần tử mà theo độ lệch hiện tại sẽ nằm ngoài ảnh thiết kế thì không so được.
  const outside = new Set();
  const isOutside = ({ rect }, offset) => rect.y + rect.height + offset.y > design.height + NEAR || rect.y + rect.height > page.height;
  const finder = createFinder(pageGray, designGray);

  // ----- Chữ và ảnh: tìm trong bản thiết kế -----

  let last = { x: 0, y: 0 };
  for (const part of parts.filter(({ kind }) => kind !== 'frame')) {
    if (isOutside(part, last)) {
      outside.add(part);
      continue;
    }
    part.match = finder.locate(part, last);
    if (part.match && Math.abs(part.match.offset.y) < FAR) last = part.match.offset;
  }
  // Chữ vừa đổi cỡ vừa dời xa thì phải biết các phần tử xung quanh dời bao nhiêu mới tìm ra.
  const found = parts.filter((part) => part.match);
  const texts = parts.filter((part) => part.kind === 'text' && !outside.has(part));
  for (const part of texts.filter(({ match }) => match === null)) part.match = finder.retry(part, nearbyOffsets(found, part.rect));
  const readable = texts.filter((part) => part.match !== undefined);
  const matched = readable.filter((part) => part.match);
  const issues = [];
  if (readable.length >= 6 && matched.length < readable.length / 2) {
    const share = Math.round((1 - matched.length / readable.length) * 100);
    issues.push({ severity: 'error', message: `${share}% số dòng chữ trên trang không khớp với thiết kế, nên không so được chi tiết. Có thể ảnh này của trang khác, của cỡ màn hình khác, hoặc trang dùng phông chữ khác.` });
    return issues;
  }

  // ----- Khung, nút, ô nhập: đo bốn cạnh -----

  const offsetNear = createOffsets(parts.filter((part) => part.match));
  for (const part of parts) if (part.kind === 'frame' && isOutside(part, offsetNear(part.rect))) outside.add(part);
  const inDesign = parts.filter((part) => !outside.has(part));
  const frames = uniqueFrames(inDesign.filter((part) => part.kind === 'frame' || (part.kind === 'picture' && !part.match)));
  for (const frame of frames) {
    frame.texts = readable.filter((text) => isInside(text.rect, frame.rect));
    frame.inner = frame.texts.find((text) => text.match);
    frame.guess = frame.inner?.match.offset ?? offsetNear(frame.rect);
    // Khung có thể dời theo chữ bên trong, theo phần tử gần đó, hoặc vẫn ở chỗ cũ. Chọn cách khớp được nhiều cạnh nhất.
    const guesses = distinct([frame.guess, ...nearbyOffsets(found, frame.rect), { x: 0, y: 0 }]);
    const [best, ...others] = guesses.map((guess) => ({ guess, ...measureEdges(page, design, frame.rect, guess) })).sort((a, b) => b.fits - a.fits);
    // Khung đổi cỡ thì có cạnh dời xa, có khi chỉ cách khác mới tìm thấy.
    for (const side of Object.keys(best.edges)) best.edges[side] ??= others.map(({ edges }) => edges[side]).find(isNumber) ?? best.edges[side];
    Object.assign(frame, best);
    frame.isUnknown = frame.fits < 3 && (frame.texts.length ? !frame.inner : looksDifferent(page, design, frame, tolerance));
    frame.change = changeOf(frame, tolerance);
  }

  const back = background && pageBackground({ page, design, background, frames });
  issues.push(...positionIssues(inDesign, frames, tolerance), ...sizeIssues(matched, frames, tolerance), ...colorIssues({ page, design, background, back, texts: matched, frames, lossy }));
  issues.push(...leftoverIssues({ page, design, pageGray: pageGray[0], designGray: designGray[0], parts: inDesign, readable, frames, ignoredAreas, offsetNear, background, back }));

  const extra = page.height - design.height;
  if (extra > Math.max(tolerance, 40) && outside.size) {
    issues.push({ severity: 'warning', message: `Trang dài hơn ảnh thiết kế ${Math.round(extra)}px. Phần dư ở cuối trang không so được.` });
  }
  return issues;
}

// ----- Tìm một phần tử trong ảnh thiết kế -----

function createFinder(pageGray, designGray) {
  let farLeft = MAX_FAR;
  let scaledLeft = MAX_SCALED;

  const refine = (patch, spot, reach = 2) => findNear(patch, designGray[0], Math.round(spot.x), Math.round(spot.y), reach, reach, 0);

  // Tìm quanh vị trí dự kiến: thử ngay tại chỗ, rồi tìm rộng hơn trên ảnh thu nhỏ một nửa.
  function near(rect, guesses) {
    const patch = cut(pageGray[0], rect);
    if (!patch) return null;
    let best = { score: 0 };
    for (const guess of guesses) {
      const spot = refine(patch, { x: patch.left + guess.x, y: patch.top + guess.y });
      if (spot.score > best.score) best = spot;
      if (spot.score >= 0.92) break;
    }
    if (best.score < 0.92) {
      const small = cut(pageGray[1], { x: patch.left / 2, y: patch.top / 2, width: patch.width / 2, height: patch.height / 2 });
      for (const guess of small ? guesses : []) {
        const coarse = findNear(small, designGray[1], small.left + Math.round(guess.x / 2), small.top + Math.round(guess.y / 2), NEAR / 2);
        if (coarse.score < 0.5) continue;
        const spot = refine(patch, { x: patch.left + (coarse.x - small.left) * 2, y: patch.top + (coarse.y - small.top) * 2 });
        if (spot.score > best.score + 0.02) best = spot;
      }
    }
    return { patch, ...best, offset: { x: best.x - patch.left, y: best.y - patch.top } };
  }

  // Chữ dài: tìm riêng đầu và cuối dòng. Cả hai cùng thấy thì vẫn là dòng chữ đó, chỉ dài ngắn khác nhau chút ít.
  function bothEnds(rect, guesses) {
    const start = near({ ...rect, width: SEGMENT }, guesses);
    if (!start || start.score < GOOD) return null;
    const end = near({ ...rect, x: rect.x + rect.width - SEGMENT, width: SEGMENT }, [start.offset]);
    if (!end || end.score < GOOD || Math.abs(end.offset.y - start.offset.y) > 3) return null;
    const scale = 1 + (end.offset.x - start.offset.x) / (rect.width - SEGMENT);
    return Math.abs(scale - 1) < 0.045 ? { ...placed(rect, scale, start.offset), scale: 1, score: Math.min(start.score, end.score) } : null;
  }

  // Cùng nội dung nhưng khác cỡ chữ: phóng to, thu nhỏ mẩu ảnh rồi tìm lại.
  function scaled(rect, guess) {
    if (scaledLeft <= 0) return null;
    const part = { ...rect, width: Math.min(rect.width, SEGMENT) };
    const attempt = (scale, reachX, reachY, from) => {
      const patch = cut(pageGray[0], part, scale);
      if (!patch) return { score: 0 };
      return { ...findNear(patch, designGray[0], from.x, from.y, reachX, reachY, 0), scale };
    };
    let best = { score: 0 };
    const half = { x: rect.x / 2, y: rect.y / 2, width: part.width / 2, height: rect.height / 2 };
    for (let scale = 0.64; scale <= 1.6; scale *= 1.03) {
      if (Math.abs(scale - 1) < 0.04) continue;
      const patch = cut(pageGray[1], half, scale);
      if (!patch) continue;
      // Chữ căn giữa hoặc căn phải thì mép trái dịch đi theo cỡ chữ.
      const reach = 10 + Math.ceil((Math.abs(1 - scale) * rect.width) / 2);
      const spot = findNear(patch, designGray[1], Math.round((rect.x + guess.x) / 2), Math.round((rect.y + guess.y) / 2), Math.min(reach, 60), 14, 0);
      if (spot.score > best.score) best = { ...spot, scale };
    }
    if (best.score < 0.6) return null;
    let fine = { score: 0 };
    for (const factor of [0.985, 1, 1.015]) {
      const spot = attempt(best.scale * factor, 3, 3, { x: best.x * 2, y: best.y * 2 });
      if (spot.score > fine.score) fine = spot;
    }
    if (fine.score < 0.8) return null;
    return { ...placed(rect, fine.scale, { x: fine.x - Math.round(rect.x), y: fine.y - Math.round(rect.y) }), scale: fine.scale, score: fine.score };
  }

  // atLeast: mức giống tối thiểu, vì chỗ ở gần cũng đã hơi giống.
  function far(rect, guess, atLeast) {
    const { x, y, height } = rect;
    const width = Math.min(rect.width, SEGMENT);
    const patch = cut(pageGray[0], { x, y, width, height });
    if (farLeft <= 0 || !patch || width < 40) return null;
    // Phần tử thường dời theo chiều dọc hoặc chiều ngang, nên tìm kỹ cùng cột và cùng hàng trước, rồi mới tìm nhanh khắp nơi.
    const everywhere = { fromX: 0, toX: Infinity };
    const reach = NEAR / 2;
    const plans = [
      [1, GOOD, (left, top) => ({ fromX: left - reach, toX: left + reach, fromY: top - FAR / 2, toY: top + FAR / 2 })],
      [1, GOOD, (left, top) => ({ ...everywhere, fromY: top - reach, toY: top + reach })],
      [2, SURE, (left, top) => ({ ...everywhere, fromY: top - FAR / 4, toY: top + FAR / 4 })],
    ];
    for (const [level, needed, areaAround] of plans) {
      const shrink = 2 ** level;
      const small = cut(pageGray[level], { x: x / shrink, y: y / shrink, width: width / shrink, height: height / shrink });
      if (!small) continue;
      const area = areaAround(small.left + Math.round(guess.x / shrink), small.top + Math.round(guess.y / shrink));
      const spots = findAnywhere(small, designGray[level], area, 6)
        .map((spot) => refine(patch, { x: patch.left + (spot.x - small.left) * shrink, y: patch.top + (spot.y - small.top) * shrink }, shrink + 1))
        .filter((spot) => spot.score >= Math.max(needed, atLeast));
      if (!spots.length) continue;
      // Các nút giống nhau trong danh sách chỉ hơn kém nhau chút ít, nên chọn cái gần nhất.
      const top = Math.max(...spots.map((spot) => spot.score));
      const distance = (spot) => Math.hypot(spot.x - patch.left - guess.x, spot.y - patch.top - guess.y);
      const best = spots.filter((spot) => spot.score >= top - 0.1).sort((a, b) => distance(a) - distance(b))[0];
      return { offset: { x: best.x - patch.left, y: best.y - patch.top }, scale: 1, score: best.score };
    }
    return null;
  }

  return {
    retry({ rect }, guesses) {
      for (const guess of guesses) {
        const direct = near(rect, [guess]);
        if (direct?.score >= GOOD) return { offset: direct.offset, scale: 1, score: direct.score };
        const resized = scaled(rect, guess);
        if (resized) return resized;
      }
      return null;
    },
    // undefined: không có nét nào để so. null: không thấy trong thiết kế.
    locate({ kind, rect }, last) {
      if (rect.width < 12 || rect.height < 6) return undefined;
      const guesses = last.x || last.y ? [last, { x: 0, y: 0 }] : [last];
      const direct = near(rect, guesses);
      if (!direct) return undefined;
      if (direct.score >= GOOD) return { offset: direct.offset, scale: 1, score: direct.score };
      const ends = kind === 'text' && rect.width > SEGMENT * 1.25 ? bothEnds(rect, guesses) : null;
      if (ends) return ends;
      const here = direct.score >= LIKELY && kind === 'text' ? { offset: direct.offset, scale: 1, score: direct.score } : null;
      const moved = far(rect, last, direct.score + CLEARLY);
      if (!moved) farLeft -= 1;
      if (moved || kind !== 'text') return moved;
      const resized = scaled(rect, last);
      if (!resized) scaledLeft -= 1;
      return resized && resized.score >= direct.score + CLEARLY / 2 ? resized : here;
    },
  };
}

// Phần tử đổi kích thước vẫn được coi là đúng chỗ nếu khớp mép trái, chính giữa hoặc mép phải.
// at: khung thật trong thiết kế.
function placed(rect, scale, { x, y }) {
  const { width, height } = rect;
  const growth = (scale - 1) * width;
  const xs = [x, x + growth / 2, x + growth];
  const offset = { x: Math.round(xs.reduce((best, value) => (Math.abs(value) < Math.abs(best) ? value : best))), y: Math.round(y + ((scale - 1) * height) / 2) };
  return { offset, at: { x: rect.x + x, y: rect.y + y, width: width * scale, height: height * scale } };
}

const isInside = (inner, outer) => inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1;

// Độ lệch của phần tử đã tìm thấy ở gần nhất, để đoán vị trí của phần tử chưa biết.
function createOffsets(matched) {
  return (rect, inDesign = false) => {
    let best = { x: 0, y: 0 };
    let bestGap = Infinity;
    for (const { rect: other, match } of matched) {
      const [x, y] = inDesign ? [other.x + match.offset.x, other.y + match.offset.y] : [other.x, other.y];
      const gapX = Math.max(0, x - rect.x - rect.width, rect.x - x - other.width);
      const gapY = Math.max(0, y - rect.y - rect.height, rect.y - y - other.height);
      const gap = Math.hypot(gapX, gapY * 2); // cùng hàng thì thường lệch giống nhau
      if (gap < bestGap) [best, bestGap] = [match.offset, gap];
    }
    return best;
  };
}

const distinct = (offsets) => offsets.filter((a, index) => offsets.findIndex((b) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2) === index);

// Vài độ lệch khác nhau của những phần tử gần nhất ở phía trên và phía dưới.
function nearbyOffsets(matched, rect) {
  const middle = rect.y + rect.height / 2;
  const gap = ({ rect: other }) => Math.abs(other.y + other.height / 2 - middle);
  const sorted = [...matched].sort((a, b) => gap(a) - gap(b));
  const above = sorted.find(({ rect: other }) => other.y + other.height / 2 < middle);
  const below = sorted.find(({ rect: other }) => other.y + other.height / 2 > middle);
  return distinct([above, below].filter(Boolean).map(({ match }) => match.offset));
}

// ----- Khung -----

function uniqueFrames(frames) {
  const kept = [];
  for (const frame of frames) {
    const { x, y, width, height } = frame.rect;
    if (width < 16 || height < 12) continue;
    if (!kept.some(({ rect }) => Math.abs(rect.x - x) < 2 && Math.abs(rect.y - y) < 2 && Math.abs(rect.width - width) < 3 && Math.abs(rect.height - height) < 3)) kept.push(frame);
  }
  return kept;
}

// Màu của dải mỏng sát bên trong một cạnh. at: vị trí cạnh so với cạnh của rect.
function insideColor(image, { x, y, width, height }, side, at) {
  const vertical = side === 'left' || side === 'right';
  const inward = side === 'left' || side === 'top' ? at + 3 : at - 7;
  const from = { left: x, right: x + width, top: y, bottom: y + height }[side] + inward;
  const strip = vertical ? { x: from, y: y + height * 0.3, width: 4, height: height * 0.4 } : { x: x + width * 0.3, y: from, width: width * 0.4, height: 4 };
  return mainColor(image, strip)?.color ?? [0, 0, 0];
}

// Mỗi cạnh: undefined nếu trên trang không thấy rõ cạnh này, null nếu thiết kế không có, số nếu có (đã tính cả độ lệch dự kiến).
function measureEdges(page, design, rect, guess) {
  const moved = { ...rect, x: rect.x + guess.x, y: rect.y + guess.y };
  let fits = 0;
  const edges = Object.fromEntries(['left', 'right', 'top', 'bottom'].map((side) => {
    const own = edgeStep(page, rect, side);
    if (!own) return [side, undefined];
    // Khung có thể dời theo chữ bên trong, hoặc vẫn đứng yên như trên trang.
    const along = side === 'left' || side === 'right' ? guess.x : guess.y;
    // Bên trong cạnh phải là màu của khung, nếu không thì đó là cạnh của khung bên cạnh.
    const color = insideColor(page, rect, side, own.at);
    const isOther = (edge) => colorGap(insideColor(design, moved, side, edge.at), color) > 10;
    const cost = (edge) => Math.min(Math.abs(edge.at - own.at), Math.abs(edge.at - own.at + along) + 1) + (edge.sign === own.sign ? 0 : edge.sign * own.sign ? 15 : 8) + (isOther(edge) ? 25 : 0);
    const edges = findEdges(design, moved, side, EDGE_REACH, Math.max(5, own.step / 2));
    const expected = edges.filter((edge) => Math.abs(edge.at - own.at) <= 3 && edge.sign * own.sign !== -1);
    if (expected.length) fits += 1;
    const edge = (expected.length ? expected : edges).sort((a, b) => cost(a) - cost(b))[0];
    return [side, edge ? edge.at - own.at + along : null];
  }));
  return { edges, fits };
}

// Khung không có chữ, vừa sai chỗ hoặc sai cỡ vừa khác màu nền, thì cạnh vừa tìm được là của khung khác.
function looksDifferent(page, design, frame, tolerance) {
  const sides = Object.values(frame.edges);
  if (!sides.some((side) => side === null || Math.abs(side) > tolerance)) return false;
  const [own, wanted] = [mainColor(page, inset(frame.rect)), mainColor(design, inset(designRectOf(frame)))];
  return !own || !wanted || colorGap(own.color, wanted.color) > FILL_GAP;
}

const inset = ({ x, y, width, height }) => ({ x: x + 3, y: y + 3, width: width - 6, height: height - 6 });
const isNumber = (value) => typeof value === 'number';
const isNear = (value, tolerance) => !isNumber(value) || Math.abs(value) <= tolerance;
const designRectOf = ({ rect, match, edges, guess }) => {
  if (match) return match.at ?? { ...rect, x: rect.x + match.offset.x, y: rect.y + match.offset.y };
  const start = { x: isNumber(edges?.left) ? edges.left : guess?.x ?? 0, y: isNumber(edges?.top) ? edges.top : guess?.y ?? 0 };
  const width = edges && isNumber(edges.left) && isNumber(edges.right) ? rect.width + edges.right - edges.left : rect.width;
  const height = edges && isNumber(edges.top) && isNumber(edges.bottom) ? rect.height + edges.bottom - edges.top : rect.height;
  return { x: rect.x + start.x, y: rect.y + start.y, width, height };
};
const issueOf = (severity, message, parts) => ({ severity, message, pageRects: parts.map((part) => part.rect), designRects: parts.map(designRectOf) });

// ----- Lệch vị trí -----

function positionIssues(parts, frames, tolerance) {
  // Khung có chữ bên trong thì vị trí đã được tính theo chữ.
  const items = parts.flatMap((part) => {
    // Lệch trong mức cho phép thì coi như không lệch, để gộp được các phần tử có chung nguyên nhân.
    const settled = (value) => (Math.abs(value) <= tolerance ? 0 : value);
    if (part.match) return [{ part, x: settled(part.match.offset.x), y: settled(part.match.offset.y) }];
    if (!frames.includes(part) || part.texts.length || part.isUnknown) return [];
    const { left, right, top, bottom } = part.edges;
    const x = isNumber(left) ? left : right;
    const y = isNumber(top) ? top : bottom;
    return isNumber(x) && isNumber(y) ? [{ part, x: settled(x), y: settled(y) }] : [];
  });
  const isOff = ({ part, x, y }) => {
    const button = frames.find((frame) => frame.change && frame.texts.length === 1 && frame.texts[0] === part);
    if (button && isNear(button.edges.left, tolerance) && isNear(button.edges.top, tolerance)) return Math.abs(x) > Math.abs(button.change.wider) + 2 || Math.abs(y) > Math.abs(button.change.taller) + 2;
    return Math.abs(x) > tolerance || Math.abs(y) > tolerance;
  };

  // Các phần tử đứng liền nhau và lệch như nhau thường có chung một nguyên nhân, nên gộp lại.
  let groups = [];
  for (const item of items) {
    const group = groups.at(-1);
    const tail = group?.items.at(-1);
    if (tail && Math.abs(tail.x - item.x) <= 2 && Math.abs(tail.y - item.y) <= 2 && isOff(tail) === isOff(item)) group.items.push(item);
    else groups.push({ items: [item] });
  }
  groups = groups.filter(({ items: [first] }) => isOff(first));
  const merged = [];
  for (const { items: own } of groups) {
    const [first] = own;
    const same = merged.find((group) => !group.growing && Math.abs(group.items[0].x - first.x) <= 2 && Math.abs(group.items[0].y - first.y) <= 2);
    const previous = merged.at(-1);
    const tail = previous?.items.at(-1);
    const grows = tail && Math.abs(tail.x - first.x) <= 2 && Math.sign(tail.y) === Math.sign(first.y) && Math.abs(first.y) > Math.abs(tail.y);
    if (same) same.items.push(...own);
    else if (grows) Object.assign(previous, { growing: true, items: [...previous.items, ...own] });
    else merged.push({ items: [...own] });
  }

  return merged.map(({ items: own, growing }) => {
    const [first] = own;
    const end = own.at(-1);
    const where = [];
    // Độ lệch là vị trí trong thiết kế trừ vị trí trên trang, nên số âm nghĩa là trang nằm thấp hơn hoặc lệch phải.
    if (Math.abs(first.y) > tolerance || growing) {
      const range = growing && Math.abs(end.y) - Math.abs(first.y) > 2 ? `từ ${Math.abs(first.y)}px đến ${Math.abs(end.y)}px, càng xuống càng lệch` : `${Math.round(Math.abs(first.y))}px`;
      where.push(`${end.y < 0 ? 'thấp' : 'cao'} hơn thiết kế ${range}`);
    }
    if (Math.abs(first.x) > tolerance) where.push(`lệch sang ${first.x < 0 ? 'phải' : 'trái'} ${Math.round(Math.abs(first.x))}px`);
    const named = own.find(({ part }) => part.name.includes('"')) ?? first;
    const subject = own.length > 1 ? `${own.length} phần tử, bắt đầu từ ${named.part.name},` : capital(first.part.name);
    return issueOf('error', `${subject} nằm ${where.join(' và ')}.`, own.length > 1 ? [spread(own.map(({ part }) => part))] : [first.part]);
  });
}

// Khung bao quanh cả nhóm phần tử.
function spread(parts) {
  const [first] = parts;
  const around = (rects) => {
    const x = Math.min(...rects.map((rect) => rect.x));
    const y = Math.min(...rects.map((rect) => rect.y));
    return { x, y, width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x, height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y };
  };
  const rect = around(parts.map((part) => part.rect));
  const target = around(parts.map(designRectOf));
  return { ...first, rect, match: { at: target } };
}

const capital = (text) => text[0].toUpperCase() + text.slice(1);

// ----- Khác cỡ -----

function sizeIssues(texts, frames, tolerance) {
  const issues = [];
  const bySize = new Map();
  // Chữ dài cho kết quả đo chính xác hơn, nên xét trước rồi gộp chữ ngắn vào.
  for (const part of [...texts].sort((a, b) => b.rect.width - a.rect.width)) {
    const wanted = Math.round(part.fontSize * part.match.scale);
    if (Math.abs(part.match.scale - 1) < 0.045 || Math.abs(wanted - part.fontSize) < 0.8) continue;
    const close = [wanted, wanted - 1, wanted + 1].find((size) => bySize.has(`${part.fontSize}|${size}`)) ?? wanted;
    const key = `${part.fontSize}|${close}`;
    bySize.set(key, [...(bySize.get(key) ?? []), part]);
  }
  for (const [key, parts] of bySize) {
    const [size, wanted] = key.split('|');
    issues.push(issueOf('error', `Cỡ chữ là ${size}px, thiết kế khoảng ${wanted}px: ${namesOf(parts)}.`, parts.slice(0, NAMES_SHOWN)));
  }

  const bySides = new Map();
  for (const frame of frames.filter((item) => item.change)) {
    const { wider, taller } = frame.change;
    // Khung cha rộng hơn thì khung con thường cũng rộng hơn đúng bằng ấy, chỉ báo khung ngoài cùng.
    if (frames.some((other) => other !== frame && other.change && isInside(frame.rect, other.rect) && Math.abs(other.change.wider - wider) <= 2 && Math.abs(other.change.taller - taller) <= 2)) continue;
    const { width, height } = frame.rect;
    const text = [
      Math.abs(wider) > tolerance ? `rộng ${Math.round(width)}px, thiết kế khoảng ${Math.round(width + wider)}px` : '',
      Math.abs(taller) > tolerance ? `cao ${Math.round(height)}px, thiết kế khoảng ${Math.round(height + taller)}px` : '',
    ].filter(Boolean).join('; ');
    bySides.set(text, [...(bySides.get(text) ?? []), frame]);
  }
  for (const [text, own] of bySides) {
    issues.push(issueOf('error', own.length > 1 ? `${own.length} khung ${text}: ${namesOf(own)}.` : `${capital(own[0].name)} ${text}.`, own.slice(0, NAMES_SHOWN)));
  }
  return issues;
}

// Kích thước trong thiết kế trừ kích thước trên trang, hoặc null nếu không khác hay không đo được.
function changeOf({ rect, edges: { left, right, top, bottom }, isUnknown }, tolerance) {
  if (isUnknown) return null;
  const between = (start, end, size) => {
    const change = isNumber(start) && isNumber(end) ? Math.round(end - start) : 0;
    return Math.abs(change) > tolerance && size + change > size / 3 ? change : 0;
  };
  const wider = between(left, right, rect.width);
  const taller = between(top, bottom, rect.height);
  return wider || taller ? { wider, taller } : null;
}

const namesOf = (parts) => `${[...new Set(parts.map((part) => part.name))].slice(0, NAMES_SHOWN).join(', ')}${parts.length > NAMES_SHOWN ? ` và ${parts.length - NAMES_SHOWN} chỗ khác` : ''}`;

// ----- Khác màu -----

// Nền trang: xem ở hai mép, nơi trang để lộ màu nền, thì thiết kế có màu gì. Không xem ở giữa trang vì ở đó có thể là nền của
// một khu vực mà trang làm thiếu. color: màu nền trang trong thiết kế.
function pageBackground({ page, design, background, frames }) {
  // Khung có nền riêng thì xét sau, kể cả khi trùng màu với nền trang.
  const framed = new Uint8Array(page.width * page.height);
  for (const { rect } of frames) {
    const { x, y, width, height } = clamp(rect, page);
    for (let row = y; row < y + height; row += 1) framed.fill(1, row * page.width + x, row * page.width + x + width);
  }
  const isBare = (i) => !framed[i] && Math.abs(page.data[i * 4] - background[0]) + Math.abs(page.data[i * 4 + 1] - background[1]) + Math.abs(page.data[i * 4 + 2] - background[2]) <= 3;
  const edges = [0, page.width - CELL].map((x) => mainColor(design, { x, y: 0, width: CELL, height: Math.min(page.height, design.height) }, isBare));
  const isWrong = edges.every((edge) => edge?.share > 0.5 && colorGap(background, edge.color) > FILL_GAP);
  return { isWrong, color: isWrong ? edges[0].color : background };
}

// Khu vực có màu nền riêng trong thiết kế, còn trang chỉ để lộ nền trang.
function missingPanels({ page, design, background, back, frames, columns, rows, offsetNear }) {
  const known = frames.filter((frame) => !frame.isUnknown).map(designRectOf);
  const colorAt = (image, x, y) => {
    const points = [1, 4, 6].flatMap((dy) => [1, 4, 6].map((dx) => [x + dx, y + dy]));
    const colors = points.filter(([px, py]) => px >= 0 && py >= 0 && px < image.width && py < image.height).map(([px, py]) => image.data.subarray((py * image.width + px) * 4, (py * image.width + px) * 4 + 3));
    if (colors.length < 9) return null;
    const flat = [0, 1, 2].every((channel) => Math.max(...colors.map((color) => color[channel])) - Math.min(...colors.map((color) => color[channel])) <= 8);
    return flat ? [...colors[4]] : undefined;
  };
  const layers = []; // mỗi màu một lưới, để hai khu vực khác màu nằm cạnh nhau không bị gộp
  const mark = (cell, color) => {
    let layer = layers.find((item) => colorGap(item.color, color) < 4);
    if (!layer && layers.length < MAX_LAYERS) layers.push((layer = { color, cells: new Uint8Array(columns * rows) }));
    if (layer) layer.cells[cell] = 1;
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const area = { x: column * CELL, y: row * CELL, width: CELL, height: CELL };
      const wanted = colorAt(design, area.x, area.y);
      if (!wanted || colorGap(wanted, back.color) <= FILL_GAP || known.some((rect) => isInside(area, { x: rect.x - CELL, y: rect.y - CELL, width: rect.width + 2 * CELL, height: rect.height + 2 * CELL }))) continue;
      const offset = offsetNear(area, true);
      const own = colorAt(page, Math.round(area.x - offset.x), Math.round(area.y - offset.y)); // null: nằm ngoài trang
      if (own === null || (own && colorGap(own, background) <= FILL_GAP && colorGap(own, wanted) > FILL_GAP)) mark(row * columns + column, wanted);
    }
  }
  return layers.flatMap(({ color, cells }) =>
    clusters(cells, columns, rows)
      .filter((box) => box.count >= 12 && box.width >= 24 && box.height >= 16)
      .map((box) => ({ color, rect: { x: box.x, y: box.y, width: Math.min(box.width, design.width - box.x), height: Math.min(box.height, design.height - box.y) } })),
  );
}

function colorIssues({ page, design, background, back, texts, frames, lossy }) {
  const inkGap = lossy ? INK_GAP * 1.6 : INK_GAP;
  const found = new Map();
  const note = (kind, own, wanted, part) => {
    // Cùng một màu bị dùng sai ở nhiều nơi thì gộp thành một lỗi.
    const same = [...found.values()].find((entry) => entry.kind === kind && colorGap(entry.own, own) < 3 && colorGap(entry.wanted, wanted) < (kind === 'chữ' ? 12 : 4));
    if (same) same.parts.push(part);
    else found.set(found.size, { kind, own, wanted, parts: [part] });
  };

  if (back?.isWrong) note('nền', background, back.color, { name: 'nền trang', rect: { x: 0, y: 0, width: page.width, height: Math.min(page.height, design.height) } });
  for (const frame of frames) {
    if (frame.kind === 'picture' || frame.isUnknown) continue;
    const [area, target] = [inset(frame.rect), inset(designRectOf(frame))];
    const [own, wanted] = [mainColor(page, area), mainColor(design, target)];
    if (!own || !wanted || own.share < 0.45 || wanted.share < 0.45) continue; // ảnh nền hoặc dải màu
    // Khung chứa nhiều thứ thì màu chiếm chỗ nhiều nhất có thể là của ảnh bên trong. Chỉ báo khi màu này thật sự thay cho màu kia.
    if (shareOf(design, target, own.color) > 0.2 || shareOf(page, area, wanted.color) > 0.2) continue;
    if (colorGap(own.color, wanted.color) > FILL_GAP) note('nền', own.color, wanted.color, frame);
  }
  for (const part of texts) {
    if (!part.ink || part.rect.width < MIN_INK_WIDTH) continue;
    const target = designRectOf(part);
    const [own, wanted] = [mainColor(page, part.rect), mainColor(design, target)];
    // Ảnh JPG làm nền quanh chữ lấm tấm nhiều màu gần giống nhau, nên màu nền chiếm ít chỗ hơn.
    if (!own || !wanted || own.share < 0.4 || wanted.share < (lossy ? 0.2 : 0.4)) continue;
    const [ownInk, wantedInk] = [inkColor(page, part.rect, own.color), inkColor(design, target, wanted.color)];
    if (!ownInk || !wantedInk) continue;
    // Nét chữ mảnh bị pha với màu nền. Trên trang ta biết màu thật, nên suy ra được mức pha và tính ngược cho thiết kế.
    const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const strength = Math.min(1, Math.max(0.3, length(ownInk, own.color) / Math.max(1, length(part.ink, own.color))));
    const real = wantedInk.map((value, channel) => Math.min(255, Math.max(0, wanted.color[channel] + (value - wanted.color[channel]) / strength)));
    // So cả màu đo được ở hai bên: có biểu tượng nằm lẫn trong chữ thì cả hai cùng khác màu chữ khai báo.
    if (colorGap(part.ink, real) > inkGap && colorGap(ownInk, wantedInk) > inkGap * 0.7) note('chữ', part.ink, real, part);
  }
  return [...found.values()].map(({ kind, own, wanted, parts }) =>
    issueOf('error', `Màu ${kind} là ${hex(own)}, thiết kế ${kind === 'chữ' ? 'khoảng ' : ''}${hex(wanted)}: ${namesOf(parts)}.`, parts.slice(0, NAMES_SHOWN)));
}

// ----- Phần chỉ có ở một bên -----

function leftoverIssues({ page, design, pageGray, designGray, parts, readable, frames, ignoredAreas, offsetNear, background, back }) {
  const { columns, rows, cells } = busyCells(designGray);
  const cellsIn = function* (rect) {
    const { x, y, width, height } = clamp(rect, design);
    for (let row = Math.floor(y / CELL); row * CELL < y + height; row += 1) {
      for (let column = Math.floor(x / CELL); column * CELL < x + width; column += 1) yield row * columns + column;
    }
  };
  const cover = (rect, margin) => {
    for (const cell of cellsIn({ x: rect.x - margin, y: rect.y - margin, width: rect.width + 2 * margin, height: rect.height + 2 * margin })) cells[cell] = 0;
  };
  const isUnknown = (part) => (part.kind === 'text' ? !part.match : part.isUnknown);

  // Xóa những phần đã biết là giống nhau. Phần còn lại trong lưới là phần chưa rõ.
  for (const part of parts.filter((item) => !isUnknown(item))) {
    const target = designRectOf(part);
    if (part.kind !== 'frame' || part.isField) {
      cover(target, 6);
      continue;
    }
    const [right, bottom] = [target.x + target.width, target.y + target.height];
    for (const edge of [{ ...target, width: 0 }, { ...target, x: right, width: 0 }, { ...target, height: 0 }, { ...target, y: bottom, height: 0 }]) cover(edge, CELL);
  }
  for (const area of ignoredAreas) {
    const offset = offsetNear(area);
    cover({ ...area, x: area.x + offset.x, y: area.y + offset.y }, 6);
  }

  // Trang có: chỗ tương ứng trong thiết kế còn nét chưa rõ thì là khác nội dung, trống thì là thiết kế không có.
  const [different, extra] = [[], []];
  for (const part of readable.filter((item) => !item.match)) {
    part.guess = offsetNear(part.rect);
    const target = designRectOf(part);
    const hasInk = [...cellsIn({ ...target, x: target.x + 2, width: target.width - 4, y: target.y + 2, height: target.height - 4 })].filter((cell) => cells[cell]).length >= 2;
    (hasInk ? different : extra).push(part);
  }
  for (const frame of frames) {
    const sides = Object.values(frame.edges);
    const isAbsent = frame.isUnknown || (!sides.some(isNumber) && sides.filter((side) => side === null).length >= 2);
    if (isAbsent && !frame.texts.length) extra.push(frame);
  }
  for (const part of different) coverLine(cells, columns, rows, clamp(designRectOf(part), design));

  const issues = [];
  if (extra.length) issues.push(issueOf('warning', `Trang có mà thiết kế không có: ${namesOf(extra)}.`, extra.slice(0, NAMES_SHOWN)));
  if (different.length) issues.push(issueOf('warning', `Khác nội dung hoặc kiểu chữ so với thiết kế: ${namesOf(different)}.`, different.slice(0, NAMES_SHOWN)));

  // Nét vẽ mà trang cũng có ở đúng chỗ đó (biểu tượng, đường kẻ, ảnh nền) thì không thiếu.
  const looksSame = (column, row) => {
    const area = { x: column * CELL, y: row * CELL, width: CELL, height: CELL };
    const offset = offsetNear(area, true);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const [x0, y0] = [area.x - offset.x + dx, area.y - offset.y + dy];
        let gap = 0;
        for (let y = 0; y < CELL; y += 1) {
          for (let x = 0; x < CELL; x += 1) {
            const [px, py, qx, qy] = [x0 + x, y0 + y, area.x + x, area.y + y];
            const own = px >= 0 && py >= 0 && px < pageGray.width && py < pageGray.height ? pageGray.values[py * pageGray.width + px] : 0;
            gap += Math.abs(own - (qx < designGray.width && qy < designGray.height ? designGray.values[qy * designGray.width + qx] : own));
          }
        }
        if (gap / CELL ** 2 < 14) return true;
      }
    }
    return false;
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) if (cells[row * columns + column] && looksSame(column, row)) cells[row * columns + column] = 0;
  }
  const panels = back ? missingPanels({ page, design, background, back, frames, columns, rows, offsetNear }) : [];
  for (const { color, rects } of groupByColor(panels)) {
    const [{ y, width, height }] = rects;
    const size = rects.length > 1 ? `${rects.length} khu vực` : `khu vực rộng ${width}px, cao ${height}px (cách mép trên ${y}px)`;
    issues.push({ severity: 'error', message: `Thiết kế có ${size} mang màu nền ${hex(color)} mà trang không có.`, pageRects: [], designRects: rects.slice(0, NAMES_SHOWN) });
  }
  const around = ({ x, y, width, height }) => ({ x: x - 2 * CELL, y: y - 2 * CELL, width: width + 4 * CELL, height: height + 4 * CELL });
  const missing = clusters(cells, columns, rows)
    .filter((box) => box.count >= 3 && box.width >= 12)
    .map(({ x, y, width, height }) => ({ x, y, width: Math.min(width, design.width - x), height: Math.min(height, design.height - y) }))
    .filter((rect) => !panels.some((panel) => isInside(rect, around(panel.rect))))
    .sort((a, b) => b.width * b.height - a.width * a.height);
  for (const rect of missing.slice(0, MISSING_SHOWN)) {
    issues.push({ severity: 'error', message: `Thiết kế có một phần mà trang không có, rộng ${rect.width}px, cao ${rect.height}px (cách mép trên ${rect.y}px).`, pageRects: [], designRects: [rect] });
  }
  const rest = missing.slice(MISSING_SHOWN);
  if (rest.length) issues.push({ severity: 'error', message: `Thiết kế còn ${rest.length} phần nhỏ khác mà trang không có.`, pageRects: [], designRects: rest.slice(0, NAMES_SHOWN) });
  return issues;
}

function groupByColor(panels) {
  const groups = [];
  for (const { rect, color } of panels) {
    const same = groups.find((group) => colorGap(group.color, color) < 3);
    if (same) same.rects.push(rect);
    else groups.push({ color, rects: [rect] });
  }
  return groups;
}

// Dòng chữ khác nội dung: chữ trong thiết kế có thể dài hơn chữ trên trang, nên bỏ qua cả phần nối tiếp cùng dòng.
function coverLine(cells, columns, rows, rect) {
  const [top, bottom] = [Math.max(0, Math.floor(rect.y / CELL)), Math.min(rows - 1, Math.floor((rect.y + rect.height) / CELL))];
  const hasInk = (column) => {
    for (let row = top; row <= bottom; row += 1) if (cells[row * columns + column]) return true;
    return false;
  };
  for (let row = top; row <= bottom; row += 1) cells.fill(0, row * columns + Math.floor(rect.x / CELL), row * columns + Math.min(columns, Math.ceil((rect.x + rect.width) / CELL)));
  for (const step of [-1, 1]) {
    let column = Math.floor((step < 0 ? rect.x : rect.x + rect.width) / CELL);
    for (let blank = 0; blank <= 2 && column >= 0 && column < columns; column += step) {
      blank = hasInk(column) ? 0 : blank + 1;
      for (let row = top; row <= bottom; row += 1) cells[row * columns + column] = 0;
    }
  }
}

// Gộp các ô gần nhau (cách không quá 5 ô ngang, 3 ô dọc) thành từng vùng.
function clusters(cells, columns, rows) {
  const seen = new Uint8Array(cells.length);
  const boxes = [];
  for (let start = 0; start < cells.length; start += 1) {
    if (!cells[start] || seen[start]) continue;
    const queue = [start];
    seen[start] = 1;
    const box = { left: columns, right: 0, top: rows, bottom: 0, count: 0 };
    while (queue.length) {
      const cell = queue.pop();
      const [column, row] = [cell % columns, Math.floor(cell / columns)];
      Object.assign(box, { left: Math.min(box.left, column), right: Math.max(box.right, column), top: Math.min(box.top, row), bottom: Math.max(box.bottom, row), count: box.count + 1 });
      for (let y = Math.max(0, row - 3); y <= Math.min(rows - 1, row + 3); y += 1) {
        for (let x = Math.max(0, column - 5); x <= Math.min(columns - 1, column + 5); x += 1) {
          const next = y * columns + x;
          if (cells[next] && !seen[next]) {
            seen[next] = 1;
            queue.push(next);
          }
        }
      }
    }
    boxes.push({ x: box.left * CELL, y: box.top * CELL, width: (box.right - box.left + 1) * CELL, height: (box.bottom - box.top + 1) * CELL, count: box.count });
  }
  return boxes;
}
