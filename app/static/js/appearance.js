// Tuỳ chỉnh chữ: phông và cỡ chữ của giao diện, phông, cỡ chữ và giãn dòng của phần nội dung để đọc
// (ghi chú, bài giảng, Hỏi đáp, Chat). Áp ngay khi đổi, lưu trong Cài đặt, và chép một bản vào bộ nhớ trình duyệt để
// lần mở app sau áp được ngay từ đầu, không bị nháy phông mặc định.
//  - Cỡ chữ giao diện dùng CSS zoom trên <body>: phóng cả chữ, nút, khoảng cách theo cùng tỉ lệ như khi zoom trình duyệt.
//  - Cỡ chữ nội dung dùng zoom trên khung nội dung, nên bảng và chữ nhỏ bên trong vẫn giữ tỉ lệ với chữ thường.

export const DEFAULT_APPEARANCE = {
  uiFont: '', uiScale: 100, readFont: '', readScale: 100, lineHeight: 0,
  look: 'glass', palette: 'glass', custom: '#2f7cf6', glass: 55, density: 'cozy', radius: 'md',
};

/**
 * Bảng màu chủ đề. acc: màu chủ đạo. grad: dải màu cho nút chính và điểm nhấn (bỏ trống = một màu).
 * blobs: các vệt màu của hình nền (bỏ trống = tự suy ra từ acc). Hình nền tối suy ra từ cùng các màu đó.
 */
export const PALETTES = [
  { id: 'glass', label: 'Kính', acc: '#2f7cf6', blobs: ['#bcd6ff', '#c3ebff', '#d6d3ff', '#c5efec'] },
  { id: 'ocean', label: 'Biển', acc: '#0284c7' },
  { id: 'teal', label: 'Ngọc', acc: '#0d9488' },
  { id: 'green', label: 'Xanh lá', acc: '#16a34a' },
  { id: 'orange', label: 'Cam', acc: '#ea580c' },
  { id: 'red', label: 'Đỏ', acc: '#dc2626' },
  { id: 'pink', label: 'Hồng', acc: '#db2777' },
  { id: 'purple', label: 'Tím', acc: '#7c3aed' },
  { id: 'graphite', label: 'Than chì', acc: '#475569', blobs: ['#e2e8f0', '#e5e7eb', '#dde3ea', '#eceff3'] },
  { id: 'rainbow', label: '7 sắc', acc: '#6d4ef2', grad: 'linear-gradient(100deg, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6)',
    blobs: ['#ffd9d9', '#ffe8c7', '#fff4c2', '#d3f6dc', '#cdf1fb', '#d8e4ff', '#e8ddff'] },
  { id: 'sunset', label: 'Hoàng hôn', acc: '#e11d48', grad: 'linear-gradient(120deg, #f97316, #e11d48 55%, #a855f7)', blobs: ['#ffdcc4', '#ffd0dc', '#ecd6ff', '#ffe6cf'] },
  { id: 'aurora', label: 'Cực quang', acc: '#0f9f8f', grad: 'linear-gradient(120deg, #10b981, #0ea5e9 50%, #8b5cf6)', blobs: ['#cdf5e6', '#cdeefd', '#e2dcff', '#d6f7f2'] },
  { id: 'custom', label: 'Tự chọn', acc: '' },
];
export const DENSITIES = [['compact', 'Gọn'], ['cozy', 'Vừa'], ['roomy', 'Thoáng']];
export const RADII = [['sm', 'Ít'], ['md', 'Vừa'], ['lg', 'Nhiều']];

const HEX = /^#[0-9a-f]{6}$/i;
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** Trộn màu a với b, t = tỉ lệ của a (0..1). */
export const mixHex = (a, b, t) => { const x = rgbOf(a); const y = rgbOf(b); return hexOf(x.map((v, i) => v * t + y[i] * (1 - t))); };
/** Xoay sắc độ (hue) của một màu hex đi deg độ, giữ độ bão hoà và độ sáng. */
export function rotateHue(hex, deg) {
  let [r, g, b] = rgbOf(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2; const d = mx - mn;
  if (!d) return hex;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s; const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hexOf([r, g, b].map((v) => (v + m) * 255));
}

const SPOTS = ['8% -10%', '100% 0%', '88% 108%', '0% 96%', '50% 50%', '30% 40%', '70% 60%'];
/** Hình nền gradient (nhiều vệt màu mờ) cho giao diện sáng và tối. */
export function wallpapers(pal, acc) {
  const blobs = pal.blobs || [mixHex(acc, '#ffffff', 0.32), mixHex(rotateHue(acc, 32), '#ffffff', 0.24), mixHex(rotateHue(acc, -30), '#ffffff', 0.26), mixHex(acc, '#ffffff', 0.16)];
  const layer = (cs, size) => cs.map((c, i) => `radial-gradient(${size} at ${SPOTS[i % SPOTS.length]}, ${c} 0%, transparent 62%)`).join(', ');
  const light = `${layer(blobs, '70vw 70vh')}, linear-gradient(160deg, ${mixHex(acc, '#ffffff', 0.04)}, ${mixHex(acc, '#f4f6f9', 0.09)})`;
  const darkBlobs = blobs.map((c, i) => (pal.blobs ? mixHex(c, '#0b0e14', 0.3) : mixHex(i % 2 ? rotateHue(acc, 30) : acc, '#0b0e14', 0.34)));
  const dark = `${layer(darkBlobs, '70vw 70vh')}, linear-gradient(160deg, #0b0e15, ${mixHex(acc, '#0d1017', 0.1)})`;
  return { light, dark };
}

const BASE_STACK = '"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, Inter, Roboto, "Helvetica Neue", sans-serif';

/** Phông có sẵn trên Windows và hiển thị đủ dấu tiếng Việt. value rỗng = phông mặc định. */
export const UI_FONTS = [
  ['', 'Segoe UI (mặc định)'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Tahoma', 'Tahoma'], ['Verdana', 'Verdana'],
  ['Segoe UI Semilight', 'Segoe UI Semilight'], ['Times New Roman', 'Times New Roman'], ['Cambria', 'Cambria'], ['Georgia', 'Georgia'],
];
export const READ_FONTS = [
  ['', 'Giống phông giao diện'], ['Times New Roman', 'Times New Roman (có chân)'], ['Cambria', 'Cambria (có chân)'], ['Georgia', 'Georgia (có chân)'],
  ['Segoe UI', 'Segoe UI'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Tahoma', 'Tahoma'], ['Verdana', 'Verdana'],
];
export const LINE_HEIGHTS = [[0, 'Mặc định'], [1.4, 'Hẹp (1,4)'], [1.6, 'Vừa (1,6)'], [1.8, 'Thoáng (1,8)'], [2, 'Rất thoáng (2,0)']];

const CACHE = 'pv-appearance';
const clampNum = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
/** Tên phông người dùng gõ tay: chỉ giữ ký tự an toàn để chèn vào CSS. */
const cleanFont = (s) => String(s || '').replace(/[^\p{L}\p{N} \-_.]/gu, '').trim().slice(0, 60);

export function normalizeAppearance(a) {
  const x = { ...DEFAULT_APPEARANCE, ...(a || {}) };
  const pick = (v, list, d) => (list.some(([k]) => k === v) ? v : d);
  return {
    look: x.look === 'solid' ? 'solid' : 'glass',
    palette: PALETTES.some((p) => p.id === x.palette) ? x.palette : 'glass',
    custom: HEX.test(String(x.custom || '')) ? String(x.custom).toLowerCase() : DEFAULT_APPEARANCE.custom,
    glass: clampNum(x.glass, 0, 100, 55),
    density: pick(x.density, DENSITIES, 'cozy'),
    radius: pick(x.radius, RADII, 'md'),
    uiFont: cleanFont(x.uiFont),
    uiScale: clampNum(x.uiScale, 80, 150, 100),
    readFont: cleanFont(x.readFont),
    readScale: clampNum(x.readScale, 80, 170, 100),
    lineHeight: Number(x.lineHeight) ? clampNum(x.lineHeight, 1.2, 2.4, 0) : 0,
  };
}

export function applyAppearance(raw) {
  const a = normalizeAppearance(raw);
  const root = document.documentElement;
  const set = (k, v) => (v ? root.style.setProperty(k, v) : root.style.removeProperty(k));
  set('--font', a.uiFont ? `"${a.uiFont}", ${BASE_STACK}` : '');
  set('--font-display', a.uiFont ? `"${a.uiFont}", ${BASE_STACK}` : '');
  set('--ui-zoom', a.uiScale !== 100 ? String(a.uiScale / 100) : '');
  set('--read-font', a.readFont ? `"${a.readFont}", ${BASE_STACK}` : '');
  set('--read-zoom', a.readScale !== 100 ? String(a.readScale / 100) : '');
  set('--read-lh', a.lineHeight ? String(a.lineHeight) : '');
  root.classList.toggle('read-lh', !!a.lineHeight);
  // Màu chủ đề, kính, độ gọn, bo góc
  const pal = PALETTES.find((p) => p.id === a.palette) || PALETTES[0];
  const acc = pal.id === 'custom' ? a.custom : pal.acc;
  const wall = wallpapers(pal, acc);
  const rgb = (hex) => rgbOf(hex).join(' ');
  root.dataset.pal = pal.id;
  root.style.setProperty('--acc', acc);
  root.style.setProperty('--acc-grad', pal.grad || `linear-gradient(${acc}, ${acc})`);
  root.style.setProperty('--wall-l', wall.light);
  root.style.setProperty('--wall-d', wall.dark);
  root.style.setProperty('--tint-l', rgb(pal.id === 'glass' ? '#fafcff' : mixHex(acc, '#ffffff', 0.03)));
  root.style.setProperty('--tint-l2', rgb(mixHex(acc, '#eef2f7', 0.07)));
  root.style.setProperty('--tint-d', rgb(mixHex(acc, '#181c26', 0.06)));
  root.style.setProperty('--tint-d2', rgb(mixHex(acc, '#262c3a', 0.08)));
  root.style.setProperty('--g', String(a.glass / 100));
  root.classList.toggle('glass', a.look === 'glass');
  root.dataset.density = a.density;
  root.dataset.radius = a.radius;
  try { window.dispatchEvent(new CustomEvent('pv-appearance', { detail: a })); } catch (_) { /* bỏ qua */ }
  try { localStorage.setItem(CACHE, JSON.stringify(a)); } catch (_) { /* bộ nhớ trình duyệt bị chặn */ }
  return a;
}

/** Bản đã chép lần trước, để áp trước khi tải xong Cài đặt từ máy chủ. */
export function cachedAppearance() {
  try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (_) { return null; }
}
