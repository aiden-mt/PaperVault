// Bộ chỉnh giao diện dùng chung cho thẻ "Giao diện & cá nhân hoá" trong Cài đặt và nút đổi nhanh trên thanh trên cùng:
// chế độ sáng / tối, kiểu kính hay đặc, màu chủ đề, độ trong suốt, độ gọn, bo góc. Đổi là áp ngay, lưu sau 350 ms.
import { PALETTES, DENSITIES, RADII, normalizeAppearance, applyAppearance, cachedAppearance } from './appearance.js';
import { store, saveSettings } from './store.js';
import { escapeHtml } from './util.js';

export const THEMES = [['', 'Theo Windows'], ['light', 'Sáng'], ['dark', 'Tối']];
const LOOKS = [['glass', 'Kính trong'], ['solid', 'Đặc']];

/** Bản giao diện hiện hành: bản vừa áp (đã chép vào bộ nhớ trình duyệt) mới hơn bản trong Cài đặt khi đang chờ lưu. */
export const currentAppearance = () => normalizeAppearance(cachedAppearance() || store.settings?.appearance);
const currentTheme = () => { try { return localStorage.getItem('pv-theme') || ''; } catch (_) { return ''; } };

const seg = (name, list, val) => `<div class="seg" role="radiogroup" data-seg="${name}">${list.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === val}" class="${v === val ? 'on' : ''}" data-v="${v}">${escapeHtml(l)}</button>`).join('')}</div>`;
const swatchBg = (p, a) => (p.id === 'custom' ? a.custom : (p.grad || p.acc));

export function lookControlsHtml(a = currentAppearance(), theme = currentTheme()) {
  return `<div class="lk">
    <div class="lk-row"><span class="lk-l">Chế độ</span>${seg('theme', THEMES, theme)}</div>
    <div class="lk-row"><span class="lk-l">Chất liệu</span>${seg('look', LOOKS, a.look)}</div>
    <div class="lk-l lk-l-top">Màu chủ đề</div>
    <div class="lk-sw" role="radiogroup" aria-label="Màu chủ đề">${PALETTES.map((p) => `<button type="button" role="radio" aria-checked="${p.id === a.palette}" class="sw ${p.id === a.palette ? 'on' : ''}" data-pal="${p.id}" title="${escapeHtml(p.label)}"><i style="background:${swatchBg(p, a)}"></i><span>${escapeHtml(p.label)}</span></button>`).join('')}</div>
    <label class="lk-row lk-custom" ${a.palette === 'custom' ? '' : 'hidden'}><span class="lk-l">Màu tự chọn</span><input type="color" data-custom value="${a.custom}" aria-label="Màu tự chọn"><code data-custom-v>${a.custom}</code></label>
    <label class="lk-row lk-glass"><span class="lk-l">Độ trong suốt <b data-gv>${a.glass}%</b></span><input type="range" min="0" max="100" step="5" data-glass value="${a.glass}" ${a.look === 'solid' ? 'disabled' : ''} aria-label="Độ trong suốt"></label>
    <p class="hint lk-note">Hộp thoại, menu và popup luôn giữ độ đục tối thiểu để chữ đọc rõ, dù kéo hết mức.</p>
    <div class="lk-row"><span class="lk-l">Độ gọn</span>${seg('density', DENSITIES, a.density)}</div>
    <div class="lk-row"><span class="lk-l">Bo góc</span>${seg('radius', RADII, a.radius)}</div>
  </div>`;
}

/** Gắn sự kiện cho một khối lookControlsHtml. onChange(appearance) chạy sau mỗi lần đổi. */
export function bindLookControls(el, { onChange = () => {} } = {}) {
  let timer = 0;
  const refresh = (a) => {
    const theme = currentTheme();
    el.querySelectorAll('[data-seg]').forEach((g) => {
      const val = g.dataset.seg === 'theme' ? theme : a[g.dataset.seg];
      g.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === val; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    });
    el.querySelectorAll('.sw').forEach((b) => { const on = b.dataset.pal === a.palette; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const custom = el.querySelector('.sw[data-pal="custom"] i');
    if (custom) custom.style.background = a.custom;
    el.querySelector('.lk-custom').hidden = a.palette !== 'custom';
    el.querySelector('[data-custom-v]').textContent = a.custom;
    const g = el.querySelector('[data-glass]');
    g.disabled = a.look === 'solid';
    el.querySelector('[data-gv]').textContent = `${a.glass}%`;
  };
  const commit = (patch) => {
    const a = applyAppearance({ ...currentAppearance(), ...patch });
    refresh(a);
    onChange(a);
    clearTimeout(timer);
    timer = setTimeout(() => saveSettings({ appearance: currentAppearance() }).catch(() => {}), 350);
  };
  el.addEventListener('click', (e) => {
    const sw = e.target.closest('.sw');
    if (sw) { commit({ palette: sw.dataset.pal }); return; }
    const b = e.target.closest('[data-seg] button');
    if (!b) return;
    const name = b.closest('[data-seg]').dataset.seg;
    if (name === 'theme') {
      window.dispatchEvent(new CustomEvent('pv-set-theme', { detail: b.dataset.v }));
      refresh(currentAppearance());
      return;
    }
    commit({ [name]: b.dataset.v });
  });
  el.querySelector('[data-glass]').addEventListener('input', (e) => commit({ glass: Number(e.target.value) }));
  el.querySelector('[data-custom]').addEventListener('input', (e) => commit({ palette: 'custom', custom: e.target.value }));
  const onTheme = () => { if (!el.isConnected) { window.removeEventListener('pv-theme-changed', onTheme); return; } refresh(currentAppearance()); };
  window.addEventListener('pv-theme-changed', onTheme);
  // Đổi từ nơi khác (popup trên thanh trên cùng, khung chia đôi) thì bộ chỉnh này cũng cập nhật theo
  const onAp = (e) => { if (!el.isConnected) { window.removeEventListener('pv-appearance', onAp); return; } refresh(e.detail || currentAppearance()); };
  window.addEventListener('pv-appearance', onAp);
  refresh(currentAppearance());
}

/** Popup đổi nhanh giao diện, mở từ nút trên thanh trên cùng. */
export function toggleLookPopover(anchor) {
  const old = document.querySelector('.look-pop');
  if (old) { old.remove(); return; }
  const pop = document.createElement('div');
  pop.className = 'look-pop popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Giao diện');
  pop.innerHTML = `<div class="lp-head"><b>Giao diện</b><a href="#/settings?s=look" data-more>Thêm tuỳ chỉnh</a></div>${lookControlsHtml()}`;
  document.body.appendChild(pop);
  bindLookControls(pop);
  const r = anchor.getBoundingClientRect();
  const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
  // Canh mép phải popup theo nút, nhưng luôn nằm trọn trong cửa sổ (màn hình hẹp thì dạt vào giữa)
  const vw = innerWidth / zoom;
  const w = pop.offsetWidth;
  pop.style.top = `${(r.bottom + 8) / zoom}px`;
  pop.style.left = `${Math.max(8, Math.min(r.right / zoom - w, vw - w - 8))}px`;
  const close = (e) => {
    if (e?.type === 'keydown' && e.key !== 'Escape') return;
    if (e?.type === 'mousedown' && (pop.contains(e.target) || anchor.contains(e.target))) return;
    pop.remove();
    document.removeEventListener('mousedown', close, true);
    document.removeEventListener('keydown', close, true);
    window.removeEventListener('hashchange', close);
  };
  pop.querySelector('[data-more]').addEventListener('click', () => close());
  document.addEventListener('mousedown', close, true);
  document.addEventListener('keydown', close, true);
  window.addEventListener('hashchange', close);
}
