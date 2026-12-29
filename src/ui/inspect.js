// Tìm chỗ giao diện vỡ bằng cách đo trực tiếp trên trang. Không dùng AI.
//
// inspectPage được gửi vào trình duyệt để chạy, nên không dùng được bất cứ thứ gì bên ngoài hàm.
// severity "error" chỉ dành cho lỗi rõ ràng. Trường hợp có thể do cố ý thì ghi "warning".

// partsOnly: không tìm lỗi, chỉ trả về danh sách phần tử đang hiện để so với bản thiết kế.

export async function inspectPage({ ignore, checkViewportTag = false, partsOnly = false }) {
  const TOLERANCE = 2; // px, bỏ qua sai số làm tròn
  const MIN_VISIBLE = 3; // px, nhỏ hơn thì coi như cố ý ẩn (chữ dành cho trình đọc màn hình)
  const LINE_CUT = 0.35; // phần chiều cao dòng bị mất. Khung của dòng chữ luôn cao hơn chữ thật một chút.
  const MIN_CONTRAST = 1.3; // dưới mức này mắt gần như không thấy chữ
  const MAX_ATOMS = 5000;

  const NOT_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'TEXTAREA', 'SELECT', 'OPTION', 'OPTGROUP', 'DATALIST']);
  const MEDIA = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'PICTURE', 'OBJECT', 'EMBED']);
  const CONTROLS = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=checkbox], [role=tab]';
  const LAYERS = 'dialog, [popover], [aria-modal=true], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip]';
  const KINDS = { BUTTON: 'nút', A: 'liên kết', IMG: 'ảnh', TABLE: 'bảng', INPUT: 'ô nhập', TEXTAREA: 'ô nhập', SELECT: 'ô chọn', FORM: 'biểu mẫu', VIDEO: 'video', IFRAME: 'khung nhúng', PRE: 'khối mã', svg: 'hình' };

  const root = document.documentElement;
  const body = document.body;
  const originalScroll = scrollY;
  const scrollToY = (top) => window.scrollTo({ top, left: 0, behavior: 'instant' });
  scrollToY(0); // Từ đây tọa độ trên màn hình cũng là tọa độ trên trang.
  const view = { width: root.clientWidth, height: window.innerHeight };

  // ----- Quan hệ giữa các phần tử -----

  const styles = new Map();
  const styleOf = (el) => styles.get(el) ?? styles.set(el, getComputedStyle(el)).get(el);
  const parentOf = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  const isPage = (el) => el === body || el === root;
  const findUp = (el, test) => {
    for (let node = el; node; node = parentOf(node)) if (test(node)) return node;
    return null;
  };
  const contains = (outer, inner) => Boolean(outer && findUp(inner, (node) => node === outer));

  // Các phần tử cha thật sự bao lấy el: phần tử absolute và fixed thoát khỏi cha thông thường.
  function* around(el) {
    let { position } = styleOf(el);
    for (let node = parentOf(el); node; node = parentOf(node)) {
      const style = styleOf(node);
      const transformed = style.transform !== 'none';
      if (position === 'fixed' && !transformed) continue;
      if (position === 'absolute' && !transformed && style.position === 'static') continue;
      yield node;
      position = style.position;
    }
  }

  const ignored = new Set();
  for (const selector of ignore) {
    try {
      for (const el of document.querySelectorAll(selector)) ignored.add(el);
    } catch {
      return { badSelector: selector };
    }
  }

  // Phần tử chuyển động liên tục (chữ chạy, vòng quay) không có vị trí cố định để đo.
  const moving = new Set(document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime === Infinity).map((a) => a.effect.target));
  const isSkipped = (el) => Boolean(findUp(el, (node) => ignored.has(node) || moving.has(node)));
  const pinnedBy = (el) => findUp(el, (node) => !isPage(node) && ['fixed', 'sticky'].includes(styleOf(node).position));
  const isShown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  function rectOf(source) {
    const { left, top, right, bottom } = source.getBoundingClientRect ? source.getBoundingClientRect() : source;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  const makeRect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const intersect = (a, b) => makeRect(Math.max(a.left, b.left), Math.max(a.top, b.top), Math.min(a.right, b.right), Math.min(a.bottom, b.bottom));

  // ----- Màu -----

  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  function colorOf(css) {
    if (!colors.has(css)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      colors.set(css, { r, g, b, a: a / 255 });
    }
    return colors.get(css);
  }
  const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  function luminance({ r, g, b }) {
    const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  }
  const contrast = (a, b) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  const hasImage = (el) => styleOf(el).backgroundImage !== 'none';
  const isPicture = (el) => MEDIA.has(el.tagName) || el instanceof SVGElement;
  const isOpaque = (el) => isPicture(el) || hasImage(el) || colorOf(styleOf(el).backgroundColor).a > 0.9;

  // Khung nhìn thấy được: có viền hai bên, hoặc nền khác với nền xung quanh.
  function hasFrame(el) {
    const style = styleOf(el);
    const line = (side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none' && colorOf(style[`border${side}Color`]).a > 0.1;
    if ((line('Left') && line('Right')) || hasImage(el)) return true;
    const own = colorOf(style.backgroundColor);
    if (own.a < 0.1) return false;
    const behind = findUp(parentOf(el), (node) => colorOf(styleOf(node).backgroundColor).a > 0.1 || hasImage(node));
    if (behind && hasImage(behind)) return true;
    const outer = behind ? colorOf(styleOf(behind).backgroundColor) : { r: 255, g: 255, b: 255 };
    return Math.abs(own.r - outer.r) + Math.abs(own.g - outer.g) + Math.abs(own.b - outer.b) > 6;
  }

  // ----- Ghi nhận lỗi -----

  const issues = [];
  const short = (text) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > 40 ? `${clean.slice(0, 40)}...` : clean;
  };
  function nameOf(el, asText = false) {
    const hint = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : [...el.classList].slice(0, 2).map((name) => `.${name}`).join('')}`;
    const kind = asText ? 'chữ' : KINDS[el.tagName] ?? 'khối';
    const label = el.tagName === 'IMG' ? el.alt || el.src.split(/[?#]/)[0].split('/').at(-1) : el.getAttribute('aria-label') || el.placeholder || (el.tagName === 'INPUT' ? el.name : el.innerText) || '';
    return `${kind}${short(label) ? ` "${short(label)}"` : ''} (${hint})`;
  }
  function report(rule, severity, el, message, rect = rectOf(el)) {
    if (issues.some((issue) => issue.rule === rule && issue.el === el)) return;
    issues.push({ rule, severity, message, el, rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height } });
  }
  const px = (value) => `${Math.round(value)}px`;

  const allElements = (node) => [...node.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? [el, ...allElements(el.shadowRoot)] : [el]));

  // ----- Quy tắc: ảnh hỏng -----
  // Phải làm trước khi đo: trong lúc đợi ảnh, trang có thể chèn thêm nội dung và đẩy mọi thứ đi chỗ khác.
  // Từ sau phần này không được có await nào nữa, để trang không kịp thay đổi giữa chừng.

  const broken = [];
  const isStillBroken = (img) => img.isConnected && !img.naturalWidth;
  let recheckMs = 4000; // Tổng thời gian đợi, để trang có hàng trăm ảnh hỏng không làm tool chạy quá lâu.
  for (const img of allElements(body).filter((el) => el.tagName === 'IMG' && el.getAttribute('src') && el.complete && !el.naturalWidth && isShown(el) && !isSkipped(el))) {
    if (await img.decode().then(() => true, () => false)) continue;
    // Có trang chỉ thay ảnh trống bằng ảnh thật hoặc video khi người xem dừng lại ở đó, nên cuộn tới và đợi rồi mới kết luận.
    scrollToY(rectOf(img).top - view.height / 2);
    for (let waited = 0; waited < 1000 && recheckMs > 0 && isStillBroken(img); waited += 100, recheckMs -= 100) await new Promise((resolve) => setTimeout(resolve, 100));
    scrollToY(0);
    if (isStillBroken(img)) broken.push(img);
  }
  const brokenImages = broken.map((img) => img.currentSrc || img.src);
  for (const img of broken) report('broken-image', 'error', img, `Ảnh không hiện được: ${nameOf(img)}.`);

  // ----- Đo chữ, nút và ô nhập -----

  const elements = allElements(body);
  const ignoredAreas = [...ignored].map(rectOf).filter((rect) => rect.width && rect.height).map(({ left, top, width, height }) => ({ x: left, y: top, width, height }));

  // Phần nằm xa màn hình có thể chưa được vẽ (content-visibility: auto), phải vẽ ra thì mới đo đúng.
  const deferred = elements.filter((el) => styleOf(el).contentVisibility === 'auto');
  for (const el of deferred) el.style.setProperty('content-visibility', 'visible', 'important');

  const atoms = [];
  const range = document.createRange();
  for (const el of elements) {
    if (partsOnly && isShown(el) && !isSkipped(el)) {
      if (isPicture(el) ? !(el.parentElement instanceof SVGElement) && el.tagName !== 'PICTURE' : hasFrame(el)) atoms.push({ kind: isPicture(el) ? 'picture' : 'frame', el, rect: rectOf(el) });
    }
    if (!(el instanceof HTMLElement) || (NOT_TEXT.has(el.tagName) && !el.matches(CONTROLS)) || !isShown(el) || isSkipped(el)) continue;
    if (atoms.length > MAX_ATOMS) break;
    if (el.matches(CONTROLS)) atoms.push({ kind: 'control', el, rect: rectOf(el) });
    if (NOT_TEXT.has(el.tagName)) continue;
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) if (line.width > 1 && line.height > 1) atoms.push({ kind: 'text', el, start: node.assignedSlot ?? el, rect: rectOf(line) }); // start: chỗ chữ thật sự hiện ra, có thể nằm trong web component
    }
  }

  // Phần còn nhìn thấy sau khi bị các khung overflow cắt, và khung nào đã cắt.
  for (const atom of atoms) {
    let visible = atom.rect;
    let scrollable = false; // Nằm trong khung cuộn được thì người dùng vẫn xem được phần bị khuất.
    let sliding = styleOf(atom.el).transform !== 'none'; // Băng chuyền dịch nội dung bằng transform, bị khung cắt là bình thường.
    for (const box of atom.kind === 'text' ? [atom.start, ...around(atom.start)] : around(atom.el)) {
      if (isPage(box)) break;
      const { overflowX, overflowY, display, textOverflow, webkitLineClamp } = styleOf(box);
      if ((overflowX === 'visible' && overflowY === 'visible') || display === 'inline') {
        sliding ||= styleOf(box).transform !== 'none';
        continue;
      }
      const outer = rectOf(box);
      const inner = makeRect(outer.left + box.clientLeft, outer.top + box.clientTop, outer.left + box.clientLeft + box.clientWidth, outer.top + box.clientTop + box.clientHeight);
      const clipX = overflowX !== 'visible';
      const clipY = overflowY !== 'visible';
      scrollable ||= [overflowX, overflowY].some((value) => ['auto', 'scroll'].includes(value));
      if (!scrollable) {
        const lostX = Math.max(inner.left - visible.left, visible.right - inner.right);
        const lostY = Math.max(inner.top - visible.top, visible.bottom - inner.bottom);
        if (clipX && lostX > TOLERANCE && textOverflow === 'clip' && !sliding) atom.cutX ??= { box, lost: lostX };
        if (clipY && lostY > visible.height * LINE_CUT && webkitLineClamp === 'none') atom.cutY ??= { box, lost: lostY };
      }
      sliding ||= styleOf(box).transform !== 'none';
      visible = intersect(visible, makeRect(clipX ? inner.left : -Infinity, clipY ? inner.top : -Infinity, clipX ? inner.right : Infinity, clipY ? inner.bottom : Infinity));
    }
    // Phần nội dung thò ra ở mép băng chuyền, người dùng lướt tới mới xem.
    const isPeeking = sliding && (visible.width < atom.rect.width - TOLERANCE || visible.height < atom.rect.height - TOLERANCE);
    atom.movable = scrollable || isPeeking;
    atom.scrollable = scrollable;
    atom.visible = visible.width >= MIN_VISIBLE && visible.height >= MIN_VISIBLE ? visible : null;
    atom.pinned = pinnedBy(atom.el);
  }
  const shown = atoms.filter((atom) => atom.visible);
  const texts = shown.filter((atom) => atom.kind === 'text');
  const label = (atom) => nameOf(atom.el, atom.kind === 'text');

  if (partsOnly) {
    // Màu chữ chỉ biết chắc khi chữ có một màu đặc.
    const inkOf = (el) => {
      const { color, webkitTextFillColor, webkitBackgroundClip } = styleOf(el);
      const ink = colorOf(webkitTextFillColor || color);
      return ink.a > 0.98 && webkitBackgroundClip !== 'text' ? [ink.r, ink.g, ink.b] : null;
    };
    const parts = shown.filter((atom) => atom.kind !== 'control').map(({ kind, el, visible }) => ({
      kind,
      name: nameOf(el, kind === 'text'),
      rect: { x: visible.left, y: visible.top, width: visible.width, height: visible.height },
      ...(kind === 'text' && { fontSize: parseFloat(styleOf(el).fontSize), ink: inkOf(el) }),
      isField: el.matches('input, select, textarea'),
    }));
    // Nền trang: null nếu là ảnh hoặc dải màu.
    const painted = [body, root].find((el) => hasImage(el) || colorOf(styleOf(el).backgroundColor).a > 0.98);
    const { r, g, b } = painted ? colorOf(styleOf(painted).backgroundColor) : { r: 255, g: 255, b: 255 };
    for (const el of deferred) el.style.removeProperty('content-visibility');
    scrollToY(originalScroll);
    return { parts, ignoredAreas, background: painted && hasImage(painted) ? null : [r, g, b] };
  }

  // ----- Quy tắc: trang trắng, thiếu thẻ viewport -----

  if (!shown.length && !elements.some((el) => isPicture(el) && isShown(el) && rectOf(el).width > 1)) {
    issues.push({ rule: 'blank-page', severity: 'error', message: 'Trang trắng, không có nội dung nào.', el: body, rect: null });
  }
  if (checkViewportTag && !document.querySelector('meta[name=viewport]')) {
    issues.push({ rule: 'viewport', severity: 'error', message: 'Trang thiếu thẻ <meta name="viewport">, nên điện thoại hiển thị như màn hình máy tính thu nhỏ, chữ rất bé.', el: root, rect: null });
  }

  // ----- Quy tắc: tràn ngang trang -----

  const pageOverflow = styleOf(root).overflowX === 'visible' ? styleOf(body).overflowX : styleOf(root).overflowX;
  const canScrollX = root.scrollWidth > view.width + 1 && !['hidden', 'clip'].includes(pageOverflow);
  if (canScrollX) {
    const isOut = (el) => rectOf(el).right > view.width + 1;
    const culprits = elements
      .filter((el) => {
        const style = styleOf(el);
        if (style.display === 'none' || style.position === 'fixed' || !isOut(el)) return false;
        const parents = [...around(el)];
        return !parents.some((box) => !isPage(box) && (styleOf(box).overflowX !== 'visible' || isOut(box)));
      })
      .sort((a, b) => rectOf(b).right - rectOf(a).right);
    // Khi chữ dài đẩy trang rộng ra thì không có phần tử nào thò ra, chỉ có dòng chữ thò ra.
    const target = culprits[0] ?? texts.filter((atom) => !atom.scrollable).sort((a, b) => b.visible.right - a.visible.right)[0]?.el ?? body;
    const others = culprits.length > 1 ? ` và ${culprits.length - 1} phần tử khác` : '';
    const rect = culprits[0] ? rectOf(target) : texts.find((atom) => atom.el === target)?.visible;
    report('page-overflow', 'error', target, `Trang tràn ngang ${px(root.scrollWidth - view.width)}, phải kéo sang phải mới xem hết. Do ${nameOf(target)}${others}.`, rect);
  }

  for (const atom of shown) {
    const { el, visible, cutX, cutY, kind } = atom;

    // ----- Quy tắc: chữ bị khung cắt mất -----
    if (kind === 'text' && (cutX || cutY)) {
      const { box, lost } = cutX ?? cutY;
      const own = box === el || box.textContent.trim() === el.textContent.trim();
      report('clipped-text', own ? 'error' : 'warning', el, `Chữ bị cắt mất ${px(lost)} ${cutX ? 'chiều ngang' : 'chiều cao'}: ${label(atom)}.`, visible);
    }

    // ----- Quy tắc: bị cắt ở mép màn hình -----
    if (visible.left < -TOLERANCE && visible.right > MIN_VISIBLE) {
      report('off-screen', 'error', el, `Bị cắt ${px(-visible.left)} ở mép trái màn hình: ${label(atom)}.`, visible);
    } else if (!canScrollX && visible.right > view.width + TOLERANCE && visible.left < view.width - MIN_VISIBLE) {
      report('off-screen', 'error', el, `Bị cắt ${px(visible.right - view.width)} ở mép phải màn hình: ${label(atom)}.`, visible);
    } else if (visible.top < -visible.height * LINE_CUT && visible.bottom > MIN_VISIBLE) {
      report('off-screen', 'error', el, `Bị cắt ${px(-visible.top)} ở mép trên của trang: ${label(atom)}.`, visible);
    }

    // ----- Quy tắc: tràn ra ngoài khung chứa -----
    const frame = frameOf(atom);
    if (frame) {
      const box = rectOf(frame);
      const overX = Math.max(visible.right - box.right, box.left - visible.left);
      const overY = Math.max(visible.bottom - box.bottom, box.top - visible.top);
      const limitY = kind === 'text' ? visible.height * LINE_CUT : 2 * TOLERANCE;
      if (overX > TOLERANCE || overY > limitY) {
        report('frame-overflow', 'error', el, `Tràn ra ngoài ${frame === el ? 'khung của nó' : nameOf(frame)} ${px(overX > TOLERANCE ? overX : overY)}: ${label(atom)}.`, visible);
      }
    }
  }

  // Khung gần nhất chứa phần tử. Trả về null nếu phần tử được cố ý đặt tự do (absolute, transform, margin âm).
  function frameOf({ kind, el, start }) {
    const isFree = (node) => {
      const style = styleOf(node);
      return ['absolute', 'fixed'].includes(style.position) || style.transform !== 'none' || ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(style[`margin${side}`]) < 0);
    };
    if (kind === 'control' && isFree(el)) return null;
    for (let node = kind === 'text' ? start : parentOf(el); node && !isPage(node); node = parentOf(node)) {
      const { display } = styleOf(node);
      if (display !== 'inline' && display !== 'contents' && hasFrame(node)) return node;
      if (isFree(node)) return null;
    }
    return null;
  }

  // ----- Quy tắc cần biết phần tử nào nằm trên: bị che, chữ đè chữ, chữ trùng màu nền -----

  // Lấy các phần tử tại một điểm, từ trên xuống dưới.
  function stackAt(x, y, scope = document) {
    // Trong shadow root, trình duyệt trả về cả phần tử ở bên ngoài, nên phải lọc lại.
    const own = scope.elementsFromPoint(x, y).filter((el) => el.getRootNode() === scope);
    return own.flatMap((el) => (el.shadowRoot ? [...stackAt(x, y, el.shadowRoot), el] : [el]));
  }
  const maxScroll = Math.max(0, root.scrollHeight - view.height);
  const step = Math.max(1, Math.floor(view.height / 4));
  // Cuộn để điểm cần xem nằm gần giữa màn hình, tránh thanh menu cố định ở trên và dưới.
  const scrollFor = (atom, y) => (atom.pinned ? 0 : Math.min(maxScroll, Math.max(0, Math.round((y - view.height / 2) / step) * step)));
  const centerOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

  function visitByScroll(items, visit) {
    const groups = Map.groupBy(items, (item) => item.scroll);
    for (const [scroll, group] of [...groups].sort(([a], [b]) => a - b)) {
      scrollToY(scroll);
      for (const item of group) {
        const points = item.points.map(({ x, y }) => ({ x, y: y - scrollY }));
        if (points.every(({ x, y }) => x >= 0 && x < view.width && y >= 0 && y < view.height)) visit(item, points.map(({ x, y }) => stackAt(x, y)));
      }
    }
    scrollToY(0);
  }
  // Đo ở nhiều điểm, điểm đầu là chính giữa. Chỉ coi là bị che khi mọi điểm đều bị che,
  // vì một biểu tượng nhỏ nằm trên ảnh có liên kết thì liên kết vẫn bấm được.
  const SPREAD = { text: [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5]], control: [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]] };
  const probe = (atom) => {
    // Liên kết dài xuống dòng gồm nhiều khung chữ nhật, bấm được ở một dòng là đủ, nên đo giữa từng dòng.
    const parts = atom.kind === 'control' ? [...atom.el.getClientRects()].map((part) => intersect(rectOf(part), atom.visible)).filter((part) => part.width > 0 && part.height > 0) : [];
    const pointIn = (area, [x, y]) => ({ x: area.left + area.width * x, y: area.top + area.height * y });
    const points = parts.length > 1 ? parts.map((part) => pointIn(part, [0.5, 0.5])) : SPREAD[atom.kind].map((spot) => pointIn(parts[0] ?? atom.visible, spot));
    return { atom, points, scroll: scrollFor(atom, points[0].y) };
  };
  const isRelated = (a, b) => {
    if (contains(a, b) || contains(b, a)) return true;
    // Các phần bên trong cùng một nút, hoặc cùng một web component nhỏ, được xếp chồng là do cố ý.
    const owner = (el) => findUp(el, (node) => ['LABEL', 'A', 'BUTTON', 'SUMMARY'].includes(node.tagName) || (node.shadowRoot && rectOf(node).height <= 100));
    if (owner(a) && owner(a) === owner(b)) return true;
    return [...(b.labels ?? [])].some((item) => contains(item, a)) || [...(a.labels ?? [])].some((item) => contains(item, b));
  };

  // Lớp nổi như hộp thoại, menu xổ xuống, nền mờ che nội dung là bình thường.
  function coverOf(hit, el) {
    let position = 'static';
    let top = null;
    for (let node = hit; node && !contains(node, el); node = parentOf(node)) {
      const style = styleOf(node);
      const rect = rectOf(node);
      if (node.matches(LAYERS)) return null;
      if (['absolute', 'fixed', 'sticky'].includes(style.position)) {
        if (rect.width * rect.height > view.width * view.height * 0.5) return null;
        position = style.position;
        top = rect.top;
      }
    }
    return { position, atTop: top !== null && top <= 1, bar: contains(pinnedBy(hit), el) ? null : pinnedBy(hit) };
  }
  function reportCovered({ atom }, hit) {
    if (isSkipped(hit)) return;
    const cover = coverOf(hit, atom.el);
    if (!cover) return;
    const { position, atTop, bar } = cover;
    if (bar && !atTop) {
      // Thường là thông báo cookie mà người dùng tắt được, nên chỉ nhắc một lần cho mỗi thanh.
      report('covered-by-bar', 'warning', bar, `Thanh cố định ${nameOf(bar)} che mất nội dung ở cuối trang, ví dụ ${label(atom)}.`, atom.visible);
      return;
    }
    const severity = position === 'absolute' && atom.kind === 'text' ? 'warning' : 'error';
    const effect = atom.kind === 'control' ? ', không bấm được' : '';
    report('covered', severity, atom.el, `Bị ${nameOf(hit)} che mất${effect}: ${label(atom)}.`, atom.visible);
  }

  // Nội dung trong khung cuộn được hoặc băng chuyền thì người dùng kéo ra khỏi chỗ bị che được.
  const fixedInPlace = (atom) => !atom.movable;
  visitByScroll(shown.filter((atom) => atom.kind === 'control' && fixedInPlace(atom)).map(probe), (item, stacks) => {
    if (stacks.every(([hit]) => hit && !isRelated(hit, item.atom.el))) reportCovered(item, stacks[0][0]);
  });

  // Chữ đè lên chữ: tìm các cặp dòng chữ giao nhau, rồi xem có thật sự cùng hiện ra không.
  const pairs = [];
  const sorted = texts.filter((atom) => !findUp(atom.el, (node) => node.ariaHidden === 'true')).sort((a, b) => a.visible.top - b.visible.top);
  for (const [index, a] of sorted.entries()) {
    for (let next = index + 1; next < sorted.length && sorted[next].visible.top < a.visible.bottom; next += 1) {
      const b = sorted[next];
      if (a.el === b.el || contains(a.el, b.el) || contains(b.el, a.el)) continue;
      const shared = intersect(a.visible, b.visible);
      if (shared.width <= 4 || shared.height <= 0.4 * Math.min(a.visible.height, b.visible.height)) continue;
      // Thanh cố định nằm trên chữ khác chỉ là lỗi khi ở đầu trang, vì các chỗ khác cuộn đi được.
      if (Boolean(a.pinned) !== Boolean(b.pinned) && shared.top > view.height / 3) continue;
      const point = centerOf(shared);
      pairs.push({ a, b, shared, points: [point], scroll: a.pinned || b.pinned ? 0 : scrollFor(a, point.y) });
    }
  }

  // Để thấy cả phần tử không nhận chuột. Dùng adoptedStyleSheets vì không bị chính sách bảo mật của trang chặn.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('* { pointer-events: auto !important; }');
  const scopes = [document, ...elements.filter((el) => el.shadowRoot).map((el) => el.shadowRoot)];
  for (const scope of scopes) scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
  try {
    visitByScroll(pairs, ({ a, b, shared }, [stack]) => {
      const at = (el) => stack.findIndex((node) => node === el || contains(el, node));
      const lower = Math.max(at(a.el), at(b.el));
      const lowerEl = at(a.el) === lower ? a.el : b.el;
      const hidden = stack.slice(0, Math.max(lower, 0)).some((node) => isOpaque(node) && !contains(node, lowerEl));
      if (hidden || stack.some((node) => node.matches(LAYERS) && contains(node, a.el) !== contains(node, b.el))) return;
      report('overlapping-text', 'error', b.el, `Hai đoạn chữ đè lên nhau: ${nameOf(a.el, true)} và ${nameOf(b.el, true)}.`, shared);
    });

    visitByScroll(texts.map(probe), (item, stacks) => {
      const { el } = item.atom;
      const aboveOf = (stack) => {
        const own = stack.findIndex((node) => contains(node, el));
        return own === -1 ? stack : stack.slice(0, own);
      };
      const covers = stacks.map((stack) => aboveOf(stack).find((node) => isOpaque(node) && !isRelated(node, el)));
      if (covers.every(Boolean)) return fixedInPlace(item.atom) ? reportCovered(item, covers[0]) : undefined;
      const [stack] = stacks;
      const own = stack.indexOf(item.atom.start);
      if (own === -1 || covers[0] || stack.slice(0, own).some((node) => isPicture(node))) return undefined;

      const style = styleOf(el);
      if (colorOf(style.webkitTextFillColor || style.color).a < 0.05) return undefined; // Chữ trong suốt là cố ý ẩn.
      if (style.textShadow !== 'none' || style.backgroundClip === 'text' || style.mixBlendMode !== 'normal') return undefined;
      const layers = [];
      for (const node of stack.slice(own)) {
        const pseudo = ['::before', '::after'].map((name) => getComputedStyle(node, name)).some((s) => s.content !== 'none' && (s.backgroundImage !== 'none' || colorOf(s.backgroundColor).a > 0));
        if (isPicture(node) || hasImage(node) || pseudo) return undefined; // Nền là ảnh thì không biết chính xác màu phía sau chữ.
        layers.push(colorOf(styleOf(node).backgroundColor));
        if (layers.at(-1).a === 1) break;
      }
      if (layers.at(-1)?.a !== 1) {
        if (/dark/.test(styleOf(root).colorScheme)) return undefined;
        layers.push({ r: 255, g: 255, b: 255, a: 1 });
      }
      const background = layers.reduceRight((under, top) => blend(top, under));
      const ink = blend(colorOf(style.webkitTextFillColor || style.color), background);
      if (contrast(ink, background) < MIN_CONTRAST) report('low-contrast', 'error', el, `Chữ gần như trùng màu nền, không đọc được: ${label(item.atom)}.`, item.atom.visible);
      return undefined;
    });
  } finally {
    for (const scope of scopes) scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((item) => item !== sheet);
    for (const el of deferred) el.style.removeProperty('content-visibility');
    scrollToY(originalScroll);
  }

  return {
    issues: issues.map(({ el, ...issue }) => issue),
    brokenImages,
    ignoredAreas,
    tooLarge: atoms.length > MAX_ATOMS,
  };
}
