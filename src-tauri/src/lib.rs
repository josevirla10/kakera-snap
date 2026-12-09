#[cfg(windows)]
mod native;
#[cfg(windows)]
mod gpu_capture;
mod audio;
mod pdf;
mod recorder;

use base64::{engine::general_purpose, Engine};
use std::collections::HashMap;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(serde::Serialize)]
struct MonitorInfo {
    index: usize,
    name: String,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    is_primary: bool,
    scale: f32,
}

#[derive(serde::Serialize)]
struct WindowInfo {
    id: u32,
    title: String,
    app_name: String,
    minimized: bool,
}

// ── Shared state ─────────────────────────────────────────────────────────────

/// A rectangle in an overlay's CSS pixels (window snapping targets).
#[derive(serde::Serialize, Clone)]
struct CssRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// What one region overlay (one per monitor) needs: its frozen screenshot, where
/// its monitor sits on the desktop, and the windows it can snap to.
#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OverlayInfo {
    screenshot: String,
    /// Monitor's top-left corner in physical desktop pixels.
    origin_x: i32,
    origin_y: i32,
    /// Visible windows on this monitor, topmost first, in the overlay's CSS pixels.
    windows: Vec<CssRect>,
    /// "capture" (default) or "scroll" (pick the area to scroll-capture).
    mode: String,
}

/// Overlay window label → its info, while a region selection is open.
struct OverlayState(Mutex<HashMap<String, OverlayInfo>>);

/// The screen recording in progress, if any.
struct RecordingState(Mutex<Option<recorder::Recording>>);

/// Pinned image window label → the image it shows.
struct PinState(Mutex<HashMap<String, String>>);

/// Numbers tool windows (pins, rulers...) so each gets a unique label.
static TOOL_COUNTER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

fn next_tool_label(kind: &str) -> String {
    let n = TOOL_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    format!("tool-{kind}-{n}")
}

// ── Helpers ───────────────────────────────────────────────────────────────────

fn encode_rgba_image(image: image::RgbaImage) -> Result<String, String> {
    let dyn_img = image::DynamicImage::ImageRgba8(image);
    let mut cursor = Cursor::new(Vec::new());
    dyn_img
        .write_to(&mut cursor, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    let b64 = general_purpose::STANDARD.encode(cursor.into_inner());
    Ok(format!("data:image/png;base64,{}", b64))
}

/// Draws the mouse cursor onto a capture whose top-left is at (x, y) on screen.
fn with_cursor(mut image: image::RgbaImage, cursor: Option<bool>, x: i32, y: i32) -> image::RgbaImage {
    #[cfg(windows)]
    if cursor.unwrap_or(false) {
        native::draw_cursor(&mut image, x, y);
    }
    #[cfg(not(windows))]
    let _ = (cursor, x, y);
    image
}

fn capture_monitor_image(m: &xcap::Monitor, cursor: Option<bool>) -> Result<image::RgbaImage, String> {
    let image = m.capture_image().map_err(|e| e.to_string())?;
    let (x, y) = (m.x().unwrap_or(0), m.y().unwrap_or(0));
    Ok(with_cursor(image, cursor, x, y))
}

fn primary_monitor() -> Result<xcap::Monitor, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    monitors
        .into_iter()
        .find(|m| m.is_primary().unwrap_or(false))
        .ok_or_else(|| "No monitor found".to_string())
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = win.hide();
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[tauri::command]
fn get_monitors() -> Result<Vec<MonitorInfo>, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    monitors
        .iter()
        .enumerate()
        .map(|(i, m)| {
            Ok(MonitorInfo {
                index: i,
                name: m.name().map_err(|e| e.to_string())?.to_string(),
                width: m.width().map_err(|e| e.to_string())?,
                height: m.height().map_err(|e| e.to_string())?,
                x: m.x().map_err(|e| e.to_string())?,
                y: m.y().map_err(|e| e.to_string())?,
                is_primary: m.is_primary().map_err(|e| e.to_string())?,
                scale: m.scale_factor().map_err(|e| e.to_string())?,
            })
        })
        .collect()
}

#[tauri::command]
fn capture_fullscreen(cursor: Option<bool>) -> Result<String, String> {
    let monitor = primary_monitor()?;
    encode_rgba_image(capture_monitor_image(&monitor, cursor)?)
}

#[tauri::command]
fn capture_monitor(index: usize, cursor: Option<bool>) -> Result<String, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    let monitor = monitors
        .into_iter()
        .nth(index)
        .ok_or_else(|| format!("Monitor {} not found", index))?;
    encode_rgba_image(capture_monitor_image(&monitor, cursor)?)
}

#[tauri::command]
fn capture_all_monitors(cursor: Option<bool>) -> Result<Vec<String>, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    monitors
        .iter()
        .map(|m| encode_rgba_image(capture_monitor_image(m, cursor)?))
        .collect()
}

#[tauri::command]
/// Open windows with a title. `include_minimized` (recording from the list) also
/// lists minimized ones, which get restored when picked. Our own windows are skipped.
fn get_windows(include_minimized: Option<bool>) -> Result<Vec<WindowInfo>, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let own = std::process::id();
    let infos = windows
        .iter()
        .filter_map(|w| {
            let title = w.title().ok()?;
            let app_name = w.app_name().ok()?;
            let minimized = w.is_minimized().unwrap_or(false);
            if title.trim().is_empty() || (minimized && !include_minimized.unwrap_or(false)) || w.pid().ok()? == own {
                return None;
            }
            Some(WindowInfo { id: w.id().ok()?, title, app_name, minimized })
        })
        .collect();
    Ok(infos)
}

/// Brings a listed window to the front (restoring it if minimized), waits for it
/// to settle, and returns its frame so it can be recorded.
#[tauri::command]
async fn focus_window_for_recording(id: u32) -> Result<PixelRect, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            native::bring_to_front(id as isize);
            // Restore / focus animations take a moment.
            std::thread::sleep(std::time::Duration::from_millis(350));
            native::window_frame(id as isize)
                .map(|r| PixelRect { x: r.x, y: r.y, w: r.w as u32, h: r.h as u32 })
                .ok_or_else(|| "Window not found".to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err("Only available on Windows".into())
    }
}

#[tauri::command]
fn capture_window_by_id(id: u32, cursor: Option<bool>) -> Result<String, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let window = windows
        .into_iter()
        .find(|w| w.id().map(|wid| wid == id).unwrap_or(false))
        .ok_or_else(|| format!("Window {} not found", id))?;
    let image = window.capture_image().map_err(|e| e.to_string())?;
    let (x, y) = (window.x().unwrap_or(0), window.y().unwrap_or(0));
    encode_rgba_image(with_cursor(image, cursor, x, y))
}

static SYSTEM_FONTS: OnceLock<Vec<String>> = OnceLock::new();

/// Installed font family names (system-wide and per-user), sorted and deduplicated.
/// Scanning parses every font file, so it runs off the main thread and is cached.
#[tauri::command]
async fn list_system_fonts() -> Result<Vec<String>, String> {
    if let Some(fonts) = SYSTEM_FONTS.get() {
        return Ok(fonts.clone());
    }
    let fonts = tauri::async_runtime::spawn_blocking(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        let mut names: Vec<String> = db
            .faces()
            .filter_map(|face| {
                // Prefer the English family name; that's the one the webview resolves.
                let name = face
                    .families
                    .iter()
                    .find(|(_, lang)| *lang == fontdb::Language::English_UnitedStates)
                    .or_else(|| face.families.first())
                    .map(|(name, _)| name.trim().to_string())?;
                // '@'-prefixed families are vertical-text variants of CJK fonts.
                (!name.is_empty() && !name.starts_with('@')).then_some(name)
            })
            .collect();
        names.sort_by_key(|n| n.to_lowercase());
        names.dedup();
        names
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(SYSTEM_FONTS.get_or_init(|| fonts).clone())
}

/// Brings the main window to the front. Windows refuses `set_focus` from a background
/// app (foreground lock) and only flashes the taskbar, so briefly toggle always-on-top
/// to force it above the window the user is on.
#[tauri::command]
fn focus_main_window(app: AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    if main.is_minimized().unwrap_or(false) {
        let _ = main.unminimize();
    }
    main.show().map_err(|e| e.to_string())?;
    let _ = main.set_always_on_top(true);
    let _ = main.set_focus();
    let _ = main.set_always_on_top(false);
    Ok(())
}

/// Captures the window that currently has keyboard focus (the one the user is on).
/// Returns None when no capturable window is focused (e.g. the desktop itself).
#[tauri::command]
fn capture_focused_window(cursor: Option<bool>) -> Result<Option<String>, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let Some(window) = windows
        .into_iter()
        .find(|w| w.is_focused().unwrap_or(false) && !w.is_minimized().unwrap_or(true))
    else {
        return Ok(None);
    };
    let image = window.capture_image().map_err(|e| e.to_string())?;
    let (x, y) = (window.x().unwrap_or(0), window.y().unwrap_or(0));
    encode_rgba_image(with_cursor(image, cursor, x, y)).map(Some)
}

#[tauri::command]
async fn open_settings(app: AppHandle) -> Result<(), String> {
    // Normally created hidden at startup (tauri.conf.json); rebuild it if it was destroyed.
    let win = match app.get_webview_window("settings") {
        Some(w) => w,
        None => {
            let w = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
                .title("Kakera Snap — Settings")
                .inner_size(760.0, 560.0)
                .resizable(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            let w2 = w.clone();
            w.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = w2.hide();
                }
            });
            w
        }
    };
    let _ = win.unminimize();
    win.center().map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

/// Saves the PNG data URL from the editor, re-encoded to the format given by the
/// file extension (png, jpg/jpeg, webp, bmp, tif/tiff, gif). PNG is written as-is.
#[tauri::command]
fn save_screenshot(path: String, data: String, jpeg_quality: Option<u8>) -> Result<(), String> {
    use image::ImageEncoder;

    let b64 = data
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&data);
    let bytes = general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;

    let ext = std::path::Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    if ext.is_empty() || ext == "png" {
        return std::fs::write(&path, bytes).map_err(|e| e.to_string());
    }

    let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let (w, h) = img.dimensions();
    if ext == "pdf" {
        return pdf::write_pdf(&path, &[img], jpeg_quality.unwrap_or(92));
    }
    let file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    let mut writer = std::io::BufWriter::new(file);

    match ext.as_str() {
        "jpg" | "jpeg" => {
            // JPEG has no alpha: flatten transparent areas onto white.
            let mut rgb = image::RgbImage::new(w, h);
            for (src, dst) in img.pixels().zip(rgb.pixels_mut()) {
                let a = src[3] as u32;
                let blend = |c: u8| ((c as u32 * a + 255 * (255 - a)) / 255) as u8;
                *dst = image::Rgb([blend(src[0]), blend(src[1]), blend(src[2])]);
            }
            let quality = jpeg_quality.unwrap_or(92).clamp(1, 100);
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, quality)
                .write_image(&rgb, w, h, image::ExtendedColorType::Rgb8)
                .map_err(|e| e.to_string())?;
        }
        "webp" => {
            image::codecs::webp::WebPEncoder::new_lossless(&mut writer)
                .write_image(&img, w, h, image::ExtendedColorType::Rgba8)
                .map_err(|e| e.to_string())?;
        }
        "bmp" => {
            image::codecs::bmp::BmpEncoder::new(&mut writer)
                .write_image(&img, w, h, image::ExtendedColorType::Rgba8)
                .map_err(|e| e.to_string())?;
        }
        "tif" | "tiff" => {
            image::codecs::tiff::TiffEncoder::new(&mut writer)
                .write_image(&img, w, h, image::ExtendedColorType::Rgba8)
                .map_err(|e| e.to_string())?;
        }
        "gif" => {
            let mut encoder = image::codecs::gif::GifEncoder::new(&mut writer);
            encoder
                .encode_frame(image::Frame::new(img))
                .map_err(|e| e.to_string())?;
        }
        other => return Err(format!("Unsupported format: .{other}")),
    }
    use std::io::Write;
    writer.flush().map_err(|e| e.to_string())
}

/// Several images into one PDF, a page each (e.g. every open tab).
#[tauri::command]
async fn save_pdf(path: String, pages: Vec<String>, jpeg_quality: Option<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let images = pages
            .iter()
            .map(|d| {
                let b64 = d.split_once(',').map(|(_, b)| b).unwrap_or(d);
                let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
                Ok(image::load_from_memory(&bytes).map_err(|e| e.to_string())?.to_rgba8())
            })
            .collect::<Result<Vec<_>, String>>()?;
        pdf::write_pdf(&path, &images, jpeg_quality.unwrap_or(92))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Serialize)]
struct ImageSize {
    width: u32,
    height: u32,
}

/// Lightweight check used when opening the "New canvas" dialog: reads only the
/// clipboard image's dimensions, skipping the PNG re-encode `read_clipboard_image` does.
#[tauri::command]
fn read_clipboard_image_size() -> Result<Option<ImageSize>, String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    match clipboard.get_image() {
        Ok(img_data) => Ok(Some(ImageSize {
            width: img_data.width as u32,
            height: img_data.height as u32,
        })),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn read_clipboard_image() -> Result<Option<String>, String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    match clipboard.get_image() {
        Ok(img_data) => {
            let width = img_data.width as u32;
            let height = img_data.height as u32;
            let buffer = image::RgbaImage::from_raw(width, height, img_data.bytes.into_owned())
                .ok_or_else(|| "Invalid clipboard image data".to_string())?;
            Ok(Some(encode_rgba_image(buffer)?))
        }
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn copy_to_clipboard(data: String) -> Result<(), String> {
    let b64 = data
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&data);
    let bytes = general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;

    let img = image::load_from_memory(&bytes)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let (width, height) = img.dimensions();
    let raw_bytes = img.into_raw();

    let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    clipboard
        .set_image(arboard::ImageData {
            width: width as usize,
            height: height as usize,
            bytes: std::borrow::Cow::Owned(raw_bytes),
        })
        .map_err(|e| e.to_string())?;

    Ok(())
}

fn close_overlays(app: &AppHandle) {
    for (label, win) in app.webview_windows() {
        if label.starts_with("overlay") {
            let _ = win.close();
        }
    }
}

/// Captures every monitor and opens one region-selection overlay on each (a single
/// window across monitors with different scaling would be distorted). The main
/// window must be hidden by the frontend before calling this.
#[tauri::command]
async fn open_region_selector(
    app: AppHandle,
    state: State<'_, OverlayState>,
    cursor: Option<bool>,
    mode: Option<String>,
) -> Result<(), String> {
    let mode = mode.unwrap_or_else(|| "capture".into());
    close_overlays(&app);
    state.0.lock().unwrap().clear();

    #[cfg(windows)]
    let windows = native::visible_windows(std::process::id());

    // Tauri's monitors give exact physical placement and the scale factor; xcap's
    // capture them. They're matched by position.
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    let shots = xcap::Monitor::all().map_err(|e| e.to_string())?;
    let mut created = Vec::new();
    for (i, m) in monitors.iter().enumerate() {
        let pos = *m.position();
        let size = *m.size();
        let scale = m.scale_factor();
        let Some(shot) = shots
            .iter()
            .find(|s| s.x().ok() == Some(pos.x) && s.y().ok() == Some(pos.y))
        else {
            continue;
        };
        let screenshot = encode_rgba_image(capture_monitor_image(shot, cursor)?)?;

        #[cfg(windows)]
        let snap: Vec<CssRect> = windows
            .iter()
            .filter_map(|w| {
                // Clip to this monitor; skip windows that aren't on it.
                let x0 = w.x.max(pos.x);
                let y0 = w.y.max(pos.y);
                let x1 = (w.x + w.w).min(pos.x + size.width as i32);
                let y1 = (w.y + w.h).min(pos.y + size.height as i32);
                if x1 - x0 < 8 || y1 - y0 < 8 {
                    return None;
                }
                Some(CssRect {
                    x: (x0 - pos.x) as f64 / scale,
                    y: (y0 - pos.y) as f64 / scale,
                    w: (x1 - x0) as f64 / scale,
                    h: (y1 - y0) as f64 / scale,
                })
            })
            .collect();
        #[cfg(not(windows))]
        let snap: Vec<CssRect> = Vec::new();

        let label = format!("overlay-{i}");
        state.0.lock().unwrap().insert(
            label.clone(),
            OverlayInfo { screenshot, origin_x: pos.x, origin_y: pos.y, windows: snap, mode: mode.clone() },
        );

        // Build hidden, then place it in exact physical pixels. Positioning in logical units
        // rounds at fractional scales (125%, 150%) and leaves a gap at the monitor edge;
        // the Windows shadow on undecorated windows adds an invisible border too.
        let overlay = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("overlay.html".into()))
            .title("Kakera Snap — Select Region")
            .decorations(false)
            .shadow(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;
        overlay.set_position(tauri::PhysicalPosition::new(pos.x, pos.y)).map_err(|e| e.to_string())?;
        overlay.set_size(tauri::PhysicalSize::new(size.width, size.height)).map_err(|e| e.to_string())?;
        created.push(overlay);
    }
    if created.is_empty() {
        return Err("No monitor found".into());
    }
    for overlay in &created {
        overlay.show().map_err(|e| e.to_string())?;
    }
    // Keyboard focus on the monitor with the mouse, where the user will start.
    #[cfg(windows)]
    let focus_idx = native::cursor_pos()
        .and_then(|(cx, cy)| {
            monitors.iter().position(|m| {
                let (p, s) = (m.position(), m.size());
                cx >= p.x && cy >= p.y && cx < p.x + s.width as i32 && cy < p.y + s.height as i32
            })
        })
        .unwrap_or(0);
    #[cfg(not(windows))]
    let focus_idx = 0;
    let target = app
        .get_webview_window(&format!("overlay-{focus_idx}"))
        .or_else(|| created.first().cloned());
    if let Some(w) = target {
        let _ = w.set_focus();
    }

    Ok(())
}

/// Called by each overlay window on mount.
#[tauri::command]
fn get_overlay_info(window: tauri::WebviewWindow, state: State<'_, OverlayState>) -> Option<OverlayInfo> {
    state.0.lock().unwrap().get(window.label()).cloned()
}

/// A rectangle in physical desktop pixels.
#[derive(serde::Deserialize, serde::Serialize, Clone, Copy)]
struct PixelRect {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

/// Scroll mode: the overlay hands back the chosen area instead of an image.
#[tauri::command]
fn finish_region_select(app: AppHandle, state: State<'_, OverlayState>, rect: PixelRect) -> Result<(), String> {
    let mode = {
        let mut map = state.0.lock().unwrap();
        let mode = map.values().next().map(|i| i.mode.clone()).unwrap_or_else(|| "scroll".into());
        map.clear();
        mode
    };
    close_overlays(&app);
    if let Some(main) = app.get_webview_window("main") {
        main.emit("region-selected", serde_json::json!({ "rect": rect, "mode": mode }))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The monitor containing a desktop point (physical pixels), or the primary one.
fn monitor_at(x: i32, y: i32) -> Result<xcap::Monitor, String> {
    xcap::Monitor::from_point(x, y).or_else(|_| primary_monitor())
}

/// Captures a desktop rectangle (physical pixels) from the monitor it's on.
/// Used by "repeat last region".
#[tauri::command]
fn capture_rect(rect: PixelRect, cursor: Option<bool>) -> Result<String, String> {
    let monitor = monitor_at(rect.x + rect.w as i32 / 2, rect.y + rect.h as i32 / 2)?;
    let (mx, my) = (monitor.x().unwrap_or(0), monitor.y().unwrap_or(0));
    let full = capture_monitor_image(&monitor, cursor)?;
    let lx = (rect.x - mx).clamp(0, full.width() as i32 - 1) as u32;
    let ly = (rect.y - my).clamp(0, full.height() as i32 - 1) as u32;
    let w = rect.w.min(full.width() - lx).max(1);
    let h = rect.h.min(full.height() - ly).max(1);
    encode_rgba_image(image::imageops::crop_imm(&full, lx, ly, w, h).to_image())
}

// ── Scroll capture ───────────────────────────────────────────────────────────
// Scrolls the content under a screen area step by step, capturing the area each
// time, and stitches the frames by finding how far the content moved.

const SCROLL_MAX_STEPS: usize = 60;
const SCROLL_MAX_HEIGHT: u32 = 30_000;

/// One hash per pixel row (FNV-1a over the row's bytes).
fn row_hashes(img: &image::RgbaImage) -> Vec<u64> {
    img.rows()
        .map(|row| {
            let mut h: u64 = 0xcbf29ce484222325;
            for px in row {
                for &b in &px.0[..3] {
                    h ^= b as u64;
                    h = h.wrapping_mul(0x100000001b3);
                }
            }
            h
        })
        .collect()
}

/// How many rows the content moved up between frames `a` and `b`, or None if
/// they can't be aligned. Only distinctive rows count: plain backgrounds repeat
/// the same row many times and would match at every offset.
fn find_shift(a: &[u64], b: &[u64]) -> Option<usize> {
    let h = a.len();
    let mut freq: HashMap<u64, usize> = HashMap::new();
    for &r in a {
        *freq.entry(r).or_default() += 1;
    }
    let distinctive = |r: u64| freq.get(&r).copied().unwrap_or(0) <= 2;
    let min_overlap = (h / 6).max(8);
    let (mut best, mut best_score) = (None, 0.0f64);
    for s in 1..h.saturating_sub(min_overlap) {
        let (mut considered, mut matched) = (0usize, 0usize);
        for i in 0..h - s {
            if distinctive(a[i + s]) {
                considered += 1;
                if a[i + s] == b[i] {
                    matched += 1;
                }
            }
        }
        if considered < 4 {
            continue;
        }
        let score = matched as f64 / considered as f64;
        if score > best_score {
            best_score = score;
            best = Some(s);
        }
    }
    if best_score >= 0.8 { best } else { None }
}

fn scroll_capture_blocking(rect: PixelRect) -> Result<String, String> {
    #[cfg(not(windows))]
    {
        let _ = rect;
        return Err("Scroll capture is only available on Windows".into());
    }
    #[cfg(windows)]
    {
        let monitor = monitor_at(rect.x + rect.w as i32 / 2, rect.y + rect.h as i32 / 2)?;
        let (mx, my) = (monitor.x().unwrap_or(0), monitor.y().unwrap_or(0));
        // The rect relative to its monitor.
        let (lx, ly) = ((rect.x - mx).max(0) as u32, (rect.y - my).max(0) as u32);
        let grab = || -> Result<image::RgbaImage, String> {
            let full = monitor.capture_image().map_err(|e| e.to_string())?;
            let lx = lx.min(full.width().saturating_sub(1));
            let ly = ly.min(full.height().saturating_sub(1));
            let w = rect.w.min(full.width().saturating_sub(lx)).max(1);
            let h = rect.h.min(full.height().saturating_sub(ly)).max(1);
            Ok(image::imageops::crop_imm(&full, lx, ly, w, h).to_image())
        };

        let saved_cursor = native::cursor_pos();
        let (cx, cy) = (rect.x + rect.w as i32 / 2, rect.y + rect.h as i32 / 2);
        // Fewer wheel notches for short areas, so consecutive frames still overlap.
        let notches = if rect.h < 400 { 1 } else if rect.h < 800 { 2 } else { 3 };

        let mut prev = grab()?;
        let width = prev.width();
        let frame_h = prev.height() as usize;
        let mut out: Vec<u8> = prev.as_raw().clone();
        let mut out_h = prev.height();

        for _ in 0..SCROLL_MAX_STEPS {
            native::scroll_at(cx, cy, -notches);
            // Smooth scrolling animates; wait for it to settle.
            std::thread::sleep(std::time::Duration::from_millis(550));
            let cur = grab()?;
            if cur.width() != width {
                break;
            }
            let (ha, hb) = (row_hashes(&prev), row_hashes(&cur));
            if ha == hb {
                break; // nothing moved: reached the end
            }
            let Some(shift) = find_shift(&ha, &hb) else { break };
            // Append only the rows that scrolled into view.
            let start = (frame_h - shift) * width as usize * 4;
            out.extend_from_slice(&cur.as_raw()[start..]);
            out_h += shift as u32;
            prev = cur;
            if out_h >= SCROLL_MAX_HEIGHT {
                break;
            }
        }
        if let Some((x, y)) = saved_cursor {
            native::set_cursor_pos(x, y);
        }
        let img = image::RgbaImage::from_raw(width, out_h, out).ok_or("Could not assemble the capture")?;
        encode_rgba_image(img)
    }
}

#[tauri::command]
async fn scroll_capture(rect: PixelRect) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || scroll_capture_blocking(rect))
        .await
        .map_err(|e| e.to_string())?
}

/// Called by the overlay after the user confirms a selection.
/// `action`: "edit" (default, opens it in a tab), "copy" (clipboard only) or
/// "save" (quick-save only; the main window does it, it owns the settings).
#[tauri::command]
async fn finish_region_capture(
    app: AppHandle,
    data_url: String,
    action: Option<String>,
    rect: Option<PixelRect>,
) -> Result<(), String> {
    app.state::<OverlayState>().0.lock().unwrap().clear();

    // Close first: the clipboard write and the main window's work shouldn't
    // wait behind a frozen full-screen overlay.
    close_overlays(&app);

    // The main window decides whether to come to the front (see the
    // "show app after capture" setting) when it handles these events.
    let main = app.get_webview_window("main");
    match action.as_deref() {
        Some("copy") => {
            let result = copy_to_clipboard(data_url.clone());
            if let Some(main) = main {
                let _ = main.emit("region-copied", result.as_ref().err());
            }
            result?;
        }
        Some("save") => {
            if let Some(main) = main {
                main.emit("region-save", &data_url).map_err(|e| e.to_string())?;
            }
        }
        Some("pin") => {
            // Pinned right where it was on screen.
            let result = open_pin_window(&app, data_url, rect);
            if let Some(main) = main {
                let _ = main.emit("region-pinned", result.as_ref().err());
            }
            result?;
        }
        _ => {
            if let Some(main) = main {
                main.emit("region-captured", &data_url).map_err(|e| e.to_string())?;
            }
        }
    }

    Ok(())
}

/// Called by the overlay when the user presses ESC or cancels. The main window
/// restores itself (only if it hid for the capture) when it gets the event.
#[tauri::command]
fn cancel_region_capture(
    app: AppHandle,
    state: State<'_, OverlayState>,
) -> Result<(), String> {
    state.0.lock().unwrap().clear();
    close_overlays(&app);

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("region-cancelled", ());
    }

    Ok(())
}

// ── Pinned images (always-on-top image windows) ───────────────────────────────

/// Opens an always-on-top window showing `data_url` at 1:1 size. With `rect`
/// (physical desktop pixels) it sits exactly there; otherwise it's centered on the
/// monitor under the mouse, shrunk if it doesn't fit.
fn open_pin_window(app: &AppHandle, data_url: String, rect: Option<PixelRect>) -> Result<(), String> {
    let b64 = data_url.split_once(',').map(|(_, d)| d).unwrap_or(&data_url);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let (iw, ih) = image::ImageReader::new(Cursor::new(&bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .into_dimensions()
        .map_err(|e| e.to_string())?;

    let (x, y, w, h) = match rect {
        Some(r) => (r.x, r.y, r.w.max(1), r.h.max(1)),
        None => {
            #[cfg(windows)]
            let (cx, cy) = native::cursor_pos().unwrap_or((0, 0));
            #[cfg(not(windows))]
            let (cx, cy) = (0, 0);
            let m = monitor_at(cx, cy)?;
            let (mx, my) = (m.x().unwrap_or(0), m.y().unwrap_or(0));
            let (mw, mh) = (m.width().unwrap_or(1920), m.height().unwrap_or(1080));
            let fit = (mw as f64 * 0.8 / iw as f64).min(mh as f64 * 0.8 / ih as f64).min(1.0);
            let (w, h) = (((iw as f64) * fit).round().max(1.0) as u32, ((ih as f64) * fit).round().max(1.0) as u32);
            (mx + (mw as i32 - w as i32) / 2, my + (mh as i32 - h as i32) / 2, w, h)
        }
    };

    let label = next_tool_label("pin");
    app.state::<PinState>().0.lock().unwrap().insert(label.clone(), data_url);
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("tools.html?kind=pin".into()))
        .title("Kakera Snap — Pin")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    win.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    win.set_size(tauri::PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    let app2 = app.clone();
    let label2 = label.clone();
    win.on_window_event(move |e| {
        if let tauri::WindowEvent::Destroyed = e {
            app2.state::<PinState>().0.lock().unwrap().remove(&label2);
        }
    });
    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
async fn open_pin(app: AppHandle, data_url: String) -> Result<(), String> {
    open_pin_window(&app, data_url, None)
}

#[tauri::command]
fn get_pin_image(window: tauri::WebviewWindow, state: State<'_, PinState>) -> Option<String> {
    state.0.lock().unwrap().get(window.label()).cloned()
}

#[tauri::command]
fn close_all_pins(app: AppHandle) {
    for (label, win) in app.webview_windows() {
        if label.starts_with("tool-pin-") {
            let _ = win.close();
        }
    }
}

// ── Desktop tools: screen color picker, ruler, protractor ─────────────────────

/// Color picker overlay: the user clicked a pixel. Copies its hex code as text and
/// tells the main window (which also makes it the drawing color).
#[tauri::command]
fn finish_color_pick(app: AppHandle, state: State<'_, OverlayState>, color: String) -> Result<(), String> {
    state.0.lock().unwrap().clear();
    close_overlays(&app);
    let copied = arboard::Clipboard::new().and_then(|mut c| c.set_text(color.clone())).is_ok();
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("color-picked", serde_json::json!({ "color": color, "copied": copied }));
    }
    Ok(())
}

/// Opens an on-screen ruler or protractor near the mouse.
#[tauri::command]
async fn open_tool(app: AppHandle, kind: String) -> Result<(), String> {
    let (lw, lh) = match kind.as_str() {
        "ruler" => (640.0, 64.0),
        "protractor" => (320.0, 320.0),
        _ => return Err(format!("unknown tool {kind}")),
    };
    #[cfg(windows)]
    let (cx, cy) = native::cursor_pos().unwrap_or((200, 200));
    #[cfg(not(windows))]
    let (cx, cy) = (200, 200);
    let scale = monitor_at(cx, cy).ok().and_then(|m| m.scale_factor().ok()).unwrap_or(1.0) as f64;
    let (w, h) = ((lw * scale) as u32, (lh * scale) as u32);
    let label = next_tool_label(&kind);
    let win = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(format!("tools.html?kind={kind}").into()))
        .title(if kind == "ruler" { "Kakera Snap — Ruler" } else { "Kakera Snap — Protractor" })
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    win.set_position(tauri::PhysicalPosition::new(cx - w as i32 / 2, cy - h as i32 / 2)).map_err(|e| e.to_string())?;
    win.set_size(tauri::PhysicalSize::new(w, h)).map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

/// Windows clipboard change counter. The editor remembers it when an element is
/// copied, so Ctrl+V knows whether anything was copied (anywhere) since then.
#[tauri::command]
fn clipboard_sequence() -> u32 {
    #[cfg(windows)]
    {
        unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() }
    }
    #[cfg(not(windows))]
    {
        0
    }
}

/// Quits for real (the tray "Quit" and the unsaved-changes dialog end up here).
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// The tray menu's items, kept so their text can follow the app language.
struct TrayMenuState(Mutex<Vec<(String, tauri::menu::MenuItem<tauri::Wry>)>>);

/// Sets the tray menu labels (id → text); the main window calls it on start and
/// whenever the language changes.
#[tauri::command]
fn set_tray_labels(state: tauri::State<TrayMenuState>, labels: HashMap<String, String>) {
    let items = state.0.lock().unwrap();
    for (id, item) in items.iter() {
        if let Some(text) = labels.get(id) {
            let _ = item.set_text(text);
        }
    }
}

/// Hides the main window to the tray (what closing it does once the
/// unsaved-changes check passed).
#[tauri::command]
fn hide_main_window(app: AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }
}

/// Shows and focuses the main window (second launch, unsaved-changes prompt on quit).
fn reveal_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
        let _ = win.set_always_on_top(false);
    }
}

// ── Global hotkeys (user-configurable) ───────────────────────────────────────

/// Registered shortcut id → event emitted to the main window.
struct HotkeyState(Mutex<HashMap<u32, String>>);


#[derive(serde::Serialize)]
struct HotkeyResult {
    action: String,
    accelerator: String,
    ok: bool,
    /// "invalid" (couldn't parse) or "taken" (another app owns it).
    error: Option<String>,
}

/// Replaces all capture hotkeys. Each one reports whether it could be
/// registered, so the UI can warn when another app already owns a combination.
/// An empty accelerator disables that action.
#[tauri::command]
fn set_hotkeys(app: AppHandle, state: State<'_, HotkeyState>, config: HashMap<String, String>) -> Vec<HotkeyResult> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut map = state.0.lock().unwrap();
    map.clear();
    let mut results = Vec::new();
    // Each action fires the event "hotkey-<action>" on the main window.
    let mut entries: Vec<(String, String)> = config.into_iter().collect();
    entries.sort();
    for (action, accel) in entries {
        let action = action.as_str();
        let accel = accel.trim().to_string();
        if accel.is_empty() {
            results.push(HotkeyResult { action: action.into(), accelerator: accel, ok: true, error: None });
            continue;
        }
        let result = match accel.parse::<Shortcut>() {
            Err(_) => HotkeyResult { action: action.into(), accelerator: accel, ok: false, error: Some("invalid".into()) },
            Ok(sc) => match gs.register(sc) {
                Ok(()) => {
                    map.insert(sc.id(), format!("hotkey-{action}"));
                    HotkeyResult { action: action.into(), accelerator: accel, ok: true, error: None }
                }
                Err(_) => HotkeyResult { action: action.into(), accelerator: accel, ok: false, error: Some("taken".into()) },
            },
        };
        if !result.ok {
            eprintln!("[hotkeys] {} = {:?} not registered: {:?}", result.action, result.accelerator, result.error);
        }
        results.push(result);
    }
    results
}

/// Turns capture hotkeys off (while the user records a new combination,
/// so pressing it doesn't trigger a capture).
#[tauri::command]
fn suspend_hotkeys(app: AppHandle, state: State<'_, HotkeyState>) {
    let _ = app.global_shortcut().unregister_all();
    state.0.lock().unwrap().clear();
}

// ── Files ────────────────────────────────────────────────────────────────────

fn default_folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().picture_dir().map_err(|e| e.to_string())?.join("Kakera Snap"))
}

/// Where quick-saves go when the user hasn't picked a folder: Pictures\Kakera Snap.
#[tauri::command]
fn default_save_folder(app: AppHandle) -> Result<String, String> {
    Ok(default_folder(&app)?.to_string_lossy().into_owned())
}

/// Saves without a dialog into `folder` (or the default one), never overwriting:
/// a "-1", "-2"… suffix is added if the name is taken. Returns the final path.
#[tauri::command]
fn quick_save(
    app: AppHandle,
    folder: Option<String>,
    base_name: String,
    ext: String,
    data: String,
    jpeg_quality: Option<u8>,
) -> Result<String, String> {
    let dir = match folder.filter(|f| !f.trim().is_empty()) {
        Some(f) => PathBuf::from(f),
        None => default_folder(&app)?,
    };
    let path = unique_path(&dir, &base_name, &ext)?;
    let path_str = path.to_string_lossy().into_owned();
    save_screenshot(path_str.clone(), data, jpeg_quality)?;
    Ok(path_str)
}

/// `dir/base.ext`, or `base-1.ext`, `base-2.ext`... so nothing is overwritten.
/// Creates `dir` and replaces characters Windows doesn't allow in names.
fn unique_path(dir: &std::path::Path, base_name: &str, ext: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let safe: String = base_name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect();
    let safe = if safe.trim().is_empty() { "kakera-snap".to_string() } else { safe.trim().to_string() };
    let mut path = dir.join(format!("{safe}.{ext}"));
    let mut n = 1;
    while path.exists() {
        path = dir.join(format!("{safe}-{n}.{ext}"));
        n += 1;
    }
    Ok(path)
}

// ── Screen recording ─────────────────────────────────────────────────────────

fn close_windows_with_prefix(app: &AppHandle, prefix: &str) {
    for (label, win) in app.webview_windows() {
        if label.starts_with(prefix) {
            let _ = win.close();
        }
    }
}

/// Small always-on-top window, hidden from captures (so it never shows up in
/// the recording itself).
fn open_capture_hidden_window(
    app: &AppHandle,
    kind: &str,
    pos: (i32, i32),
    size: (u32, u32),
    click_through: bool,
) -> Result<tauri::WebviewWindow, String> {
    let label = next_tool_label(kind);
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("tools.html?kind={kind}").into()))
        .title("Kakera Snap")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    win.set_position(tauri::PhysicalPosition::new(pos.0, pos.1)).map_err(|e| e.to_string())?;
    win.set_size(tauri::PhysicalSize::new(size.0, size.1)).map_err(|e| e.to_string())?;
    if click_through {
        let _ = win.set_ignore_cursor_events(true);
    }
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        native::exclude_from_capture(hwnd.0 as isize);
    }
    win.show().map_err(|e| e.to_string())?;
    Ok(win)
}

/// Starts recording a desktop rectangle into the quick-save folder. Shows a
/// frame around the area and a small control window (pause / stop).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn start_recording(
    app: AppHandle,
    rect: PixelRect,
    format: String,
    fps: u32,
    cursor: bool,
    folder: Option<String>,
    base_name: String,
    quality: Option<f64>,
    scale: Option<f64>,
    audio: Option<String>,
    mic_device: Option<String>,
    mic_volume: Option<f32>,
    system_volume: Option<f32>,
    hardware: Option<bool>,
) -> Result<serde_json::Value, String> {
    let state = app.state::<RecordingState>();
    let mut slot = state.0.lock().unwrap();
    if slot.is_some() {
        return Err("Already recording".into());
    }
    let fmt = recorder::Format::parse(&format);
    let dir = match folder.filter(|f| !f.trim().is_empty()) {
        Some(f) => PathBuf::from(f),
        None => default_video_folder(&app)?,
    };
    let path = unique_path(&dir, &base_name, fmt.extension())?;
    let area = recorder::Area { x: rect.x, y: rect.y, w: rect.w.max(2), h: rect.h.max(2) };
    let opts = recorder::Options {
        format: fmt,
        fps,
        quality: quality.unwrap_or(0.1),
        scale: scale.unwrap_or(1.0),
        cursor,
        audio: audio::sources(
            audio.as_deref().unwrap_or("none"),
            mic_device,
            mic_volume.unwrap_or(1.0),
            system_volume.unwrap_or(1.0),
        ),
        hardware: hardware.unwrap_or(true),
    };
    let rec = recorder::Recording::start(area, opts, path.clone())?;
    let encoder = rec.encoder.clone();
    *slot = Some(rec);
    drop(slot);

    // Frame just outside the area, control bar below it (or above / inside if no room).
    let mut monitor = monitor_at(rect.x + rect.w as i32 / 2, rect.y + rect.h as i32 / 2)?;
    let mon_rect = |m: &xcap::Monitor| {
        (m.x().unwrap_or(0), m.y().unwrap_or(0), m.width().unwrap_or(1920) as i32, m.height().unwrap_or(1080) as i32)
    };
    let (ax, ay, aw, ah) = (rect.x, rect.y, rect.w as i32, rect.h as i32);
    let overlap = |(mx, my, mw, mh): (i32, i32, i32, i32)| {
        let (x0, y0) = (ax.max(mx), ay.max(my));
        let (x1, y1) = ((ax + aw).min(mx + mw), (ay + ah).min(my + mh));
        (x1 > x0 && y1 > y0).then_some((x0, y0, x1 - x0, y1 - y0))
    };
    // Area spanning several screens: keep the control bar on the main screen,
    // centered on the part of the area there, not split across two screens.
    let (mx0, my0, mw0, mh0) = mon_rect(&monitor);
    if ax < mx0 || ay < my0 || ax + aw > mx0 + mw0 || ay + ah > my0 + mh0 {
        if let Ok(p) = primary_monitor() {
            if overlap(mon_rect(&p)).is_some() {
                monitor = p;
            }
        }
    }
    let bar_area = overlap(mon_rect(&monitor)).unwrap_or((ax, ay, aw, ah));
    let scale = monitor.scale_factor().unwrap_or(1.0) as f64;
    let (my, mh) = (monitor.y().unwrap_or(0), monitor.height().unwrap_or(1080) as i32);
    let b = (3.0 * scale).round() as i32;
    let _ = open_capture_hidden_window(
        &app, "frame",
        (rect.x - b, rect.y - b),
        (rect.w + 2 * b as u32, rect.h + 2 * b as u32),
        true,
    );
    // Wider when it also shows the "resolution reduced" badge.
    let reduced = encoder.as_ref().is_some_and(|e| e.reduced);
    let (cw, ch) = (((if reduced { 350.0 } else { 300.0 }) * scale) as u32, (46.0 * scale) as u32);
    let gap = (8.0 * scale) as i32;
    let (bx, by, bw, bh) = bar_area;
    let cx = bx + bw / 2 - cw as i32 / 2;
    let below = by + bh + gap;
    let cy = if below + ch as i32 <= my + mh {
        below
    } else if by - gap - ch as i32 >= my {
        by - gap - ch as i32
    } else {
        by + bh - ch as i32 - gap
    };
    let _ = open_capture_hidden_window(&app, "recorder", (cx, cy), (cw, ch), false);
    Ok(serde_json::json!({ "path": path.to_string_lossy(), "encoder": encoder }))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RecordingStatus {
    elapsed_ms: u64,
    paused: bool,
    encoder: Option<recorder::EncoderInfo>,
}

#[tauri::command]
fn recording_status(state: State<'_, RecordingState>) -> Option<RecordingStatus> {
    state.0.lock().unwrap().as_ref().map(|r| RecordingStatus {
        elapsed_ms: r.elapsed().as_millis() as u64,
        paused: r.is_paused(),
        encoder: r.encoder.clone(),
    })
}

#[tauri::command]
fn pause_recording(state: State<'_, RecordingState>, paused: bool) {
    if let Some(r) = state.0.lock().unwrap().as_mut() {
        r.set_paused(paused);
    }
}

/// Stops the recording (`discard` deletes the file) and tells the main window
/// ("recording-finished" with the path, or the error).
#[tauri::command]
async fn stop_recording(app: AppHandle, discard: Option<bool>) -> Result<(), String> {
    let rec = app.state::<RecordingState>().0.lock().unwrap().take();
    close_windows_with_prefix(&app, "tool-recorder");
    close_windows_with_prefix(&app, "tool-frame");
    let Some(rec) = rec else { return Ok(()) };
    let discard = discard.unwrap_or(false);
    let encoder = rec.encoder.clone();
    let result = tauri::async_runtime::spawn_blocking(move || rec.finish(discard))
        .await
        .map_err(|e| e.to_string())?;
    let payload = match &result {
        Ok(path) => serde_json::json!({ "path": path.to_string_lossy(), "discarded": discard, "error": null, "encoder": encoder }),
        Err(e) => serde_json::json!({ "path": null, "discarded": discard, "error": e, "encoder": encoder }),
    };
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("recording-finished", payload);
    }
    result.map(|_| ())
}

/// Where recordings go when no folder is set: Videos\Kakera Snap.
fn default_video_folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().video_dir().map_err(|e| e.to_string())?.join("Kakera Snap"))
}

#[tauri::command]
fn default_record_folder(app: AppHandle) -> Result<String, String> {
    Ok(default_video_folder(&app)?.to_string_lossy().into_owned())
}

/// Moves a file ("ask where to save" after a recording). Falls back to copy +
/// delete when the destination is on another drive.
#[tauri::command]
fn move_file(from: String, to: String) -> Result<(), String> {
    if from == to {
        return Ok(());
    }
    if std::fs::rename(&from, &to).is_err() {
        std::fs::copy(&from, &to).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&from);
    }
    Ok(())
}

/// Audio inputs (microphones) for the Settings dropdown.
#[tauri::command]
async fn list_audio_inputs() -> Result<Vec<audio::InputDevice>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(audio::list_inputs).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

/// Which video encoder a recording would use (GPU or CPU), for Settings.
#[tauri::command]
async fn probe_video_encoder(hevc: bool, hardware: bool) -> Result<Option<recorder::EncoderInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || recorder::probe_encoder(hevc, hardware))
        .await
        .map_err(|e| e.to_string())?
}

/// Level meter shown in Settings while choosing the sound sources.
struct MeterState(Mutex<Option<(Arc<std::sync::atomic::AtomicBool>, Arc<[std::sync::atomic::AtomicU32; 2]>)>>);

#[tauri::command]
async fn start_audio_meter(
    app: AppHandle,
    audio: String,
    mic_device: Option<String>,
    mic_volume: Option<f32>,
    system_volume: Option<f32>,
) -> Result<(), String> {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    let state = app.state::<MeterState>();
    if let Some((stop, _)) = state.0.lock().unwrap().take() {
        stop.store(true, Ordering::SeqCst);
    }
    let sources = audio::sources(&audio, mic_device, mic_volume.unwrap_or(1.0), system_volume.unwrap_or(1.0));
    if sources.is_empty() {
        return Ok(());
    }
    let stop = Arc::new(AtomicBool::new(false));
    let levels = Arc::new([AtomicU32::new(0), AtomicU32::new(0)]);
    *state.0.lock().unwrap() = Some((stop.clone(), levels.clone()));
    #[cfg(windows)]
    {
        // Report device errors (e.g. microphone blocked by Windows privacy settings).
        let (tx, rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);
        std::thread::spawn(move || {
            let r = audio::meter(sources, stop, levels);
            let _ = tx.send(r);
        });
        if let Ok(Err(e)) = rx.recv_timeout(std::time::Duration::from_millis(800)) {
            return Err(e);
        }
    }
    #[cfg(not(windows))]
    let _ = (stop, levels, sources);
    Ok(())
}

#[tauri::command]
fn audio_meter_levels(state: State<'_, MeterState>) -> [f32; 2] {
    use std::sync::atomic::Ordering;
    match state.0.lock().unwrap().as_ref() {
        Some((_, l)) => [f32::from_bits(l[0].load(Ordering::Relaxed)), f32::from_bits(l[1].load(Ordering::Relaxed))],
        None => [0.0, 0.0],
    }
}

#[tauri::command]
fn stop_audio_meter(state: State<'_, MeterState>) {
    if let Some((stop, _)) = state.0.lock().unwrap().take() {
        stop.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

#[tauri::command]
fn is_recording(state: State<'_, RecordingState>) -> bool {
    state.0.lock().unwrap().is_some()
}

/// Opens Explorer with the file selected (or the folder itself).
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let mut cmd = std::process::Command::new("explorer");
    if p.is_dir() {
        cmd.arg(&path);
    } else {
        // Explorer wants /select,"<path>" verbatim (paths with spaces); the normal
        // argument quoting wraps the whole thing and Explorer falls back to Documents.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.raw_arg(format!("/select,\"{}\"", path.replace('/', "\\")));
        }
        #[cfg(not(windows))]
        cmd.arg(&path);
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Reads any image the `image` crate understands and returns it as a PNG data URL.
#[tauri::command]
fn read_image_file(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;
    encode_rgba_image(img.to_rgba8())
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

// ── OCR ──────────────────────────────────────────────────────────────────────

/// Installed OCR languages (empty off Windows).
#[tauri::command]
fn ocr_languages() -> Result<Vec<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        Ok(native::ocr_languages()?
            .into_iter()
            .map(|l| serde_json::json!({ "tag": l.tag, "name": l.name }))
            .collect())
    }
    #[cfg(not(windows))]
    Ok(Vec::new())
}

/// Recognizes the text in a PNG data URL with the Windows OCR engine.
/// Small images are upscaled (small UI text reads much better at 2x) and huge
/// ones downscaled to the engine's limit. Runs off the main thread.
#[tauri::command]
async fn ocr_image(data: String, lang: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let (png, _) = ocr_prepare(&data)?;
            native::ocr(&png, lang.filter(|l| !l.is_empty()))
        }
        #[cfg(not(windows))]
        {
            let _ = (data, lang);
            Err("OCR is only available on Windows".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Decodes a data URL and resizes it for the OCR engine (small text is upscaled,
/// huge images capped). Returns the PNG to recognize and the scale applied.
#[cfg(windows)]
fn ocr_prepare(data: &str) -> Result<(Vec<u8>, f32), String> {
    let b64 = data.split(',').nth(1).unwrap_or(data);
    let bytes = general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;
    let max = native::ocr_max_dimension() as f32;
    let (w, h) = (img.width() as f32, img.height() as f32);
    let mut scale: f32 = if h < 700.0 && w < 1800.0 { 2.0 } else { 1.0 };
    scale = scale.min(max / w.max(h));
    let img = if (scale - 1.0).abs() > 0.01 {
        img.resize((w * scale) as u32, (h * scale) as u32, image::imageops::FilterType::CatmullRom)
    } else {
        img
    };
    // `resize` keeps the aspect ratio inside the box, so recompute the real scale.
    let real = img.width() as f32 / w;
    let mut png = Cursor::new(Vec::new());
    img.write_to(&mut png, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok((png.into_inner(), real))
}

/// OCR with word positions (in the original image's pixels), one list per line.
/// Used to find and blur sensitive data.
#[tauri::command]
async fn ocr_words(data: String, lang: Option<String>) -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let (png, scale) = ocr_prepare(&data)?;
            let lines = native::ocr_lines(&png, lang.filter(|l| !l.is_empty()))?;
            Ok(lines
                .into_iter()
                .map(|words| {
                    let words: Vec<native::OcrWord> = words
                        .into_iter()
                        .map(|w| native::OcrWord { text: w.text, x: w.x / scale, y: w.y / scale, w: w.w / scale, h: w.h / scale })
                        .collect();
                    serde_json::json!({ "words": words })
                })
                .collect())
        }
        #[cfg(not(windows))]
        {
            let _ = (data, lang);
            Err("OCR is only available on Windows".to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Capture history ──────────────────────────────────────────────────────────
// Each entry is a project file (`{id}.ksnap`, same format as "Save project") plus
// a small JPEG thumbnail, in the app data folder.

const HISTORY_LIMIT: usize = 60;

fn history_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("history");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(id)
    } else {
        Err("Invalid history id".into())
    }
}

#[derive(serde::Serialize)]
struct HistoryEntry {
    id: String,
    modified_ms: u64,
    thumb: Option<String>,
}

/// Creates or updates a history entry, then keeps only the newest HISTORY_LIMIT.
#[tauri::command]
fn history_put(app: AppHandle, id: String, project: String, thumb: String) -> Result<(), String> {
    let dir = history_dir(&app)?;
    let id = safe_id(&id)?;
    std::fs::write(dir.join(format!("{id}.ksnap")), project).map_err(|e| e.to_string())?;
    let b64 = thumb.split(',').nth(1).unwrap_or(&thumb);
    if let Ok(bytes) = general_purpose::STANDARD.decode(b64) {
        let _ = std::fs::write(dir.join(format!("{id}.thumb")), bytes);
    }
    let mut entries = history_files(&dir);
    if entries.len() > HISTORY_LIMIT {
        entries.sort_by(|a, b| b.1.cmp(&a.1));
        for (old_id, _) in entries.into_iter().skip(HISTORY_LIMIT) {
            let _ = std::fs::remove_file(dir.join(format!("{old_id}.ksnap")));
            let _ = std::fs::remove_file(dir.join(format!("{old_id}.thumb")));
        }
    }
    Ok(())
}

fn history_files(dir: &PathBuf) -> Vec<(String, u64)> {
    let Ok(read) = std::fs::read_dir(dir) else { return Vec::new() };
    read.filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            if path.extension()?.to_str()? != "ksnap" { return None; }
            let id = path.file_stem()?.to_str()?.to_string();
            let modified = e.metadata().ok()?.modified().ok()?
                .duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
            Some((id, modified))
        })
        .collect()
}

#[tauri::command]
fn history_list(app: AppHandle) -> Result<Vec<HistoryEntry>, String> {
    let dir = history_dir(&app)?;
    let mut files = history_files(&dir);
    files.sort_by(|a, b| b.1.cmp(&a.1));
    Ok(files
        .into_iter()
        .map(|(id, modified_ms)| {
            let thumb = std::fs::read(dir.join(format!("{id}.thumb")))
                .ok()
                .map(|b| format!("data:image/jpeg;base64,{}", general_purpose::STANDARD.encode(b)));
            HistoryEntry { id, modified_ms, thumb }
        })
        .collect())
}

#[tauri::command]
fn history_get(app: AppHandle, id: String) -> Result<String, String> {
    let dir = history_dir(&app)?;
    std::fs::read_to_string(dir.join(format!("{}.ksnap", safe_id(&id)?))).map_err(|e| e.to_string())
}

#[tauri::command]
fn history_delete(app: AppHandle, id: String) -> Result<(), String> {
    let dir = history_dir(&app)?;
    let id = safe_id(&id)?;
    let _ = std::fs::remove_file(dir.join(format!("{id}.ksnap")));
    let _ = std::fs::remove_file(dir.join(format!("{id}.thumb")));
    Ok(())
}

#[tauri::command]
fn history_clear(app: AppHandle) -> Result<(), String> {
    let dir = history_dir(&app)?;
    for (id, _) in history_files(&dir) {
        let _ = std::fs::remove_file(dir.join(format!("{id}.ksnap")));
        let _ = std::fs::remove_file(dir.join(format!("{id}.thumb")));
    }
    Ok(())
}

// ── App entry ─────────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch hands over to the running
        // app (which shows its window) and exits before creating a window/tray.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            reveal_main_window(app);
        }))
        .manage(OverlayState(Mutex::new(HashMap::new())))
        .manage(PinState(Mutex::new(HashMap::new())))
        .manage(RecordingState(Mutex::new(None)))
        .manage(MeterState(Mutex::new(None)))
        .manage(HotkeyState(Mutex::new(HashMap::new())))
        .manage(TrayMenuState(Mutex::new(Vec::new())))
        // Remember the main window's size/position/maximized across launches.
        // Visibility is left out so "--hidden" (autostart) and the tray keep control of it;
        // other windows (overlays, pins, tools, settings) keep their computed geometry.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .with_filter(|label| label == "main")
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        // Which action this is depends on the user's configuration (set_hotkeys).
                        let name = app
                            .state::<HotkeyState>()
                            .0
                            .lock()
                            .unwrap()
                            .get(&shortcut.id())
                            .cloned();
                        if let (Some(name), Some(win)) = (name, app.get_webview_window("main")) {
                            let _ = win.emit(&name, ());
                        }
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Capture hotkeys are registered by the main window on load (set_hotkeys),
            // from the user's saved configuration.

            // Started with Windows (autostart passes --hidden): stay in the tray.
            if std::env::args().any(|a| a == "--hidden") {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
            }

            // Main window: closing never destroys it (the app lives in the tray).
            // The frontend checks for unsaved tabs, then hides it (hide_main_window).
            if let Some(main_win) = app.get_webview_window("main") {
                let win = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win.emit("close-requested", ());
                    }
                });
            }

            // Settings window: intercept close to hide instead of destroy
            if let Some(settings_win) = app.get_webview_window("settings") {
                let win = settings_win.clone();
                settings_win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win.hide();
                    }
                });
            }

            // Build system tray
            let show_item = tauri::menu::MenuItem::with_id(app, "show", "Show / Hide", true, None::<&str>)?;
            let capture_item = tauri::menu::MenuItem::with_id(app, "capture", "Capture Screen", true, None::<&str>)?;
            let region_item = tauri::menu::MenuItem::with_id(app, "region", "Capture Region", true, None::<&str>)?;
            let sep = tauri::menu::PredefinedMenuItem::separator(app)?;
            let quit_item = tauri::menu::MenuItem::with_id(app, "quit", "Quit Kakera Snap", true, None::<&str>)?;
            let menu = tauri::menu::Menu::with_items(app, &[&show_item, &capture_item, &region_item, &sep, &quit_item])?;
            *app.state::<TrayMenuState>().0.lock().unwrap() = vec![
                ("show".into(), show_item.clone()),
                ("capture".into(), capture_item.clone()),
                ("region".into(), region_item.clone()),
                ("quit".into(), quit_item.clone()),
            ];

            if let Some(icon) = app.default_window_icon() {
                tauri::tray::TrayIconBuilder::new()
                    .icon(icon.clone())
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_tray_icon_event(|tray, event| {
                        if let tauri::tray::TrayIconEvent::Click {
                            button: tauri::tray::MouseButton::Left,
                            button_state: tauri::tray::MouseButtonState::Up,
                            ..
                        } = event
                        {
                            toggle_main_window(tray.app_handle());
                        }
                    })
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        // The main window asks about unsaved tabs first, then calls quit_app.
                        "quit" => match app.get_webview_window("main") {
                            Some(win) => { let _ = win.emit("quit-requested", ()); }
                            None => app.exit(0),
                        },
                        "show" => { toggle_main_window(app) }
                        "capture" => {
                            let app2 = app.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(std::time::Duration::from_millis(500));
                                if let Some(win) = app2.get_webview_window("main") {
                                    let _ = win.emit("hotkey-fullscreen", ());
                                }
                            });
                        }
                        "region" => {
                            let app2 = app.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(std::time::Duration::from_millis(500));
                                if let Some(win) = app2.get_webview_window("main") {
                                    let _ = win.emit("hotkey-region", ());
                                }
                            });
                        }
                        _ => {}
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_tray_labels,
            get_monitors,
            capture_fullscreen,
            capture_monitor,
            capture_all_monitors,
            get_windows,
            focus_window_for_recording,
            capture_window_by_id,
            capture_focused_window,
            focus_main_window,
            list_system_fonts,
            save_screenshot,
            save_pdf,
            copy_to_clipboard,
            read_clipboard_image,
            read_clipboard_image_size,
            open_region_selector,
            get_overlay_info,
            capture_rect,
            finish_region_capture,
            cancel_region_capture,
            open_settings,
            set_hotkeys,
            suspend_hotkeys,
            default_save_folder,
            quick_save,
            reveal_path,
            read_image_file,
            read_text_file,
            write_text_file,
            history_put,
            history_list,
            history_get,
            history_delete,
            history_clear,
            ocr_languages,
            ocr_image,
            ocr_words,
            finish_region_select,
            scroll_capture,
            clipboard_sequence,
            open_pin,
            get_pin_image,
            close_all_pins,
            start_recording,
            finish_color_pick,
            open_tool,
            recording_status,
            pause_recording,
            stop_recording,
            is_recording,
            move_file,
            default_record_folder,
            list_audio_inputs,
            probe_video_encoder,
            start_audio_meter,
            audio_meter_levels,
            stop_audio_meter,
            quit_app,
            hide_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
