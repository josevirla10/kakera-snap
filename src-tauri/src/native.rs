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

/// Recognizes text in a PNG. `lang` is a BCP-47 tag ("es", "en-US"); None uses
/// the user's profile languages. Lines are joined with newlines.
pub fn ocr(png: &[u8], lang: Option<String>) -> Result<String, String> {
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    init_winrt();
    let run = || -> windows::core::Result<String> {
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
            lines.push(line.Text()?.to_string());
        }
        Ok(lines.join("\n"))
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
