//! Windows-only helpers: drawing the mouse cursor into captures, OCR with the
//! built-in Windows.Media.Ocr engine, and synthetic scrolling for scroll capture.

use image::RgbaImage;

// ── Cursor ───────────────────────────────────────────────────────────────────

/// Draws the current mouse cursor onto `img`, whose top-left corner is at
/// (`origin_x`, `origin_y`) in physical screen coordinates. Does nothing if the
/// cursor is hidden or outside the image.
pub fn draw_cursor(img: &mut RgbaImage, origin_x: i32, origin_y: i32) {
    use windows::Win32::Graphics::Gdi::{DeleteObject, GetObjectW, BITMAP, HGDIOBJ};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorInfo, GetIconInfo, CURSORINFO, CURSOR_SHOWING, HICON, ICONINFO,
    };

    unsafe {
        let mut ci = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
        if GetCursorInfo(&mut ci).is_err() || (ci.flags.0 & CURSOR_SHOWING.0) == 0 {
            return;
        }
        let hicon = HICON(ci.hCursor.0);
        let mut ii = ICONINFO::default();
        if GetIconInfo(hicon, &mut ii).is_err() {
            return;
        }
        // Size: from the color bitmap, or the mask (double height: AND + XOR halves).
        let mut bm = BITMAP::default();
        let color = !ii.hbmColor.is_invalid();
        let src: HGDIOBJ = if color { ii.hbmColor.into() } else { ii.hbmMask.into() };
        GetObjectW(src, std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut _));
        let w = bm.bmWidth.max(1);
        let h = if color { bm.bmHeight } else { bm.bmHeight / 2 }.max(1);
        if !ii.hbmColor.is_invalid() { let _ = DeleteObject(ii.hbmColor.into()); }
        if !ii.hbmMask.is_invalid() { let _ = DeleteObject(ii.hbmMask.into()); }

        // Render on black and on white: the difference gives each pixel's alpha,
        // which also handles monochrome cursors (I-beam) that invert the screen.
        let (Some(on_black), Some(on_white)) = (render_icon(hicon, w, h, 0x00), render_icon(hicon, w, h, 0xFF)) else {
            return;
        };

        let x0 = ci.ptScreenPos.x - ii.xHotspot as i32 - origin_x;
        let y0 = ci.ptScreenPos.y - ii.yHotspot as i32 - origin_y;
        let (iw, ih) = (img.width() as i32, img.height() as i32);
        for y in 0..h {
            for x in 0..w {
                let (px, py) = (x0 + x, y0 + y);
                if px < 0 || py < 0 || px >= iw || py >= ih {
                    continue;
                }
                let i = ((y * w + x) * 4) as usize;
                // BGRA
                let b = [on_black[i + 2] as i32, on_black[i + 1] as i32, on_black[i] as i32];
                let wv = [on_white[i + 2] as i32, on_white[i + 1] as i32, on_white[i] as i32];
                let diff = ((wv[0] - b[0]) + (wv[1] - b[1]) + (wv[2] - b[2])) / 3;
                let a = (255 - diff).clamp(0, 255);
                if a == 0 {
                    continue;
                }
                let dst = img.get_pixel_mut(px as u32, py as u32);
                for c in 0..3 {
                    let src = (b[c] * 255 / a).clamp(0, 255);
                    dst[c] = ((src * a + dst[c] as i32 * (255 - a)) / 255) as u8;
                }
                dst[3] = dst[3].max(a as u8);
            }
        }
    }
}

/// Draws the icon into a 32-bit buffer pre-filled with `fill` (0x00 or 0xFF).
unsafe fn render_icon(hicon: windows::Win32::UI::WindowsAndMessaging::HICON, w: i32, h: i32, fill: u8) -> Option<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DrawIconEx, DI_NORMAL};

    let hdc = CreateCompatibleDC(None);
    if hdc.is_invalid() {
        return None;
    }
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h, // top-down rows
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
    let Ok(dib) = CreateDIBSection(Some(hdc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) else {
        let _ = DeleteDC(hdc);
        return None;
    };
    let len = (w * h * 4) as usize;
    let old = SelectObject(hdc, dib.into());
    std::ptr::write_bytes(bits as *mut u8, fill, len);
    let ok = DrawIconEx(hdc, 0, 0, hicon, w, h, 0, None, DI_NORMAL).is_ok();
    let out = ok.then(|| std::slice::from_raw_parts(bits as *const u8, len).to_vec());
    SelectObject(hdc, old);
    let _ = DeleteObject(dib.into());
    let _ = DeleteDC(hdc);
    out
}

// ── OCR ──────────────────────────────────────────────────────────────────────

#[derive(serde::Serialize)]
pub struct OcrLanguage {
    pub tag: String,
    pub name: String,
}

fn init_winrt() {
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    // Already-initialized threads return an error we can ignore.
    unsafe { let _ = RoInitialize(RO_INIT_MULTITHREADED); }
}

/// OCR languages installed in Windows (Settings > Time & language > Language).
pub fn ocr_languages() -> Result<Vec<OcrLanguage>, String> {
    use windows::Media::Ocr::OcrEngine;
    init_winrt();
    let langs = OcrEngine::AvailableRecognizerLanguages().map_err(|e| e.message().to_string())?;
    Ok(langs
        .into_iter()
        .filter_map(|l| Some(OcrLanguage { tag: l.LanguageTag().ok()?.to_string(), name: l.DisplayName().ok()?.to_string() }))
        .collect())
}

/// A recognized word and its box, in the pixels of the image given to the engine.
#[derive(serde::Serialize, Clone)]
pub struct OcrWord {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Recognizes text in a PNG. `lang` is a BCP-47 tag ("es", "en-US"); None uses
/// the user's profile languages. Lines are joined with newlines.
pub fn ocr(png: &[u8], lang: Option<String>) -> Result<String, String> {
    let lines = ocr_lines(png, lang)?;
    Ok(lines
        .iter()
        .map(|l| l.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n"))
}

/// Like `ocr`, but keeps each word's position: one Vec of words per line.
pub fn ocr_lines(png: &[u8], lang: Option<String>) -> Result<Vec<Vec<OcrWord>>, String> {
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    init_winrt();
    let run = || -> windows::core::Result<Vec<Vec<OcrWord>>> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(png)?;
        writer.StoreAsync()?.get()?;
        writer.FlushAsync()?.get()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        let decoder = BitmapDecoder::CreateAsync(&stream)?.get()?;
        let bitmap = decoder.GetSoftwareBitmapAsync()?.get()?;
        let bitmap = SoftwareBitmap::Convert(&bitmap, BitmapPixelFormat::Bgra8)?;
        let engine = match &lang {
            Some(tag) => OcrEngine::TryCreateFromLanguage(&Language::CreateLanguage(&HSTRING::from(tag.as_str()))?)?,
            None => OcrEngine::TryCreateFromUserProfileLanguages()?,
        };
        let result = engine.RecognizeAsync(&bitmap)?.get()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for word in line.Words()? {
                let r = word.BoundingRect()?;
                words.push(OcrWord { text: word.Text()?.to_string(), x: r.X, y: r.Y, w: r.Width, h: r.Height });
            }
            lines.push(words);
        }
        Ok(lines)
    };
    run().map_err(|e| {
        let msg = e.message().to_string();
        if msg.is_empty() { format!("OCR error {:?}", e.code()) } else { msg }
    })
}

/// Largest side the OCR engine accepts.
pub fn ocr_max_dimension() -> u32 {
    windows::Media::Ocr::OcrEngine::MaxImageDimension().unwrap_or(4096)
}

// ── Scrolling (scroll capture) ───────────────────────────────────────────────

pub fn cursor_pos() -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p).ok().map(|_| (p.x, p.y)) }
}

pub fn set_cursor_pos(x: i32, y: i32) {
    use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;
    unsafe { let _ = SetCursorPos(x, y); }
}

/// Moves the mouse to (x, y) and sends `notches` wheel steps (negative = down).
pub fn scroll_at(x: i32, y: i32, notches: i32) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT,
    };
    use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;
    unsafe {
        let _ = SetCursorPos(x, y);
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT { mouseData: (notches * 120) as u32, dwFlags: MOUSEEVENTF_WHEEL, ..Default::default() },
            },
        };
        SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

// ── Window rectangles (region overlay snapping) ──────────────────────────────

/// A visible top-level window's frame in physical screen pixels.
#[derive(Clone, Copy)]
pub struct WinRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Visible top-level windows, topmost first, with their real frame (the DWM
/// extended frame bounds: title bar included, invisible resize borders excluded).
/// Skips windows of `skip_pid` (our own), minimized, cloaked and empty ones.
pub fn visible_windows(skip_pid: u32) -> Vec<WinRect> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<HWND>);
        list.push(hwnd);
        BOOL(1)
    }

    let mut hwnds: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut hwnds as *mut _ as isize));
    }

    let mut out = Vec::new();
    for hwnd in hwnds {
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                continue;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == skip_pid {
                continue;
            }
            let mut cloaked = 0u32;
            if DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4).is_ok() && cloaked != 0 {
                continue;
            }
            let mut r = RECT::default();
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut r as *mut _ as *mut _,
                std::mem::size_of::<RECT>() as u32,
            )
            .is_err()
            {
                continue;
            }
            let (w, h) = (r.right - r.left, r.bottom - r.top);
            if w < 8 || h < 8 {
                continue;
            }
            out.push(WinRect { x: r.left, y: r.top, w, h });
        }
    }
    out
}

/// Keeps a window out of screenshots and recordings (Windows 10 2004+; older
/// versions just ignore it). Used for the recording frame and controls.
pub fn exclude_from_capture(hwnd: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
    unsafe {
        let _ = SetWindowDisplayAffinity(HWND(hwnd as *mut core::ffi::c_void), WDA_EXCLUDEFROMCAPTURE);
    }
}

// ── Fast region grabber (screen recording) ───────────────────────────────────

/// Grabs a desktop rectangle straight into a reusable 32-bit DIB (BGRA, top-down),
/// optionally scaled by GDI on the way and with the mouse cursor drawn in.
/// Much faster than capturing the whole monitor and cropping every frame.
pub struct ScreenGrabber {
    screen: windows::Win32::Graphics::Gdi::HDC,
    mem: windows::Win32::Graphics::Gdi::HDC,
    bmp: windows::Win32::Graphics::Gdi::HBITMAP,
    old: windows::Win32::Graphics::Gdi::HGDIOBJ,
    bits: *mut u8,
    src: (i32, i32, i32, i32),
    out: (i32, i32),
    cursor: bool,
}

impl ScreenGrabber {
    /// `src` = desktop rect (physical px); `out` = size of the frames produced.
    pub fn new(src: (i32, i32, i32, i32), out: (i32, i32), cursor: bool) -> Result<Self, String> {
        use windows::Win32::Graphics::Gdi::*;
        unsafe {
            let screen = GetDC(None);
            if screen.is_invalid() {
                return Err("GetDC failed".into());
            }
            let mem = CreateCompatibleDC(Some(screen));
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: out.0,
                    biHeight: -out.1, // negative = top-down rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let bmp = CreateDIBSection(Some(mem), &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
                .map_err(|e| e.message().to_string())?;
            let old = SelectObject(mem, bmp.into());
            if out != (src.2, src.3) {
                SetStretchBltMode(mem, HALFTONE);
                let _ = SetBrushOrgEx(mem, 0, 0, None);
            }
            Ok(Self { screen, mem, bmp, old, bits: bits as *mut u8, src, out, cursor })
        }
    }

    /// Captures a frame; the slice is valid until the next call.
    pub fn grab(&mut self) -> Result<&[u8], String> {
        use windows::Win32::Graphics::Gdi::*;
        use windows::Win32::UI::WindowsAndMessaging::{
            DrawIconEx, GetCursorInfo, GetIconInfo, CURSORINFO, CURSOR_SHOWING, DI_NORMAL, HICON, ICONINFO,
        };
        let (sx, sy, sw, sh) = self.src;
        let (ow, oh) = self.out;
        unsafe {
            let rop = ROP_CODE(SRCCOPY.0 | CAPTUREBLT.0);
            if (ow, oh) == (sw, sh) {
                BitBlt(self.mem, 0, 0, ow, oh, Some(self.screen), sx, sy, rop).map_err(|e| e.message().to_string())?;
            } else {
                let _ = StretchBlt(self.mem, 0, 0, ow, oh, Some(self.screen), sx, sy, sw, sh, rop);
            }
            if self.cursor {
                let mut ci = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
                if GetCursorInfo(&mut ci).is_ok() && (ci.flags.0 & CURSOR_SHOWING.0) != 0 {
                    let hicon = HICON(ci.hCursor.0);
                    let mut ii = ICONINFO::default();
                    if GetIconInfo(hicon, &mut ii).is_ok() {
                        if !ii.hbmColor.is_invalid() { let _ = DeleteObject(ii.hbmColor.into()); }
                        if !ii.hbmMask.is_invalid() { let _ = DeleteObject(ii.hbmMask.into()); }
                        let k = ow as f64 / sw as f64;
                        let x = ((ci.ptScreenPos.x - sx) as f64 * k) as i32 - ii.xHotspot as i32;
                        let y = ((ci.ptScreenPos.y - sy) as f64 * k) as i32 - ii.yHotspot as i32;
                        let _ = DrawIconEx(self.mem, x, y, hicon, 0, 0, 0, None, DI_NORMAL);
                    }
                }
            }
            let _ = GdiFlush();
            Ok(std::slice::from_raw_parts(self.bits, (ow * oh * 4) as usize))
        }
    }
}

impl Drop for ScreenGrabber {
    fn drop(&mut self) {
        use windows::Win32::Graphics::Gdi::*;
        unsafe {
            SelectObject(self.mem, self.old);
            let _ = DeleteObject(self.bmp.into());
            let _ = DeleteDC(self.mem);
            ReleaseDC(None, self.screen);
        }
    }
}

// ── Window focus (record a window picked from the list) ──────────────────────

/// Restores (if minimized) and brings a window to the front. Windows only lets
/// the foreground app hand focus over, so we briefly share input with it.
pub fn bring_to_front(hwnd: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, IsIconic, SetForegroundWindow, ShowWindow,
        SW_RESTORE,
    };
    let h = HWND(hwnd as *mut core::ffi::c_void);
    unsafe {
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        let fg = GetForegroundWindow();
        let fg_thread = GetWindowThreadProcessId(fg, None);
        let me = GetCurrentThreadId();
        let attached = fg_thread != 0 && fg_thread != me && AttachThreadInput(me, fg_thread, true).as_bool();
        let _ = SetForegroundWindow(h);
        let _ = BringWindowToTop(h);
        if attached {
            let _ = AttachThreadInput(me, fg_thread, false);
        }
    }
}

/// A window's visible frame (DWM extended bounds) in physical desktop pixels.
pub fn window_frame(hwnd: isize) -> Option<WinRect> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    let mut r = RECT::default();
    unsafe {
        DwmGetWindowAttribute(
            HWND(hwnd as *mut core::ffi::c_void),
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut r as *mut _ as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
        .ok()?;
    }
    let (w, h) = (r.right - r.left, r.bottom - r.top);
    (w > 0 && h > 0).then_some(WinRect { x: r.left, y: r.top, w, h })
}
