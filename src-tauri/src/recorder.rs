//! Screen recording of a desktop rectangle to MP4 (H.264 via Windows Media
//! Foundation, no extra install) or animated GIF.
//!
//! A capture thread grabs the area at the chosen frame rate and hands frames to
//! the encoder with their real timestamps, so a slow machine records fewer
//! frames but the video still plays in real time.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use image::RgbaImage;

/// Longest recording allowed (safety net if the user forgets it running).
const MAX_DURATION: Duration = Duration::from_secs(30 * 60);
/// GIFs get huge fast: wider recordings are scaled down to this.
const GIF_MAX_WIDTH: u32 = 960;

#[derive(Clone, Copy, PartialEq)]
pub enum Format {
    Mp4,
    Gif,
}

pub struct Area {
    /// Physical desktop pixels.
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

pub struct Recording {
    stop: Arc<AtomicBool>,
    paused: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    started: Instant,
    /// Time spent paused (for the elapsed counter).
    paused_total: Arc<std::sync::Mutex<Duration>>,
    pause_began: Option<Instant>,
    thread: Option<JoinHandle<Result<(), String>>>,
    pub path: PathBuf,
}

impl Recording {
    pub fn start(area: Area, format: Format, fps: u32, cursor: bool, path: PathBuf) -> Result<Self, String> {
        // Fail early if the area isn't on a monitor (the thread finds it again: Monitor isn't Send).
        xcap::Monitor::from_point(area.x + area.w as i32 / 2, area.y + area.h as i32 / 2)
            .map_err(|e| e.to_string())?;
        let stop = Arc::new(AtomicBool::new(false));
        let paused = Arc::new(AtomicBool::new(false));
        let cancel = Arc::new(AtomicBool::new(false));
        let paused_total = Arc::new(std::sync::Mutex::new(Duration::ZERO));
        let (s, p, c, pt, out) = (stop.clone(), paused.clone(), cancel.clone(), paused_total.clone(), path.clone());
        let fps = fps.clamp(1, 60);
        let thread = std::thread::spawn(move || {
            let result = xcap::Monitor::from_point(area.x + area.w as i32 / 2, area.y + area.h as i32 / 2)
                .map_err(|e| e.to_string())
                .and_then(|monitor| run(monitor, area, format, fps, cursor, &out, &s, &p, &pt));
            if c.load(Ordering::SeqCst) || result.is_err() {
                let _ = std::fs::remove_file(&out);
            }
            result
        });
        Ok(Self { stop, paused, cancel, started: Instant::now(), paused_total, pause_began: None, thread: Some(thread), path })
    }

    pub fn set_paused(&mut self, on: bool) {
        if on == self.paused.load(Ordering::SeqCst) {
            return;
        }
        if on {
            self.pause_began = Some(Instant::now());
        } else if let Some(t) = self.pause_began.take() {
            *self.paused_total.lock().unwrap() += t.elapsed();
        }
        self.paused.store(on, Ordering::SeqCst);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }

    /// Recorded time so far, pauses excluded.
    pub fn elapsed(&self) -> Duration {
        let paused_now = self.pause_began.map(|t| t.elapsed()).unwrap_or_default();
        self.started.elapsed().saturating_sub(*self.paused_total.lock().unwrap() + paused_now)
    }

    /// Stops and finishes the file (or deletes it with `discard`).
    pub fn finish(mut self, discard: bool) -> Result<PathBuf, String> {
        self.cancel.store(discard, Ordering::SeqCst);
        self.paused.store(false, Ordering::SeqCst);
        self.stop.store(true, Ordering::SeqCst);
        let result = self.thread.take().map(|t| t.join().unwrap_or_else(|_| Err("recording thread crashed".into())));
        result.unwrap_or(Ok(()))?;
        Ok(self.path.clone())
    }
}

fn grab(monitor: &xcap::Monitor, area: &Area, cursor: bool, w: u32, h: u32) -> Result<RgbaImage, String> {
    let (mx, my) = (monitor.x().unwrap_or(0), monitor.y().unwrap_or(0));
    #[allow(unused_mut)]
    let mut full = monitor.capture_image().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    if cursor {
        crate::native::draw_cursor(&mut full, mx, my);
    }
    #[cfg(not(windows))]
    let _ = cursor;
    let lx = ((area.x - mx).max(0) as u32).min(full.width().saturating_sub(1));
    let ly = ((area.y - my).max(0) as u32).min(full.height().saturating_sub(1));
    let cw = w.min(full.width() - lx);
    let ch = h.min(full.height() - ly);
    let mut frame = image::imageops::crop_imm(&full, lx, ly, cw, ch).to_image();
    // Keep every frame the same size even at the screen edge.
    if cw != w || ch != h {
        let mut padded = RgbaImage::new(w, h);
        image::imageops::overlay(&mut padded, &frame, 0, 0);
        frame = padded;
    }
    Ok(frame)
}

#[allow(clippy::too_many_arguments)]
fn run(
    monitor: xcap::Monitor,
    area: Area,
    format: Format,
    fps: u32,
    cursor: bool,
    path: &PathBuf,
    stop: &AtomicBool,
    paused: &AtomicBool,
    paused_total: &std::sync::Mutex<Duration>,
) -> Result<(), String> {
    // H.264 needs even dimensions.
    let (w, h) = match format {
        Format::Mp4 => ((area.w & !1).max(2), (area.h & !1).max(2)),
        Format::Gif => (area.w.max(1), area.h.max(1)),
    };
    let mut encoder: Box<dyn Encoder> = match format {
        Format::Mp4 => Box::new(Mp4Encoder::new(path, w, h, fps)?),
        Format::Gif => Box::new(GifEncoder::new(path, w, h)?),
    };

    let interval = Duration::from_secs_f64(1.0 / fps as f64);
    let start = Instant::now();
    let mut next = start;
    while !stop.load(Ordering::SeqCst) {
        let now = Instant::now();
        if now < next {
            std::thread::sleep(next - now);
            continue;
        }
        next += interval;
        if next < Instant::now() {
            next = Instant::now() + interval; // fell behind: don't try to catch up
        }
        if paused.load(Ordering::SeqCst) {
            continue;
        }
        let t = start.elapsed().saturating_sub(*paused_total.lock().unwrap());
        if t > MAX_DURATION {
            break;
        }
        let frame = grab(&monitor, &area, cursor, w, h)?;
        encoder.push(frame, t)?;
    }
    let end = start.elapsed().saturating_sub(*paused_total.lock().unwrap());
    encoder.finish(end)
}

trait Encoder {
    /// A frame captured at `t` since the start of the recording.
    fn push(&mut self, frame: RgbaImage, t: Duration) -> Result<(), String>;
    /// `t` = total duration, so the last frame lasts until the end.
    fn finish(self: Box<Self>, t: Duration) -> Result<(), String>;
}

// ── GIF ──────────────────────────────────────────────────────────────────────

struct GifEncoder {
    enc: image::codecs::gif::GifEncoder<std::io::BufWriter<std::fs::File>>,
    /// Frames are written one behind: a frame's delay is only known when the next arrives.
    pending: Option<(RgbaImage, Duration)>,
    scale_to: Option<(u32, u32)>,
}

impl GifEncoder {
    fn new(path: &PathBuf, w: u32, h: u32) -> Result<Self, String> {
        let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
        let mut enc = image::codecs::gif::GifEncoder::new_with_speed(std::io::BufWriter::new(file), 10);
        enc.set_repeat(image::codecs::gif::Repeat::Infinite).map_err(|e| e.to_string())?;
        let scale_to = (w > GIF_MAX_WIDTH).then(|| (GIF_MAX_WIDTH, ((h as f64) * GIF_MAX_WIDTH as f64 / w as f64).round().max(1.0) as u32));
        Ok(Self { enc, pending: None, scale_to })
    }

    fn write(&mut self, frame: RgbaImage, delay: Duration) -> Result<(), String> {
        let frame = match self.scale_to {
            Some((w, h)) => image::imageops::resize(&frame, w, h, image::imageops::FilterType::Triangle),
            None => frame,
        };
        // GIF delays are in 1/100 s; at least 2 (browsers treat smaller as slow).
        let cs = ((delay.as_millis() as u32 + 5) / 10).max(2);
        let delay = image::Delay::from_numer_denom_ms(cs * 10, 1);
        self.enc
            .encode_frame(image::Frame::from_parts(frame, 0, 0, delay))
            .map_err(|e| e.to_string())
    }
}

impl Encoder for GifEncoder {
    fn push(&mut self, frame: RgbaImage, t: Duration) -> Result<(), String> {
        if let Some((prev, pt)) = self.pending.take() {
            self.write(prev, t.saturating_sub(pt))?;
        }
        self.pending = Some((frame, t));
        Ok(())
    }

    fn finish(mut self: Box<Self>, t: Duration) -> Result<(), String> {
        if let Some((prev, pt)) = self.pending.take() {
            self.write(prev, t.saturating_sub(pt).max(Duration::from_millis(100)))?;
        }
        Ok(())
    }
}

// ── MP4 (Media Foundation) ───────────────────────────────────────────────────

#[cfg(windows)]
struct Mp4Encoder {
    writer: windows::Win32::Media::MediaFoundation::IMFSinkWriter,
    stream: u32,
    w: u32,
    h: u32,
    frame_dur: i64,
    last_t: Option<i64>,
}

#[cfg(windows)]
impl Mp4Encoder {
    fn new(path: &PathBuf, w: u32, h: u32, fps: u32) -> Result<Self, String> {
        use windows::core::HSTRING;
        use windows::Win32::Media::MediaFoundation::*;
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

        const MF_VERSION: u32 = 0x0002_0070;
        let size = ((w as u64) << 32) | h as u64;
        let rate = ((fps as u64) << 32) | 1;
        let par = (1u64 << 32) | 1;
        // ~0.2 bits per pixel per frame: crisp text without huge files.
        let bitrate = ((w as f64 * h as f64 * fps as f64 * 0.2) as u32).clamp(1_000_000, 40_000_000);

        let mk = || -> windows::core::Result<(IMFSinkWriter, u32)> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                MFStartup(MF_VERSION, MFSTARTUP_FULL)?;

                let mut attrs: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut attrs, 1)?;
                let attrs = attrs.unwrap();
                attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)?;
                let writer = MFCreateSinkWriterFromURL(&HSTRING::from(path.as_os_str()), None, &attrs)?;

                let out = MFCreateMediaType()?;
                out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                out.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?;
                out.SetUINT32(&MF_MT_AVG_BITRATE, bitrate)?;
                out.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                out.SetUINT64(&MF_MT_FRAME_SIZE, size)?;
                out.SetUINT64(&MF_MT_FRAME_RATE, rate)?;
                out.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, par)?;
                let stream = writer.AddStream(&out)?;

                let input = MFCreateMediaType()?;
                input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                input.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32)?;
                input.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                input.SetUINT64(&MF_MT_FRAME_SIZE, size)?;
                input.SetUINT64(&MF_MT_FRAME_RATE, rate)?;
                input.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, par)?;
                // Positive stride = rows top to bottom (RGB defaults to bottom-up).
                input.SetUINT32(&MF_MT_DEFAULT_STRIDE, w * 4)?;
                writer.SetInputMediaType(stream, &input, None)?;
                writer.BeginWriting()?;
                Ok((writer, stream))
            }
        };
        let (writer, stream) = mk().map_err(|e| format!("MP4: {}", e.message()))?;
        Ok(Self { writer, stream, w, h, frame_dur: 10_000_000 / fps as i64, last_t: None })
    }

    fn write(&mut self, frame: &RgbaImage, t100: i64, dur: i64) -> windows::core::Result<()> {
        use windows::Win32::Media::MediaFoundation::*;
        let len = self.w * self.h * 4;
        unsafe {
            let buffer = MFCreateMemoryBuffer(len)?;
            let mut ptr: *mut u8 = std::ptr::null_mut();
            buffer.Lock(&mut ptr, None, None)?;
            let dst = std::slice::from_raw_parts_mut(ptr, len as usize);
            // RGBA → BGRA (what RGB32 means in memory).
            for (d, s) in dst.chunks_exact_mut(4).zip(frame.as_raw().chunks_exact(4)) {
                d[0] = s[2];
                d[1] = s[1];
                d[2] = s[0];
                d[3] = 255;
            }
            buffer.Unlock()?;
            buffer.SetCurrentLength(len)?;
            let sample = MFCreateSample()?;
            sample.AddBuffer(&buffer)?;
            sample.SetSampleTime(t100)?;
            sample.SetSampleDuration(dur)?;
            self.writer.WriteSample(self.stream, &sample)
        }
    }
}

#[cfg(windows)]
impl Encoder for Mp4Encoder {
    fn push(&mut self, frame: RgbaImage, t: Duration) -> Result<(), String> {
        let mut t100 = (t.as_nanos() / 100) as i64;
        // Timestamps must increase.
        if let Some(last) = self.last_t {
            if t100 <= last {
                t100 = last + 1;
            }
        }
        self.last_t = Some(t100);
        let dur = self.frame_dur;
        self.write(&frame, t100, dur).map_err(|e| format!("MP4: {}", e.message()))
    }

    fn finish(self: Box<Self>, _t: Duration) -> Result<(), String> {
        unsafe {
            let r = self.writer.Finalize();
            let _ = windows::Win32::Media::MediaFoundation::MFShutdown();
            r.map_err(|e| format!("MP4: {}", e.message()))
        }
    }
}

#[cfg(not(windows))]
struct Mp4Encoder;

#[cfg(not(windows))]
impl Mp4Encoder {
    fn new(_: &PathBuf, _: u32, _: u32, _: u32) -> Result<Self, String> {
        Err("MP4 recording is only available on Windows".into())
    }
}

#[cfg(not(windows))]
impl Encoder for Mp4Encoder {
    fn push(&mut self, _: RgbaImage, _: Duration) -> Result<(), String> { Ok(()) }
    fn finish(self: Box<Self>, _: Duration) -> Result<(), String> { Ok(()) }
}
