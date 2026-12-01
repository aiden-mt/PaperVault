#!/usr/bin/env python3
"""PaperVault Desktop - mở ứng dụng trong cửa sổ riêng (không cần trình duyệt).

Dùng pywebview (WebView2 của Windows / WebKit trên macOS). Nếu chưa cài pywebview,
tự động rơi về chế độ "app window" của Chrome/Edge (cửa sổ không có thanh địa chỉ).

    pip install pywebview
    python desktop.py            # hoặc pythonw desktop.py để không hiện console
"""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path

import server  # cùng thư mục

APP_TITLE = "PaperVault"
# Khởi động cùng Windows (bộ cài ghi lệnh "PaperVault.exe --tray"): mở ẩn ở khay hệ thống, bấm biểu tượng để hiện cửa sổ.
START_IN_TRAY = "--tray" in sys.argv[1:]
APP_ICON = server.STATIC / "icons" / "papervault.ico"
WIN_FILE = server.DATA / "window.json"


def load_window_state():
    try:
        return json.loads(WIN_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_window_state(state):
    try:
        WIN_FILE.write_text(json.dumps(state), encoding="utf-8")
    except Exception:
        pass


def _virtual_screen():
    """(left, top, width, height) của toàn bộ màn hình (mọi màn hình gộp lại), None nếu không đọc được."""
    if not sys.platform.startswith("win"):
        return None
    try:
        import ctypes
        m = ctypes.windll.user32.GetSystemMetrics
        return m(76), m(77), m(78), m(79)  # SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN
    except Exception:
        return None


def _usable_geometry(st):
    """Kích thước và vị trí đã lưu, chỉ giữ khi hợp lệ: cửa sổ thu nhỏ có toạ độ -32000 (Windows) hoặc nằm ngoài
    mọi màn hình (đã rút màn hình phụ) thì bỏ vị trí để cửa sổ mở giữa màn hình."""
    w = max(900, min(int(st.get("width") or 1280), 10000))
    h = max(600, min(int(st.get("height") or 820), 10000))
    x, y = st.get("x"), st.get("y")
    ok = isinstance(x, int) and isinstance(y, int) and x > -10000 and y > -10000
    vs = _virtual_screen()
    if ok and vs:
        left, top, vw, vh = vs
        # Cần thấy được ít nhất 120 x 80 px của cửa sổ (đủ để kéo thanh tiêu đề).
        ok = x + w - 120 >= left and x + 120 <= left + vw and y >= top - 20 and y + 80 <= top + vh
    return w, h, (x if ok else None), (y if ok else None)


_window = None  # giữ ở module, KHÔNG gắn vào DesktopApi: pywebview duyệt đệ quy thuộc tính của js_api
_tray = None     # biểu tượng ở khay hệ thống (tray.py), None nếu không tạo được
_quitting = False


def close_action():
    """Bấm ✕: "ask" hỏi mỗi lần (thu xuống khay hay thoát), "tray" thu xuống khay (vẫn nhắc việc), "quit" thoát hẳn.
    Đổi trong Cài đặt → Ứng dụng, hoặc tick "Ghi nhớ lựa chọn" trong hộp thoại hỏi."""
    try:
        s = server.get_settings()
    except Exception:
        return "ask"
    a = s.get("closeAction")
    if a in ("ask", "tray", "quit"):
        return a
    return "quit" if s.get("closeToTray") is False else "ask"  # cài đặt cũ (trước khi có hộp thoại hỏi)


def hide_to_tray():
    """Ẩn cửa sổ xuống khay. Lần đầu báo cho người dùng biết app vẫn chạy ở đó."""
    if _window is None:
        return
    try:
        _window.hide()
    except Exception:
        pass
    st = load_window_state()
    if _tray is not None and _tray.ok and not st.get("trayHintShown"):
        _tray.notify("PaperVault vẫn đang chạy", "App thu xuống khay hệ thống để nhắc việc. Bấm biểu tượng để mở lại; chuột phải → Thoát để tắt hẳn.")
        save_window_state({**st, "trayHintShown": True})


def mark_quitting():
    """Windows sắp tắt / đăng xuất: cho cửa sổ đóng luôn, không hỏi, không thu xuống khay."""
    global _quitting
    _quitting = True


def show_window(hash_=""):
    """Hiện lại cửa sổ (từ khay / bấm thông báo), đưa lên trước và mở trang hash_ nếu có."""
    w = _window
    if w is None:
        return
    try:
        w.show()
        w.restore()
    except Exception:
        pass
    if sys.platform.startswith("win"):
        try:
            import ctypes
            hwnd = ctypes.windll.user32.FindWindowW(None, w.title)
            if hwnd:
                ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                ctypes.windll.user32.SetForegroundWindow(hwnd)
        except Exception:
            pass
    if hash_ and str(hash_).startswith("#/"):
        try:
            w.evaluate_js(f"window.pvShowHash ? window.pvShowHash({json.dumps(hash_)}) : (location.hash = {json.dumps(hash_)})")
        except Exception:
            pass


def quit_app():
    global _quitting
    _quitting = True
    if _tray:
        _tray.remove()
    # Đóng cửa sổ có thể bị kẹt (trang đang mở hộp thoại, WebView2 dọn dẹp lâu): quá 3 giây thì thoát hẳn.
    threading.Timer(3, lambda: os._exit(0)).start()
    try:
        if _window is not None:
            _window.destroy()
    except Exception:
        pass
    os._exit(0)


class DesktopApi:
    """Các hàm JS gọi được qua window.pywebview.api.*"""

    def app_info(self):
        return {
            "desktop": True,
            "frozen": server.FROZEN,
            "installed": server.INSTALLED,
            "dataDir": str(server.DATA),
            "configFile": str(server.HOME_DIR / "config.json"),
            "platform": sys.platform,
            "customTitleBar": _custom_titlebar["on"],
        }

    def window_action(self, action):
        """Nút cửa sổ vẽ trong app (thanh tiêu đề kính): min / max (phóng to ↔ thu về) / close / resize-<cạnh>.
        Trả về {"maximized": bool}."""
        return window_action(action)

    def pick_folder(self, start=""):
        import webview
        start_dir = start if start and Path(start).exists() else str(Path.home())
        res = _window.create_file_dialog(webview.FOLDER_DIALOG, directory=start_dir)
        if not res:
            return None
        return res[0] if isinstance(res, (list, tuple)) else res

    def pick_files(self, pdf_only=True):
        import webview
        types = ("PDF (*.pdf)",) if pdf_only else ("Tất cả (*.*)",)
        res = _window.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=True, file_types=types)
        return list(res or [])

    def save_file(self, filename, data_b64, label=""):
        """Hộp thoại "Lưu thành" của hệ điều hành rồi ghi file. Trả về đường dẫn đã lưu, None nếu người dùng huỷ."""
        import base64
        import re
        import webview
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "-", str(filename or "papervault.txt")).strip() or "papervault.txt"
        ext = Path(name).suffix.lower()
        desc = re.sub(r"[^\w ]+", " ", label or ext[1:].upper()).strip() or "File"
        types = (f"{desc} (*{ext})", "Tất cả (*.*)") if re.fullmatch(r"\.\w+", ext or "") else ("Tất cả (*.*)",)
        state = load_window_state()
        start = state.get("saveDir") or str(Path.home() / "Downloads")
        res = _window.create_file_dialog(webview.FileDialog.SAVE, directory=start if Path(start).exists() else "", save_filename=name, file_types=types)
        if not res:
            return None
        path = Path(res if isinstance(res, str) else res[0])
        if ext and not path.suffix:
            path = path.with_suffix(ext)
        path.write_bytes(base64.b64decode(data_b64))
        state["saveDir"] = str(path.parent)
        save_window_state(state)
        return str(path)

    def reveal_file(self, path):
        """Mở thư mục chứa file và chọn sẵn file đó."""
        p = Path(path)
        if sys.platform.startswith("win"):
            subprocess.Popen(["explorer", "/select,", str(p)])
        else:
            self.open_path(str(p.parent))
        return True

    def read_file_base64(self, path):
        import base64
        p = Path(path)
        if not p.exists() or p.stat().st_size > 64 * 1024 * 1024:
            return None
        return {"name": p.name, "base64": base64.b64encode(p.read_bytes()).decode("ascii"), "size": p.stat().st_size}

    def set_data_dir(self, path, move=False):
        """Ghi dataDir vào config.json. move=True: copy dữ liệu hiện tại sang thư mục mới (nếu nơi đó chưa có DB)."""
        target = Path(path).expanduser().resolve()
        target.mkdir(parents=True, exist_ok=True)
        if move and not (target / "papervault.db").exists() and server.DB_PATH.exists():
            shutil.copy2(server.DB_PATH, target / "papervault.db")
            if server.PDF_DIR.exists():
                shutil.copytree(server.PDF_DIR, target / "pdfs", dirs_exist_ok=True)
        cfg_file = server.HOME_DIR / "config.json"
        cfg_file.parent.mkdir(parents=True, exist_ok=True)
        cfg = {}
        if cfg_file.exists():
            try:
                cfg = json.loads(cfg_file.read_text(encoding="utf-8"))
            except Exception:
                cfg = {}
        cfg["dataDir"] = str(target)
        cfg_file.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
        return {"dataDir": str(target), "configFile": str(cfg_file)}

    def open_path(self, path):
        p = str(path)
        if sys.platform.startswith("win"):
            os.startfile(p)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", p])
        else:
            subprocess.Popen(["xdg-open", p])
        return True

    def open_url(self, url):
        webbrowser.open(url)
        return True

    def attention(self):
        """Nháy nút app trên thanh tác vụ (nhắc việc) khi cửa sổ không ở trước."""
        if not sys.platform.startswith("win") or _window is None:
            return False
        try:
            import ctypes
            from ctypes import wintypes

            class FLASHWINFO(ctypes.Structure):
                _fields_ = [("cbSize", wintypes.UINT), ("hwnd", wintypes.HWND), ("dwFlags", wintypes.DWORD), ("uCount", wintypes.UINT), ("dwTimeout", wintypes.DWORD)]
            hwnd = ctypes.windll.user32.FindWindowW(None, _window.title)
            if not hwnd:
                return False
            # FLASHW_ALL | FLASHW_TIMERNOFG: nháy tới khi người dùng mở cửa sổ
            info = FLASHWINFO(ctypes.sizeof(FLASHWINFO), hwnd, 0x03 | 0x0C, 0, 0)
            ctypes.windll.user32.FlashWindowEx(ctypes.byref(info))
            return True
        except Exception:
            return False

    def clipboard_read(self):
        """Nội dung clipboard cho lệnh Dán của menu chuột phải (WebView2 không cho trang tự đọc clipboard).
        Trả về {"text": chữ, "bmp": ảnh dạng file .bmp mã hoá base64 hoặc ""}."""
        return read_clipboard()

    def title_bar(self, bg="", fg="", dark=False, border="", glass=False):
        """Tô thanh tiêu đề của cửa sổ cùng màu với thanh trên cùng của app thay vì màu mặc định của Windows.
        bg / fg / border dạng "#rrggbb". glass: dùng vật liệu kính Acrylic của Windows 11 cho thanh tiêu đề và nút cửa sổ.
        Windows 11 nhận màu tuỳ ý. Windows 10 chỉ đổi được sáng / tối."""
        return set_title_bar(bg, fg, dark, border, glass)

    def notify(self, title, body="", hash_=""):
        """Thông báo của Windows (qua biểu tượng khay); bấm thông báo thì mở app tới trang hash_. False nếu không có khay."""
        if _tray is None or not _tray.ok:
            return False
        return _tray.notify(title, body, on_click=lambda: show_window(hash_))

    def tray_info(self):
        return {"tray": bool(_tray and _tray.ok), "closeAction": close_action()}

    def close_choice(self, action):
        """Trả lời hộp thoại "Đóng PaperVault?": "tray" thu xuống khay, "quit" thoát hẳn, khác thì giữ cửa sổ."""
        if action == "tray":
            hide_to_tray()
        elif action == "quit":
            threading.Timer(0.15, quit_app).start()  # để lời gọi từ JS trả về trước khi tiến trình thoát
        return True

    def restart(self):
        """Khởi động lại tiến trình (sau khi đổi thư mục dữ liệu)."""
        exe = sys.executable
        args = [exe] + ([] if server.FROZEN else [str(Path(__file__).resolve())])
        subprocess.Popen(args, cwd=str(server.BASE))
        if _tray:
            _tray.remove()
        os._exit(0)

    def quit(self):
        quit_app()


LOCK_FILE = server.DATA / "app.lock"
WEBVIEW_DIR = server.DATA / "webview"


def dib_to_bmp(dib):
    """Ảnh CF_DIB của clipboard (BITMAPINFO + điểm ảnh) -> file .bmp đầy đủ: thêm BITMAPFILEHEADER 14 byte."""
    import struct
    if len(dib) < 40:
        return b""
    size, _, _, _, bits, compression = struct.unpack_from("<IiiHHI", dib, 0)
    colors = struct.unpack_from("<I", dib, 32)[0] if size >= 36 else 0
    masks = 12 if size == 40 and compression == 3 else 0  # BI_BITFIELDS: ba mặt nạ màu nằm sau header
    table = (colors or (1 << bits)) * 4 if bits <= 8 else colors * 4
    offset = 14 + size + masks + table
    return b"BM" + struct.pack("<IHHI", 14 + len(dib), 0, 0, offset) + dib


def read_clipboard():
    out = {"text": "", "bmp": ""}
    if not sys.platform.startswith("win"):
        return out
    import base64
    import ctypes
    import time
    from ctypes import wintypes
    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.OpenClipboard.argtypes = [wintypes.HWND]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalSize.restype = ctypes.c_size_t
    kernel32.GlobalSize.argtypes = [wintypes.HGLOBAL]
    for _ in range(10):  # ứng dụng khác đang giữ clipboard thì chờ một chút
        if user32.OpenClipboard(None):
            break
        time.sleep(0.03)
    else:
        return out
    try:
        h = user32.GetClipboardData(13)  # CF_UNICODETEXT
        if h:
            p = kernel32.GlobalLock(h)
            if p:
                try:
                    out["text"] = ctypes.wstring_at(p)
                finally:
                    kernel32.GlobalUnlock(h)
        h = user32.GetClipboardData(8)  # CF_DIB
        if h:
            p = kernel32.GlobalLock(h)
            if p:
                try:
                    n = kernel32.GlobalSize(h)
                    if 0 < n <= 60 * 1024 * 1024:
                        out["bmp"] = base64.b64encode(dib_to_bmp(ctypes.string_at(p, n))).decode("ascii")
                finally:
                    kernel32.GlobalUnlock(h)
    finally:
        user32.CloseClipboard()
    return out


_custom_titlebar = {"on": False, "proc": None, "old": None}


def _frame_inset(hwnd):
    """Độ dày viền kéo giãn (theo DPI của cửa sổ): cửa sổ phóng to tràn ra ngoài màn hình đúng chừng này."""
    import ctypes
    u = ctypes.windll.user32
    try:
        dpi = u.GetDpiForWindow(hwnd)
        return u.GetSystemMetricsForDpi(33, dpi) + u.GetSystemMetricsForDpi(92, dpi)  # SM_CYFRAME + SM_CXPADDEDBORDER
    except Exception:
        return u.GetSystemMetrics(33) + u.GetSystemMetrics(92)


def install_custom_titlebar(window):
    """Thanh tiêu đề do app tự vẽ (kính, theo màu giao diện) thay cho thanh tiêu đề của Windows.
    Giữ khung Windows để vẫn có viền kéo giãn, bóng, góc bo, Snap và phím Win+mũi tên: chỉ bỏ phần tiêu đề phía trên
    bằng cách xử lý WM_NCCALCSIZE. Kéo cửa sổ / bấm đúp / chuột phải dùng vùng `app-region: drag` của WebView2.
    Lỗi bất kỳ thì giữ nguyên thanh tiêu đề của Windows. Tắt bằng biến môi trường PV_NATIVE_TITLEBAR=1."""
    if not sys.platform.startswith("win") or os.environ.get("PV_NATIVE_TITLEBAR") or _custom_titlebar["on"]:
        return False
    try:
        import ctypes
        from ctypes import wintypes
        from System import Action  # pythonnet, có sẵn khi pywebview chạy bằng WinForms

        form = window.native
        hwnd = int(form.Handle.ToInt64())

        def enable_regions():
            core = form.webview.CoreWebView2
            if not core.Settings.IsNonClientRegionSupportEnabled:
                core.Settings.IsNonClientRegionSupportEnabled = True
                core.Reload()  # tuỳ chọn này chỉ có hiệu lực từ lần tải trang kế tiếp
        form.Invoke(Action(enable_regions))

        u = ctypes.windll.user32
        LRESULT = ctypes.c_ssize_t
        WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
        u.CallWindowProcW.restype = LRESULT
        u.CallWindowProcW.argtypes = [ctypes.c_void_p, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        u.SetWindowLongPtrW.restype = ctypes.c_void_p
        u.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_void_p]

        class NCCALCSIZE_PARAMS(ctypes.Structure):
            _fields_ = [("rgrc", wintypes.RECT * 3), ("lppos", ctypes.c_void_p)]

        debug = bool(os.environ.get("PV_TB_DEBUG"))

        def proc(h, msg, wp, lp):
            if debug and msg in (0x00A1, 0x00A3, 0x0112, 0x0084, 0x0231, 0x0214):
                print(f"[tb] msg={msg:#06x} wp={wp:#x} lp={lp:#x}", flush=True)
            if msg == 0x0083 and wp:  # WM_NCCALCSIZE: để Windows tính viền như thường rồi trả lại phần tiêu đề cho app
                params = ctypes.cast(lp, ctypes.POINTER(NCCALCSIZE_PARAMS)).contents
                top = params.rgrc[0].top
                u.CallWindowProcW(_custom_titlebar["old"], h, msg, wp, lp)
                params.rgrc[0].top = top + (_frame_inset(h) if u.IsZoomed(h) else 0)
                return 0
            return u.CallWindowProcW(_custom_titlebar["old"], h, msg, wp, lp)

        cb = WNDPROC(proc)
        _custom_titlebar["proc"] = cb  # giữ tham chiếu, không thì bị thu gom rác làm sập app
        _custom_titlebar["old"] = u.SetWindowLongPtrW(hwnd, -4, ctypes.cast(cb, ctypes.c_void_p))  # GWLP_WNDPROC
        u.SetWindowPos(hwnd, None, 0, 0, 0, 0, 0x0027)  # SWP_FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER
        _custom_titlebar["on"] = True
        try:  # báo trang vẽ thanh tiêu đề + nút cửa sổ (trang tải lại thì tự hỏi app_info)
            window.evaluate_js("window.pvCustomTitleBar && window.pvCustomTitleBar(true)")
        except Exception:
            pass
        return True
    except Exception as e:
        print("[title-bar] giữ thanh tiêu đề của Windows:", repr(e))
        return False


def window_action(action):
    import ctypes
    u = ctypes.windll.user32
    hwnd = _window_hwnd()
    if not hwnd:
        return {"maximized": False}
    if action == "min":
        u.ShowWindow(hwnd, 6)  # SW_MINIMIZE
    elif action == "max":
        u.ShowWindow(hwnd, 9 if u.IsZoomed(hwnd) else 3)  # SW_RESTORE / SW_MAXIMIZE
    elif action == "close":
        u.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE: đi qua hỏi thu xuống khay / thoát như nút ✕ của Windows
    elif action.startswith("resize-"):
        # Cạnh trên không còn viền của Windows: kéo dải mỏng ở mép trên trong app thì nhờ Windows chạy vòng kéo giãn
        ht = {"top": 12, "topleft": 13, "topright": 14}.get(action[7:])  # HTTOP / HTTOPLEFT / HTTOPRIGHT
        if ht and not u.IsZoomed(hwnd):
            from ctypes import wintypes
            from System import Action
            pt = wintypes.POINT()
            u.GetCursorPos(ctypes.byref(pt))
            lp = (pt.y & 0xFFFF) << 16 | (pt.x & 0xFFFF)

            def start():  # chạy trên luồng giao diện: nhả chuột khỏi WebView rồi để Windows chạy vòng kéo giãn như ở viền thật
                u.ReleaseCapture()
                u.SendMessageW(hwnd, 0x00A1, ht, lp)  # WM_NCLBUTTONDOWN
            _window.native.BeginInvoke(Action(start))
    return {"maximized": bool(u.IsZoomed(hwnd))}


def _window_hwnd():
    """Handle của cửa sổ app: lấy thẳng từ Form của pywebview, không được thì tìm theo tiêu đề."""
    if _window is None:
        return 0
    try:
        return int(_window.native.Handle.ToInt64())
    except Exception:
        pass
    try:
        import ctypes
        return ctypes.windll.user32.FindWindowW(None, _window.title) or 0
    except Exception:
        return 0


def _colorref(hex_color):
    """"#rrggbb" -> COLORREF 0x00BBGGRR của Windows, None nếu chuỗi không hợp lệ."""
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(hex_color or "").strip())
    if not m:
        return None
    r, g, b = (int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4))
    return (b << 16) | (g << 8) | r


def set_title_bar(bg="", fg="", dark=False, border="", glass=False):
    if not sys.platform.startswith("win"):
        return False
    hwnd = _window_hwnd()
    if not hwnd:
        return False
    try:
        import ctypes
        dwm = ctypes.windll.dwmapi

        def put(attr, value):
            v = ctypes.c_int(value)
            return dwm.DwmSetWindowAttribute(ctypes.c_void_p(hwnd), attr, ctypes.byref(v), ctypes.sizeof(v)) == 0

        # Nút thu nhỏ / phóng to / đóng theo sáng / tối. 20 từ Windows 10 20H1, 19 cho các bản trước đó.
        if not put(20, 1 if dark else 0):
            put(19, 1 if dark else 0)
        # DWMWA_SYSTEMBACKDROP_TYPE (Windows 11 22H2+): 3 = Acrylic (kính mờ), 1 = không. Kính thì để màu thanh tiêu đề
        # về mặc định (0xFFFFFFFF) cho lớp Acrylic hiện ra, chữ và nút theo sáng / tối.
        put(38, 3 if glass else 1)
        if glass:
            ok = False
            for attr in (35, 36, 34):
                ok = put(attr, 0xFFFFFFFF) or ok
            return ok
        ok = False
        for attr, color in ((35, bg), (36, fg), (34, border or bg)):  # CAPTION_COLOR, TEXT_COLOR, BORDER_COLOR (Windows 11)
            c = _colorref(color)
            if c is not None:
                ok = put(attr, c) or ok
        return ok
    except Exception as e:
        print("[title-bar]", repr(e))
        return False


def instance_running():
    """Trả về URL của bản PaperVault đang chạy (theo app.lock), hoặc None."""
    try:
        info = json.loads(LOCK_FILE.read_text(encoding="utf-8"))
        import urllib.request
        with urllib.request.urlopen(f"{info['url']}api/health", timeout=1.5) as r:
            if json.loads(r.read()).get("ok"):
                return info["url"]
    except Exception:
        pass
    return None


def cleanup_orphan_webview():
    """Lần chạy trước bị tắt đột ngột có thể để lại msedgewebview2.exe giữ thư mục webview -> WebView2 báo 'resource in use'."""
    if not sys.platform.startswith("win"):
        return
    try:
        ps = ("Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | "
              f"Where-Object {{ $_.CommandLine -like '*{str(WEBVIEW_DIR).replace(chr(39), chr(39) * 2)}*' }} | "
              "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }")
        subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps], timeout=15,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), capture_output=True)
    except Exception:
        pass


def notify(title, msg):
    if sys.platform.startswith("win"):
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, msg, title, 0x40)
            return
        except Exception:
            pass
    print(f"{title}: {msg}")


def run_server_thread():
    # Cổng cố định (mặc định 8765, đổi bằng PV_PORT hoặc "port" trong config.json). Cổng phải giữ nguyên giữa các lần mở
    # app: trình duyệt nhớ localStorage (giao diện, bố cục chia đôi, ô "Bắt đầu"…) theo địa chỉ http://127.0.0.1:<cổng>,
    # đổi cổng là mất hết. 8765 cũng là địa chỉ extension dùng để đẩy paper sang app. Cổng bận thì thử vài cổng kế tiếp,
    # cuối cùng mới để hệ điều hành chọn.
    want = server.PORT
    srv = url = None
    for port in [want, *range(want + 1, want + 6), 0]:
        try:
            srv, url = server.start_server(port=port)
            break
        except OSError:
            continue
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, url


def set_app_id():
    """Cho Windows biết đây là app riêng: taskbar hiện logo PaperVault thay vì biểu tượng python.exe."""
    if sys.platform.startswith("win"):
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("PaperVault.Desktop")
        except Exception:
            pass


def start_tray():
    global _tray
    if not sys.platform.startswith("win"):
        return
    try:
        import tray
        t = tray.Tray(APP_ICON if APP_ICON.exists() else None, tip="PaperVault · bấm để mở, chuột phải để thoát",
                      on_open=show_window, on_quit=quit_app, on_session_end=mark_quitting)
        if t.start():
            _tray = t
    except Exception as e:
        print("Không tạo được biểu tượng khay:", e)


def run_pywebview(url):
    global _window
    import webview

    set_app_id()

    api = DesktopApi()
    st = load_window_state()
    width, height, x, y = _usable_geometry(st)
    window = webview.create_window(
        APP_TITLE, url + "?desktop=1",
        js_api=api,
        width=width, height=height,
        x=x, y=y,
        min_size=(900, 600),
        text_select=True,
        zoomable=True,
        hidden=START_IN_TRAY,
    )
    _window = window

    def on_closing():
        try:
            # Đang thu nhỏ (Windows đặt toạ độ -32000) thì không lưu vị trí / kích thước, giữ lần lưu trước.
            if (window.x or 0) > -10000 and (window.y or 0) > -10000 and (window.width or 0) >= 300:
                save_window_state({**load_window_state(), "width": window.width, "height": window.height, "x": window.x, "y": window.y})
        except Exception:
            pass
        if _quitting or _tray is None or not _tray.ok:
            return None
        action = close_action()
        if action == "quit":
            return None
        if action == "tray":
            hide_to_tray()
            return False

        # Hỏi trong app (thu xuống khay / thoát, có ô ghi nhớ). Gọi JS ở luồng khác: sự kiện closing chạy trên luồng
        # giao diện, gọi evaluate_js ngay tại đây sẽ treo. Trang không trả lời được thì thu xuống khay cho an toàn.
        def ask():
            try:
                window.restore()  # đóng từ thanh tác vụ khi đang thu nhỏ: hiện cửa sổ để thấy hộp thoại
            except Exception:
                pass
            try:
                ok = window.evaluate_js("window.pvAskClose ? (window.pvAskClose(), true) : false")
            except Exception as e:
                print("[close] không hỏi được trong trang:", repr(e))
                ok = False
            if not ok:
                ask_native()

        def ask_native():
            """Trang chưa tải xong / bị lỗi: hỏi bằng hộp thoại của Windows (Có = khay, Không = thoát, Huỷ = ở lại)."""
            try:
                import ctypes
                hwnd = ctypes.windll.user32.FindWindowW(None, window.title)
                msg = "Thu PaperVault xuống khay hệ thống (vẫn nhắc việc)?\n\nCó: thu xuống khay · Không: thoát hẳn · Huỷ: ở lại"
                r = ctypes.windll.user32.MessageBoxW(hwnd, msg, "Đóng PaperVault?", 0x03 | 0x20)  # MB_YESNOCANCEL | MB_ICONQUESTION
            except Exception:
                r = 6
            if r == 6:
                hide_to_tray()
            elif r == 7:
                quit_app()

        threading.Thread(target=ask, daemon=True).start()
        return False

    def on_closed():
        if _tray:
            _tray.remove()
        os._exit(0)

    def on_loaded():
        if not _custom_titlebar["on"]:
            threading.Thread(target=install_custom_titlebar, args=(window,), daemon=True).start()

    window.events.loaded += on_loaded
    window.events.closing += on_closing
    window.events.closed += on_closed
    start_tray()

    def show_if_no_tray():
        if _tray is None or not _tray.ok:  # không có khay thì không có chỗ mở lại cửa sổ ẩn
            show_window()

    webview.start(show_if_no_tray if START_IN_TRAY else None, debug=bool(os.environ.get("PV_DEBUG")), private_mode=False, storage_path=str(WEBVIEW_DIR),
                  icon=str(APP_ICON) if APP_ICON.exists() else None)


def run_browser_app_mode(url):
    """Dự phòng: mở Chrome/Edge ở chế độ --app (cửa sổ riêng, không thanh địa chỉ)."""
    candidates = []
    if sys.platform.startswith("win"):
        pf = [os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), os.environ.get("LocalAppData", "")]
        for base in pf:
            candidates += [Path(base) / "Microsoft/Edge/Application/msedge.exe", Path(base) / "Google/Chrome/Application/chrome.exe"]
    elif sys.platform == "darwin":
        candidates += [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]
    else:
        candidates += [Path(p) for p in (shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("microsoft-edge")) if p]
    for exe in candidates:
        if exe and Path(exe).exists():
            profile = server.DATA / "browser-profile"
            proc = subprocess.Popen([str(exe), f"--app={url}?desktop=0", "--window-size=1280,820", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check"])
            proc.wait()
            return True
    return False


def main():
    running = instance_running()
    if running:
        if START_IN_TRAY:
            return
        notify("PaperVault", f"PaperVault đang chạy rồi ({running}). Hãy dùng cửa sổ đang mở.")
        webbrowser.open(running) if os.environ.get("PV_OPEN_EXISTING") else None
        return
    cleanup_orphan_webview()
    srv, url = run_server_thread()
    try:
        LOCK_FILE.write_text(json.dumps({"url": url, "pid": os.getpid()}), encoding="utf-8")
    except Exception:
        pass
    print(f"PaperVault Desktop · {url} · dữ liệu: {server.DATA}")
    try:
        import webview  # noqa: F401
        has_webview = True
    except ImportError:
        has_webview = False
    if has_webview:
        run_pywebview(url)
    else:
        print("Chưa cài pywebview (pip install pywebview) - dùng cửa sổ app của Chrome/Edge.")
        if not run_browser_app_mode(url):
            webbrowser.open(url)
            print("Không tìm thấy Chrome/Edge, đã mở trong trình duyệt mặc định. Nhấn Ctrl+C để thoát.")
            try:
                threading.Event().wait()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    main()
