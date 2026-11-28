// Menu chuột phải Cắt / Sao chép / Dán / Chọn tất cả cho bản desktop. WebView2 trong pywebview tắt menu mặc định,
// nên người chỉ dùng chuột (không có bàn phím, màn hình cảm ứng) không có cách nào sao chép hay dán.
// Menu gắn cho trang chính và mọi iframe cùng nguồn (trình đọc PDF, khung chia đôi).

const TEXT_INPUT = /^(text|search|url|email|tel|password|)$/i;

/** Ô nhập chữ chứa phần tử el: { el, readOnly } hoặc null. Gồm input chữ, textarea và vùng contenteditable. */
export function editableOf(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && TEXT_INPUT.test(n.getAttribute('type') || ''))) {
      return { el: n, readOnly: !!(n.readOnly || n.disabled) };
    }
    if (n.isContentEditable) {
      let root = n;
      while (root.parentElement?.isContentEditable) root = root.parentElement;
      return { el: root, readOnly: false };
    }
  }
  return null;
}

/** Các mục của menu theo ngữ cảnh. Mảng rỗng thì không hiện menu. */
export function menuItems({ editable = false, readOnly = false, selected = false, link = '' } = {}) {
  const items = [];
  if (editable && !readOnly) {
    items.push(
      { id: 'cut', label: 'Cắt', key: 'Ctrl+X', disabled: !selected },
      { id: 'copy', label: 'Sao chép', key: 'Ctrl+C', disabled: !selected },
      { id: 'paste', label: 'Dán', key: 'Ctrl+V' },
      { sep: true },
      { id: 'selectAll', label: 'Chọn tất cả', key: 'Ctrl+A' },
    );
  } else if (editable || selected) {
    items.push({ id: 'copy', label: 'Sao chép', key: 'Ctrl+C', disabled: !selected });
    if (editable) items.push({ id: 'selectAll', label: 'Chọn tất cả', key: 'Ctrl+A' });
  }
  if (link) {
    if (items.length) items.push({ sep: true });
    items.push({ id: 'copyLink', label: 'Sao chép liên kết' });
  }
  return items;
}

const safeTop = () => { try { return window.top; } catch (_) { return null; } };
const bridge = () => window.pywebview?.api || safeTop()?.pywebview?.api || null;
const desktopMode = () => !!bridge() || /[?&]desktop=1\b/.test(location.search) || /[?&]desktop=1\b/.test(safeTop()?.location.search || '');

function selectedText(win, field) {
  if (field && 'selectionStart' in field && field.tagName !== 'DIV') {
    try { return field.value.slice(field.selectionStart, field.selectionEnd); } catch (_) { return ''; }
  }
  return String(win.getSelection?.() || '');
}

async function writeText(win, text) {
  try { await win.navigator.clipboard.writeText(text); return true; } catch (_) { /* thử cách cũ */ }
  const doc = win.document;
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  doc.body.appendChild(ta);
  ta.select();
  const ok = doc.execCommand('copy');
  ta.remove();
  return ok;
}

/** Ảnh .bmp (base64) từ clipboard của Windows -> File PNG, để các ô nhận ảnh dán (Chat, Sổ tay) dùng như Ctrl+V. */
async function bmpToPng(b64) {
  try {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/bmp' }));
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return blob ? new File([blob], `anh-dan-${Date.now()}.png`, { type: 'image/png' }) : null;
  } catch (_) {
    return null;
  }
}

async function readClipboard(win) {
  const api = bridge();
  if (api?.clipboard_read) {
    try {
      const r = await api.clipboard_read();
      return { text: r?.text || '', image: r?.bmp ? await bmpToPng(r.bmp) : null };
    } catch (_) { /* thử API của trình duyệt */ }
  }
  try { return { text: await win.navigator.clipboard.readText(), image: null }; } catch (_) { return { text: '', image: null }; }
}

/** Dán như Ctrl+V: phát sự kiện paste (để ô nào xử lý ảnh / định dạng riêng thì tự xử lý), không ai nhận thì chèn chữ. */
async function paste(win, field) {
  const { text, image } = await readClipboard(win);
  if (!text && !image) return;
  field.focus();
  const dt = new win.DataTransfer();
  if (text) dt.setData('text/plain', text);
  if (image) dt.items.add(image);
  let handled = false;
  try {
    handled = !field.dispatchEvent(new win.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  } catch (_) { /* trình duyệt không cho tạo ClipboardEvent kèm dữ liệu */ }
  if (!handled && text) insertText(win, field, text);
}

/** Chèn chữ vào chỗ con trỏ. execCommand giữ được Ctrl+Z, nhưng không chạy khi cửa sổ không giữ tiêu điểm: khi đó tự chèn. */
function insertText(win, field, text) {
  if (win.document.execCommand('insertText', false, text)) return;
  if (typeof field.setRangeText === 'function') {
    const start = field.selectionStart ?? field.value.length;
    field.setRangeText(text, start, field.selectionEnd ?? start, 'end');
  } else {
    const sel = win.getSelection();
    if (!sel.rangeCount || !field.contains(sel.anchorNode)) return;
    const r = sel.getRangeAt(0);
    r.deleteContents();
    const node = win.document.createTextNode(text);
    r.insertNode(node);
    r.setStartAfter(node);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  field.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
}

function selectAll(win, field) {
  field.focus();
  if (typeof field.select === 'function') { field.select(); return; }
  const r = win.document.createRange();
  r.selectNodeContents(field);
  const sel = win.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

/** Màu menu lấy theo giao diện của trang chính, kể cả khi menu mở trong iframe trình đọc PDF. */
function palette() {
  const root = (safeTop() || window).document.documentElement;
  const cs = getComputedStyle(root);
  const v = (name, fb) => cs.getPropertyValue(name).trim() || fb;
  return {
    bg: v('--surface', '#fff'), text: v('--text', '#111827'), muted: v('--muted', '#6b7280'), border: v('--border', '#e3e6eb'),
    hover: v('--accent-weak', '#eef0ff'), shadow: v('--shadow-md', '0 12px 28px -8px rgba(16,24,40,.18)'),
  };
}

function openMenu(win, x, y, items, run) {
  const doc = win.document;
  doc.querySelector('.pv-ctx')?.remove();
  const c = palette();
  const menu = doc.createElement('div');
  menu.className = 'pv-ctx';
  menu.setAttribute('role', 'menu');
  menu.style.cssText = `position:fixed;z-index:2147483647;min-width:190px;padding:5px;border-radius:10px;background:${c.bg};color:${c.text};`
    + `border:1px solid ${c.border};box-shadow:${c.shadow};font:13px/1.2 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;user-select:none`;
  for (const it of items) {
    if (it.sep) {
      const hr = doc.createElement('div');
      hr.style.cssText = `height:1px;margin:4px 6px;background:${c.border}`;
      menu.appendChild(hr);
      continue;
    }
    const b = doc.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.disabled = !!it.disabled;
    b.dataset.act = it.id;
    b.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:24px;width:100%;padding:7px 10px;border:0;border-radius:6px;`
      + `background:transparent;color:inherit;font:inherit;text-align:left;cursor:${it.disabled ? 'default' : 'pointer'};opacity:${it.disabled ? 0.45 : 1}`;
    b.innerHTML = `<span></span><span style="color:${c.muted};font-size:12px"></span>`;
    b.firstChild.textContent = it.label;
    b.lastChild.textContent = it.key || '';
    if (!it.disabled) {
      b.addEventListener('mouseenter', () => { b.style.background = c.hover; });
      b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; });
    }
    menu.appendChild(b);
  }
  // Giữ tiêu điểm và vùng chọn ở ô đang nhập: bấm vào menu không được làm mất chúng.
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    close();
    run(b.dataset.act);
  });
  doc.body.appendChild(menu);
  const { innerWidth: W, innerHeight: H } = win;
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, W - r.width - 4))}px`;
  menu.style.top = `${Math.max(4, y + r.height > H - 4 ? y - r.height : y)}px`;

  function close() {
    menu.remove();
    doc.removeEventListener('mousedown', outside, true);
    doc.removeEventListener('keydown', onKey, true);
    win.removeEventListener('blur', close);
    win.removeEventListener('resize', close);
    doc.removeEventListener('scroll', close, true);
  }
  function outside(e) { if (!menu.contains(e.target)) close(); }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
  doc.addEventListener('mousedown', outside, true);
  doc.addEventListener('keydown', onKey, true);
  win.addEventListener('blur', close);
  win.addEventListener('resize', close);
  doc.addEventListener('scroll', close, true);
  menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}

function onContextMenu(win, e) {
  if (e.defaultPrevented || e.target.closest?.('.pv-ctx')) return;
  const ed = editableOf(e.target);
  const field = ed?.el || null;
  const text = selectedText(win, field);
  const a = e.target.closest?.('a[href]');
  const href = a && !/^(javascript:|#)/i.test(a.getAttribute('href') || '') ? a.href : '';
  const items = menuItems({ editable: !!field, readOnly: !!ed?.readOnly, selected: !!text, link: href });
  if (!items.length) return;
  e.preventDefault();
  openMenu(win, e.clientX, e.clientY, items, async (act) => {
    const doc = win.document;
    if (act === 'copy') { if (!doc.execCommand('copy')) await writeText(win, text); }
    else if (act === 'cut') {
      field.focus();
      if (!doc.execCommand('cut') && await writeText(win, text)) doc.execCommand('delete');
    }
    else if (act === 'paste') await paste(win, field);
    else if (act === 'selectAll') selectAll(win, field);
    else if (act === 'copyLink') await writeText(win, href);
  });
}

function attachFrames(win) {
  const hook = (f) => {
    const go = () => { try { if (f.contentWindow?.document) installContextMenu(f.contentWindow, { force: true }); } catch (_) { /* iframe khác nguồn */ } };
    if (!f.__pvCtxHook) { f.__pvCtxHook = true; f.addEventListener('load', go); }
    go();
  };
  win.document.querySelectorAll('iframe').forEach(hook);
  new win.MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'IFRAME') hook(n);
      else n.querySelectorAll?.('iframe').forEach(hook);
    }
  }).observe(win.document.documentElement, { childList: true, subtree: true });
}

/** Gắn menu chuột phải cho một cửa sổ (và các iframe cùng nguồn bên trong). Chỉ bật ở bản desktop, trừ khi force. */
export function installContextMenu(win = window, { force = false } = {}) {
  if (!force && !desktopMode()) return false;
  if (win.__pvCtx) return true;
  win.__pvCtx = true;
  win.document.addEventListener('contextmenu', (e) => onContextMenu(win, e));
  attachFrames(win);
  return true;
}
