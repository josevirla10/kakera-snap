//! Screen recording of a desktop rectangle to MP4 (H.264 or H.265 via Windows
//! Media Foundation, no extra install for H.264) or animated GIF.
//!
//! Two threads: one grabs frames on a steady clock (GDI, region only, scaled and
//! with the cursor drawn in), the other encodes them. If the encoder falls
//! behind, frames are dropped rather than delaying the capture, and every frame
//! keeps its real timestamp, so the video always plays in real time.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// Longest recording allowed (safety net if the user forgets it running).
#[cfg(windows)]
const MAX_DURATION: Duration = Duration::from_secs(60 * 60);

#[derive(Clone, Copy, PartialEq)]
pub enum Format {
    H264,
    Hevc,
    Gif,
}

impl Format {
    pub fn parse(s: &str) -> Self {
        match s {
            "gif" => Self::Gif,
            "hevc" => Self::Hevc,
            _ => Self::H264,
        }
    }
    pub fn extension(self) -> &'static str {
        if self == Self::Gif { "gif" } else { "mp4" }
    }
}

pub struct Options {
    pub format: Format,
    pub fps: u32,
    /// Bits per pixel per frame for MP4 (e.g. 0.1); ignored for GIF.
    pub quality: f64,
    /// Output size relative to the area (0.1 – 1).
    pub scale: f64,
    pub cursor: bool,
    /// Sound to record along (MP4 only).
    pub audio: Vec<crate::audio::SourceSpec>,
    /// Let Media Foundation use the graphics card's encoder (NVENC, Quick Sync, AMF).
    pub hardware: bool,
}

/// Which video encoder Media Foundation picked.
#[derive(serde::Serialize, Clone)]
pub struct EncoderInfo {
    pub name: String,
    /// True for a graphics-card encoder, false for the CPU (software) one.
    pub hardware: bool,
}

/// What travels from the capture threads to the encoder thread.
#[cfg_attr(not(windows), allow(dead_code))]
enum Msg {
    /// BGRA frame (top-down rows) and its time on the recording timeline.
    Video(Vec<u8>, Duration),
    /// Interleaved 48 kHz stereo 16-bit samples and their start time.
    Audio(Vec<i16>, Duration),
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
    paused_total: Arc<Mutex<Duration>>,
    pause_began: Option<Instant>,
    thread: Option<JoinHandle<Result<(), String>>>,
    pub path: PathBuf,
    pub encoder: Option<EncoderInfo>,
}

impl Recording {
    pub fn start(area: Area, opts: Options, path: PathBuf) -> Result<Self, String> {
        #[cfg(not(windows))]
        {
            let _ = (area, opts, path);
            Err("Screen recording is only available on Windows".into())
        }
        #[cfg(windows)]
        {
            use std::sync::atomic::AtomicUsize;
            use std::sync::mpsc::{channel, sync_channel};

            let stop = Arc::new(AtomicBool::new(false));
            let paused = Arc::new(AtomicBool::new(false));
            let cancel = Arc::new(AtomicBool::new(false));
            let paused_total = Arc::new(Mutex::new(Duration::ZERO));

            // Output size: scaled, and even for H.264/H.265.
            let scale = opts.scale.clamp(0.1, 1.0);
            let mut ow = ((area.w as f64 * scale).round() as u32).max(2);
            let mut oh = ((area.h as f64 * scale).round() as u32).max(2);
            if opts.format != Format::Gif {
                ow &= !1;
                oh &= !1;
            }
            let fps = opts.fps.clamp(1, 60);
            let (format, quality, cursor, hardware) = (opts.format, opts.quality, opts.cursor, opts.hardware);
            let audio_sources = if format == Format::Gif { Vec::new() } else { opts.audio };
            let with_audio = !audio_sources.is_empty();
            let src = (area.x, area.y, area.w as i32, area.h as i32);
            // One timeline for video and audio: time since start, pauses excluded.
            let start = Instant::now();

            // Video frames and audio chunks go to the encoder thread. Audio is never
            // dropped; video frames are when more than a few are already waiting.
            let (tx, rx) = channel::<Msg>();
            let video_pending = Arc::new(AtomicUsize::new(0));
            // The encoder is opened on its own thread (COM objects stay there); the
            // result comes back so a bad setting (e.g. no HEVC codec) fails right away.
            let (ready_tx, ready_rx) = sync_channel::<Result<Option<EncoderInfo>, String>>(1);

            let (s, p, pt) = (stop.clone(), paused.clone(), paused_total.clone());
            let (vtx, vp) = (tx.clone(), video_pending.clone());
            let capture = std::thread::spawn(move || -> Result<Duration, String> {
                let mut grabber = crate::native::ScreenGrabber::new(src, (ow as i32, oh as i32), cursor)?;
                let interval = Duration::from_secs_f64(1.0 / fps as f64);
                let mut next = start;
                while !s.load(Ordering::SeqCst) {
                    let now = Instant::now();
                    if now < next {
                        std::thread::sleep((next - now).min(Duration::from_millis(20)));
                        continue;
                    }
                    next += interval;
                    if next < Instant::now() {
                        next = Instant::now() + interval; // fell behind: skip, don't burst
                    }
                    if p.load(Ordering::SeqCst) {
                        continue;
                    }
                    let t = start.elapsed().saturating_sub(*pt.lock().unwrap());
                    if t > MAX_DURATION {
                        break;
                    }
                    if vp.load(Ordering::SeqCst) >= 4 {
                        continue; // encoder busy: drop this frame
                    }
                    let frame = grabber.grab()?.to_vec();
                    vp.fetch_add(1, Ordering::SeqCst);
                    if vtx.send(Msg::Video(frame, t)).is_err() {
                        break;
                    }
                }
                Ok(start.elapsed().saturating_sub(*pt.lock().unwrap()))
            });

            // Audio thread (only with sound selected). Its device errors fail the start.
            let audio_thread = if with_audio {
                let (s, p, pt, atx) = (stop.clone(), paused.clone(), paused_total.clone(), tx.clone());
                let (aready_tx, aready_rx) = sync_channel::<Result<(), String>>(1);
                let handle = std::thread::spawn(move || {
                    crate::audio::run(
                        audio_sources,
                        s,
                        move || if p.load(Ordering::SeqCst) { None } else { Some(start.elapsed().saturating_sub(*pt.lock().unwrap())) },
                        move |pcm, t| { let _ = atx.send(Msg::Audio(pcm, t)); },
                        move |r| { let _ = aready_tx.send(r); },
                    );
                });
                match aready_rx.recv() {
                    Ok(Ok(())) => Some(handle),
                    Ok(Err(e)) => { stop.store(true, Ordering::SeqCst); let _ = capture.join(); let _ = handle.join(); return Err(e) }
                    Err(_) => return Err("audio thread crashed".into()),
                }
            } else {
                None
            };
            drop(tx); // the encoder loop ends when every sender is gone

            let c = cancel.clone();
            let s2 = stop.clone();
            let out = path.clone();
            let thread = std::thread::spawn(move || {
                let opened: Result<Box<dyn Encoder>, String> = match format {
                    Format::Gif => GifEncoder::new(&out, ow, oh).map(|e| Box::new(e) as Box<dyn Encoder>),
                    f => Mp4Encoder::new(&out, ow, oh, fps, quality, f == Format::Hevc, with_audio, hardware).map(|e| Box::new(e) as Box<dyn Encoder>),
                };
                let mut enc = match opened {
                    Ok(e) => { let _ = ready_tx.send(Ok(e.info())); e }
                    Err(e) => {
                        let _ = ready_tx.send(Err(e.clone()));
                        s2.store(true, Ordering::SeqCst);
                        let _ = capture.join();
                        let _ = std::fs::remove_file(&out);
                        return Err(e);
                    }
                };
                let mut result: Result<(), String> = Ok(());
                for msg in rx {
                    let r = match msg {
                        Msg::Video(frame, t) => { video_pending.fetch_sub(1, Ordering::SeqCst); enc.push(frame, t) }
                        Msg::Audio(pcm, t) => enc.push_audio(pcm, t),
                    };
                    if let Err(e) = r {
                        result = Err(e);
                        s2.store(true, Ordering::SeqCst);
                        break;
                    }
                }
                let end = capture.join().map_err(|_| "capture thread crashed".to_string()).and_then(|r| r);
                if let Some(a) = audio_thread { let _ = a.join(); }
                let result = result.and(end).and_then(|end| enc.finish(end));
                if c.load(Ordering::SeqCst) || result.is_err() {
                    let _ = std::fs::remove_file(&out);
                }
                result
            });

            let encoder = match ready_rx.recv() {
                Ok(Ok(info)) => info,
                Ok(Err(e)) => { let _ = thread.join(); return Err(e) }
                Err(_) => return Err("recording thread crashed".into()),
            };
            Ok(Self { stop, paused, cancel, started: Instant::now(), paused_total, pause_began: None, thread: Some(thread), path, encoder })
        }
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
        if let Some(t) = self.pause_began.take() {
            *self.paused_total.lock().unwrap() += t.elapsed();
        }
        self.paused.store(false, Ordering::SeqCst);
        self.stop.store(true, Ordering::SeqCst);
        let result = self.thread.take().map(|t| t.join().unwrap_or_else(|_| Err("recording thread crashed".into())));
        result.unwrap_or(Ok(()))?;
        Ok(self.path.clone())
    }
}

trait Encoder {
    /// A BGRA frame (top-down rows) captured at `t` since the start of the recording.
    fn push(&mut self, bgra: Vec<u8>, t: Duration) -> Result<(), String>;
    /// 48 kHz stereo 16-bit samples starting at `t` (formats without sound ignore it).
    fn push_audio(&mut self, _pcm: Vec<i16>, _t: Duration) -> Result<(), String> {
        Ok(())
    }
    /// The video encoder in use, when known.
    fn info(&self) -> Option<EncoderInfo> {
        None
    }
    /// `t` = total duration, so the last frame lasts until the end.
    fn finish(self: Box<Self>, t: Duration) -> Result<(), String>;
}

// ── GIF ──────────────────────────────────────────────────────────────────────

struct GifEncoder {
    enc: image::codecs::gif::GifEncoder<std::io::BufWriter<std::fs::File>>,
    w: u32,
    h: u32,
    /// Frames are written one behind: a frame's delay is only known when the next arrives.
    pending: Option<(Vec<u8>, Duration)>,
}

impl GifEncoder {
    #[cfg_attr(not(windows), allow(dead_code))]
    fn new(path: &PathBuf, w: u32, h: u32) -> Result<Self, String> {
        let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
        let mut enc = image::codecs::gif::GifEncoder::new_with_speed(std::io::BufWriter::new(file), 10);
        enc.set_repeat(image::codecs::gif::Repeat::Infinite).map_err(|e| e.to_string())?;
        Ok(Self { enc, w, h, pending: None })
    }

    fn write(&mut self, mut bgra: Vec<u8>, delay: Duration) -> Result<(), String> {
        for px in bgra.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        let img = image::RgbaImage::from_raw(self.w, self.h, bgra).ok_or("bad frame size")?;
        // GIF delays are in 1/100 s; at least 2 (browsers treat smaller as slow).
        let cs = ((delay.as_millis() as u32 + 5) / 10).max(2);
        let delay = image::Delay::from_numer_denom_ms(cs * 10, 1);
        self.enc.encode_frame(image::Frame::from_parts(img, 0, 0, delay)).map_err(|e| e.to_string())
    }
}

impl Encoder for GifEncoder {
    fn push(&mut self, bgra: Vec<u8>, t: Duration) -> Result<(), String> {
        if let Some((prev, pt)) = self.pending.take() {
            self.write(prev, t.saturating_sub(pt))?;
        }
        self.pending = Some((bgra, t));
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
    audio_stream: Option<u32>,
    info: Option<EncoderInfo>,
    len: u32,
    frame_dur: i64,
    last_t: Option<i64>,
}

#[cfg(windows)]
impl Mp4Encoder {
    fn new(path: &PathBuf, w: u32, h: u32, fps: u32, quality: f64, hevc: bool, audio: bool, hardware: bool) -> Result<Self, String> {
        use windows::core::HSTRING;
        use windows::Win32::Media::MediaFoundation::*;
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

        const MF_VERSION: u32 = 0x0002_0070;
        let size = ((w as u64) << 32) | h as u64;
        let rate = ((fps as u64) << 32) | 1;
        let par = (1u64 << 32) | 1;
        let bitrate = ((w as f64 * h as f64 * fps as f64 * quality.clamp(0.02, 0.5)) as u32).clamp(500_000, 50_000_000);

        let mk = || -> windows::core::Result<(IMFSinkWriter, u32, Option<u32>)> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                MFStartup(MF_VERSION, MFSTARTUP_FULL)?;

                let mut attrs: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut attrs, 2)?;
                let attrs = attrs.unwrap();
                attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, hardware as u32)?;
                // We pace frames ourselves; don't let the writer block us.
                attrs.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)?;
                let writer = MFCreateSinkWriterFromURL(&HSTRING::from(path.as_os_str()), None, &attrs)?;

                let out = MFCreateMediaType()?;
                out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                out.SetGUID(&MF_MT_SUBTYPE, if hevc { &MFVideoFormat_HEVC } else { &MFVideoFormat_H264 })?;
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

                // Sound: AAC 192 kbps from 48 kHz stereo 16-bit PCM.
                let audio_stream = if audio {
                    use crate::audio::{CHANNELS, RATE};
                    let aout = MFCreateMediaType()?;
                    aout.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                    aout.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC)?;
                    aout.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                    aout.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE)?;
                    aout.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, CHANNELS)?;
                    aout.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24_000)?;
                    let astream = writer.AddStream(&aout)?;
                    let ain = MFCreateMediaType()?;
                    ain.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                    ain.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
                    ain.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                    ain.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE)?;
                    ain.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, CHANNELS)?;
                    ain.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, CHANNELS * 2)?;
                    ain.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, RATE * CHANNELS * 2)?;
                    writer.SetInputMediaType(astream, &ain, None)?;
                    Some(astream)
                } else {
                    None
                };
                writer.BeginWriting()?;
                Ok((writer, stream, audio_stream))
            }
        };
        let (writer, stream, audio_stream) = mk().map_err(|e| {
            let msg = e.message().to_string();
            if hevc {
                format!("H.265: {msg} (Windows may need the free \"HEVC Video Extensions\" from the Microsoft Store; H.264 always works)")
            } else {
                format!("MP4: {msg}")
            }
        })?;
        let info = encoder_info(&writer, stream, hevc);
        Ok(Self { writer, stream, audio_stream, info, len: w * h * 4, frame_dur: 10_000_000 / fps as i64, last_t: None })
    }
}

/// Asks the sink writer which video encoder it loaded (after BeginWriting).
#[cfg(windows)]
fn encoder_info(writer: &windows::Win32::Media::MediaFoundation::IMFSinkWriter, stream: u32, hevc: bool) -> Option<EncoderInfo> {
    use windows::core::Interface;
    use windows::Win32::Media::MediaFoundation::*;
    unsafe {
        let ex: IMFSinkWriterEx = writer.cast().ok()?;
        for i in 0..16 {
            let mut cat = windows::core::GUID::zeroed();
            let mut t: Option<IMFTransform> = None;
            if ex.GetTransformForStream(stream, i, Some(&mut cat), &mut t).is_err() {
                break;
            }
            if cat != MFT_CATEGORY_VIDEO_ENCODER {
                continue;
            }
            let attrs = t?.GetAttributes().ok();
            // Hardware MFTs carry a hardware URL; the software one doesn't.
            let hardware = attrs.as_ref().map(|a| a.GetStringLength(&MFT_ENUM_HARDWARE_URL_Attribute).is_ok()).unwrap_or(false);
            let name = attrs.and_then(|a| {
                let mut p = windows::core::PWSTR::null();
                let mut len = 0u32;
                a.GetAllocatedString(&MFT_FRIENDLY_NAME_Attribute, &mut p, &mut len).ok()?;
                let s = p.to_string().ok();
                windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const _));
                s
            });
            let fallback = if hevc { "Microsoft H.265 (software)" } else { "Microsoft H.264 (software)" };
            return Some(EncoderInfo { name: name.unwrap_or_else(|| fallback.into()), hardware });
        }
        None
    }
}

/// Opens a throwaway MP4 writer to see which encoder would be used (Settings).
pub fn probe_encoder(hevc: bool, hardware: bool) -> Result<Option<EncoderInfo>, String> {
    #[cfg(windows)]
    {
        let path = std::env::temp_dir().join(format!("kakera-snap-probe-{}.mp4", std::process::id()));
        let result = Mp4Encoder::new(&path, 640, 360, 30, 0.1, hevc, false, hardware).map(|e| e.info.clone());
        unsafe { let _ = windows::Win32::Media::MediaFoundation::MFShutdown(); }
        let _ = std::fs::remove_file(&path);
        result
    }
    #[cfg(not(windows))]
    {
        let _ = (hevc, hardware);
        Ok(None)
    }
}

#[cfg(windows)]
impl Encoder for Mp4Encoder {
    fn info(&self) -> Option<EncoderInfo> {
        self.info.clone()
    }

    fn push(&mut self, bgra: Vec<u8>, t: Duration) -> Result<(), String> {
        use windows::Win32::Media::MediaFoundation::*;
        let mut t100 = (t.as_nanos() / 100) as i64;
        if let Some(last) = self.last_t {
            if t100 <= last {
                t100 = last + 1; // timestamps must increase
            }
        }
        self.last_t = Some(t100);
        let len = self.len;
        let dur = self.frame_dur;
        let write = || -> windows::core::Result<()> {
            unsafe {
                let buffer = MFCreateMemoryBuffer(len)?;
                let mut ptr: *mut u8 = std::ptr::null_mut();
                buffer.Lock(&mut ptr, None, None)?;
                std::ptr::copy_nonoverlapping(bgra.as_ptr(), ptr, (len as usize).min(bgra.len()));
                buffer.Unlock()?;
                buffer.SetCurrentLength(len)?;
                let sample = MFCreateSample()?;
                sample.AddBuffer(&buffer)?;
                sample.SetSampleTime(t100)?;
                sample.SetSampleDuration(dur)?;
                self.writer.WriteSample(self.stream, &sample)
            }
        };
        write().map_err(|e| format!("MP4: {}", e.message()))
    }

    fn push_audio(&mut self, pcm: Vec<i16>, t: Duration) -> Result<(), String> {
        use windows::Win32::Media::MediaFoundation::*;
        let Some(stream) = self.audio_stream else { return Ok(()) };
        if pcm.is_empty() {
            return Ok(());
        }
        let bytes = (pcm.len() * 2) as u32;
        let frames = pcm.len() as i64 / crate::audio::CHANNELS as i64;
        let write = || -> windows::core::Result<()> {
            unsafe {
                let buffer = MFCreateMemoryBuffer(bytes)?;
                let mut ptr: *mut u8 = std::ptr::null_mut();
                buffer.Lock(&mut ptr, None, None)?;
                std::ptr::copy_nonoverlapping(pcm.as_ptr() as *const u8, ptr, bytes as usize);
                buffer.Unlock()?;
                buffer.SetCurrentLength(bytes)?;
                let sample = MFCreateSample()?;
                sample.AddBuffer(&buffer)?;
                sample.SetSampleTime((t.as_nanos() / 100) as i64)?;
                sample.SetSampleDuration(frames * 10_000_000 / crate::audio::RATE as i64)?;
                self.writer.WriteSample(stream, &sample)
            }
        };
        write().map_err(|e| format!("MP4 audio: {}", e.message()))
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
    #[allow(dead_code)]
    fn new(_: &PathBuf, _: u32, _: u32, _: u32, _: f64, _: bool, _: bool, _: bool) -> Result<Self, String> {
        Err("MP4 recording is only available on Windows".into())
    }
}

#[cfg(not(windows))]
impl Encoder for Mp4Encoder {
    fn push(&mut self, _: Vec<u8>, _: Duration) -> Result<(), String> { Ok(()) }
    fn finish(self: Box<Self>, _: Duration) -> Result<(), String> { Ok(()) }
}
