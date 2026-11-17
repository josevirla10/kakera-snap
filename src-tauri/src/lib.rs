use base64::{engine::general_purpose, Engine};
use std::collections::HashMap;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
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
}

// ── Shared state ─────────────────────────────────────────────────────────────

/// Stores the full-screen screenshot taken before the region-selection overlay opens.
struct OverlayState(Mutex<Option<String>>);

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
fn capture_fullscreen() -> Result<String, String> {
    let monitor = primary_monitor()?;
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    encode_rgba_image(image)
}

#[tauri::command]
fn capture_monitor(index: usize) -> Result<String, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    let monitor = monitors
        .into_iter()
        .nth(index)
        .ok_or_else(|| format!("Monitor {} not found", index))?;
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    encode_rgba_image(image)
}

#[tauri::command]
fn capture_all_monitors() -> Result<Vec<String>, String> {
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    monitors
        .iter()
        .map(|m| {
            let image = m.capture_image().map_err(|e| e.to_string())?;
            encode_rgba_image(image)
        })
        .collect()
}

#[tauri::command]
fn get_windows() -> Result<Vec<WindowInfo>, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let infos = windows
        .iter()
        .filter_map(|w| {
            let title = w.title().ok()?;
            let app_name = w.app_name().ok()?;
            let is_minimized = w.is_minimized().unwrap_or(false);
            if title.trim().is_empty() || is_minimized {
                return None;
            }
            Some(WindowInfo { id: w.id().ok()?, title, app_name })
        })
        .collect();
    Ok(infos)
}

#[tauri::command]
fn capture_window_by_id(id: u32) -> Result<String, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let window = windows
        .into_iter()
        .find(|w| w.id().map(|wid| wid == id).unwrap_or(false))
        .ok_or_else(|| format!("Window {} not found", id))?;
    let image = window.capture_image().map_err(|e| e.to_string())?;
    encode_rgba_image(image)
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
fn capture_focused_window() -> Result<Option<String>, String> {
    let windows = xcap::Window::all().map_err(|e| e.to_string())?;
    let Some(window) = windows
        .into_iter()
        .find(|w| w.is_focused().unwrap_or(false) && !w.is_minimized().unwrap_or(true))
    else {
        return Ok(None);
    };
    let image = window.capture_image().map_err(|e| e.to_string())?;
    encode_rgba_image(image).map(Some)
}

#[tauri::command]
fn open_settings(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
        win.center().map_err(|e| e.to_string())?;
    }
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

/// Captures the primary monitor, stores the result, and opens the region-selection
/// overlay window. The main window must be hidden by the frontend before calling this.
#[tauri::command]
async fn open_region_selector(
    app: AppHandle,
    state: State<'_, OverlayState>,
) -> Result<(), String> {
    let monitor = primary_monitor()?;

    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let data_url = encode_rgba_image(image)?;

    *state.0.lock().unwrap() = Some(data_url);

    if let Some(existing) = app.get_webview_window("overlay") {
        let _ = existing.close();
    }

    // Use Tauri's own monitor API for accurate logical coordinates
    let tauri_monitor = app
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "No primary monitor found".to_string())?;
    let size = *tauri_monitor.size();
    let pos = *tauri_monitor.position();

    // Build hidden, then place it in exact physical pixels. Positioning in logical units
    // rounds at fractional scales (125%, 150%) and leaves a gap at the monitor edge;
    // the Windows shadow on undecorated windows adds an invisible border too.
    let overlay = WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("overlay.html".into()))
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
    overlay.show().map_err(|e| e.to_string())?;
    let _ = overlay.set_focus();

    Ok(())
}

/// Returns the stored overlay screenshot. Called by the overlay window on mount.
#[tauri::command]
fn get_overlay_screenshot(state: State<'_, OverlayState>) -> Option<String> {
    state.0.lock().unwrap().clone()
}

/// Called by the overlay after the user confirms a selection.
#[tauri::command]
fn finish_region_capture(
    app: AppHandle,
    state: State<'_, OverlayState>,
    data_url: String,
) -> Result<(), String> {
    *state.0.lock().unwrap() = None;

    // The main window decides whether to come to the front (see the
    // "show app after capture" setting) when it handles this event.
    if let Some(main) = app.get_webview_window("main") {
        main.emit("region-captured", &data_url)
            .map_err(|e| e.to_string())?;
    }

    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay.close().map_err(|e| e.to_string())?;
    }

    Ok(())
}

/// Called by the overlay when the user presses ESC or cancels.
#[tauri::command]
fn cancel_region_capture(
    app: AppHandle,
    state: State<'_, OverlayState>,
) -> Result<(), String> {
    *state.0.lock().unwrap() = None;

    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|e| e.to_string())?;
        main.set_focus().map_err(|e| e.to_string())?;
    }

    if let Some(overlay) = app.get_webview_window("overlay") {
        overlay.close().map_err(|e| e.to_string())?;
    }

    Ok(())
}

// ── Global hotkeys (user-configurable) ───────────────────────────────────────

/// Registered shortcut id → event emitted to the main window.
struct HotkeyState(Mutex<HashMap<u32, String>>);

#[derive(serde::Deserialize)]
struct HotkeyConfig {
    fullscreen: String,
    window: String,
    region: String,
}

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
fn set_hotkeys(app: AppHandle, state: State<'_, HotkeyState>, config: HotkeyConfig) -> Vec<HotkeyResult> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut map = state.0.lock().unwrap();
    map.clear();
    let mut results = Vec::new();
    for (action, accel) in [
        ("fullscreen", config.fullscreen),
        ("window", config.window),
        ("region", config.region),
    ] {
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
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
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
    let path_str = path.to_string_lossy().into_owned();
    save_screenshot(path_str.clone(), data, jpeg_quality)?;
    Ok(path_str)
}

/// Opens Explorer with the file selected (or the folder itself).
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let mut cmd = std::process::Command::new("explorer");
    if p.is_dir() { cmd.arg(&path); } else { cmd.arg(format!("/select,{path}")); }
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
        .manage(OverlayState(Mutex::new(None)))
        .manage(HotkeyState(Mutex::new(HashMap::new())))
        .plugin(tauri_plugin_dialog::init())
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

            // Main window: intercept close to hide (app lives in tray)
            if let Some(main_win) = app.get_webview_window("main") {
                let win = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win.hide();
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
                        "quit" => { app.exit(0) }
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
            get_monitors,
            capture_fullscreen,
            capture_monitor,
            capture_all_monitors,
            get_windows,
            capture_window_by_id,
            capture_focused_window,
            focus_main_window,
            list_system_fonts,
            save_screenshot,
            copy_to_clipboard,
            read_clipboard_image,
            read_clipboard_image_size,
            open_region_selector,
            get_overlay_screenshot,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
