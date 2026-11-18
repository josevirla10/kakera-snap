//! Audio for screen recordings (Windows): system sound (WASAPI loopback of the
//! default output) and/or a microphone (default or chosen), each with its own
//! volume, mixed into 48 kHz stereo 16-bit PCM chunks on the recording timeline.
//!
//! Loopback delivers nothing while no sound plays, so the mixer fills gaps with
//! silence based on the clock; that keeps audio and video in sync.

#![cfg_attr(not(windows), allow(dead_code))]

pub const RATE: u32 = 48_000;
pub const CHANNELS: u32 = 2;

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    System,
    Mic,
}

/// One sound source to record: which, from which device (None = Windows
/// default) and at what volume (1.0 = unchanged).
#[derive(Clone)]
pub struct SourceSpec {
    pub kind: Kind,
    pub device: Option<String>,
    pub gain: f32,
}

/// "none" | "system" | "mic" | "both" → the sources to open.
pub fn sources(mode: &str, mic_device: Option<String>, mic_gain: f32, system_gain: f32) -> Vec<SourceSpec> {
    let sys = SourceSpec { kind: Kind::System, device: None, gain: system_gain };
    let mic = SourceSpec { kind: Kind::Mic, device: mic_device.filter(|d| !d.is_empty()), gain: mic_gain };
    match mode {
        "system" => vec![sys],
        "mic" => vec![mic],
        "both" => vec![sys, mic],
        _ => vec![],
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[cfg(windows)]
pub use imp::*;

#[cfg(windows)]
mod imp {
    use super::*;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    /// How far behind the clock the mixer stays, so late device packets still fit.
    const LATENCY: Duration = Duration::from_millis(120);
    /// A source more than this ahead of the clock gets trimmed (device clock drift).
    const MAX_QUEUE_FRAMES: usize = (RATE as usize) / 2;

    fn com_init() {
        unsafe {
            let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
        }
    }

    fn enumerator() -> windows::core::Result<windows::Win32::Media::Audio::IMMDeviceEnumerator> {
        use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
        unsafe { CoCreateInstance(&windows::Win32::Media::Audio::MMDeviceEnumerator, None, CLSCTX_ALL) }
    }

    /// Microphones (and other inputs) currently connected, with their names.
    pub fn list_inputs() -> Result<Vec<InputDevice>, String> {
        use windows::Win32::Foundation::PROPERTYKEY;
        use windows::Win32::Media::Audio::*;
        use windows::Win32::System::Com::StructuredStorage::PropVariantToBSTR;
        use windows::Win32::System::Com::STGM_READ;
        // PKEY_Device_FriendlyName
        let name_key = PROPERTYKEY { fmtid: windows::core::GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };
        com_init();
        let run = || -> windows::core::Result<Vec<InputDevice>> {
            unsafe {
                let e = enumerator()?;
                let default_id = e
                    .GetDefaultAudioEndpoint(eCapture, eConsole)
                    .and_then(|d| d.GetId())
                    .map(|p| p.to_string().unwrap_or_default())
                    .unwrap_or_default();
                let col = e.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
                let mut out = Vec::new();
                for i in 0..col.GetCount()? {
                    let d = col.Item(i)?;
                    let id = d.GetId()?.to_string().unwrap_or_default();
                    let name = d
                        .OpenPropertyStore(STGM_READ)
                        .and_then(|ps| ps.GetValue(&name_key))
                        .and_then(|v| PropVariantToBSTR(&v))
                        .map(|b| b.to_string())
                        .unwrap_or_else(|_| id.clone());
                    out.push(InputDevice { is_default: id == default_id, id, name });
                }
                Ok(out)
            }
        };
        run().map_err(|e| e.message().to_string())
    }

    /// One opened device: converts its packets to stereo f32 at 48 kHz.
    struct Device {
        client: windows::Win32::Media::Audio::IAudioClient,
        capture: windows::Win32::Media::Audio::IAudioCaptureClient,
        gain: f32,
        channels: usize,
        rate: u32,
        float: bool,
        bits: u16,
        /// Resampler position (fraction of an input frame) and last input frame.
        pos: f64,
        last: [f32; 2],
        queue: VecDeque<[f32; 2]>,
    }

    impl Device {
        fn open(spec: &SourceSpec) -> Result<Self, String> {
            use windows::core::HSTRING;
            use windows::Win32::Media::Audio::*;
            use windows::Win32::System::Com::CLSCTX_ALL;
            let run = || -> windows::core::Result<Device> {
                unsafe {
                    let e = enumerator()?;
                    let device = match (&spec.device, spec.kind) {
                        // A chosen mic that's gone (unplugged) falls back to the default one.
                        (Some(id), Kind::Mic) => e.GetDevice(&HSTRING::from(id.as_str()))
                            .or_else(|_| e.GetDefaultAudioEndpoint(eCapture, eConsole))?,
                        (_, Kind::Mic) => e.GetDefaultAudioEndpoint(eCapture, eConsole)?,
                        (_, Kind::System) => e.GetDefaultAudioEndpoint(eRender, eConsole)?,
                    };
                    let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
                    let fmt = client.GetMixFormat()?;
                    let f = &*fmt;
                    // WAVE_FORMAT_EXTENSIBLE: the real type is in the SubFormat GUID.
                    let float = match f.wFormatTag {
                        3 => true,
                        0xFFFE => {
                            let ext = &*(fmt as *const WAVEFORMATEXTENSIBLE);
                            let sub = std::ptr::addr_of!(ext.SubFormat).read_unaligned();
                            sub.data1 == 3
                        }
                        _ => false,
                    };
                    let (channels, rate, bits) = (f.nChannels as usize, f.nSamplesPerSec, f.wBitsPerSample);
                    let flags = if spec.kind == Kind::System { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 };
                    client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 2_000_000, 0, fmt, None)?;
                    windows::Win32::System::Com::CoTaskMemFree(Some(fmt as *const _));
                    let capture: IAudioCaptureClient = client.GetService()?;
                    client.Start()?;
                    Ok(Device {
                        client, capture, gain: spec.gain, channels, rate, float, bits,
                        pos: 0.0, last: [0.0; 2], queue: VecDeque::new(),
                    })
                }
            };
            run().map_err(|e| {
                let what = if spec.kind == Kind::System { "system sound" } else { "microphone" };
                format!("Audio ({what}): {}", e.message())
            })
        }

        /// Reads every pending packet. With `keep` false (paused) the data is discarded.
        fn pump(&mut self, keep: bool) {
            use windows::Win32::Media::Audio::AUDCLNT_BUFFERFLAGS_SILENT;
            unsafe {
                while let Ok(n) = self.capture.GetNextPacketSize() {
                    if n == 0 {
                        break;
                    }
                    let mut data: *mut u8 = std::ptr::null_mut();
                    let mut frames = 0u32;
                    let mut flags = 0u32;
                    if self.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None).is_err() {
                        break;
                    }
                    if keep {
                        let silent = flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                        for i in 0..frames as usize {
                            let frame = if silent || data.is_null() { [0.0, 0.0] } else { self.read_frame(data, i) };
                            self.resample_push([frame[0] * self.gain, frame[1] * self.gain]);
                        }
                    }
                    let _ = self.capture.ReleaseBuffer(frames);
                }
            }
        }

        unsafe fn read_frame(&self, data: *const u8, i: usize) -> [f32; 2] {
            let bytes = (self.bits / 8) as usize;
            let at = |ch: usize| -> f32 {
                let p = data.add((i * self.channels + ch) * bytes);
                match (self.float, self.bits) {
                    (true, 32) => (p as *const f32).read_unaligned(),
                    (false, 16) => (p as *const i16).read_unaligned() as f32 / 32768.0,
                    (false, 24) => {
                        let v = (p.read() as i32) | ((p.add(1).read() as i32) << 8) | ((p.add(2).read() as i8 as i32) << 16);
                        v as f32 / 8_388_608.0
                    }
                    (false, 32) => (p as *const i32).read_unaligned() as f32 / 2_147_483_648.0,
                    _ => 0.0,
                }
            };
            let l = at(0);
            let r = if self.channels > 1 { at(1) } else { l };
            [l, r]
        }

        /// Linear resampling from the device rate to 48 kHz.
        fn resample_push(&mut self, frame: [f32; 2]) {
            if self.rate == RATE {
                self.queue.push_back(frame);
                return;
            }
            let step = self.rate as f64 / RATE as f64;
            while self.pos <= 1.0 {
                let k = self.pos as f32;
                self.queue.push_back([
                    self.last[0] + (frame[0] - self.last[0]) * k,
                    self.last[1] + (frame[1] - self.last[1]) * k,
                ]);
                self.pos += step;
            }
            self.pos -= 1.0;
            self.last = frame;
        }
    }

    impl Drop for Device {
        fn drop(&mut self) {
            unsafe { let _ = self.client.Stop(); }
        }
    }

    /// Runs on its own thread until `stop`. `clock()` gives the recording time
    /// (pauses excluded), or None while paused. `emit(pcm, t)` receives each mixed
    /// chunk with its position on the timeline.
    pub fn run(
        sources: Vec<SourceSpec>,
        stop: Arc<AtomicBool>,
        clock: impl Fn() -> Option<Duration>,
        mut emit: impl FnMut(Vec<i16>, Duration),
        ready: impl FnOnce(Result<(), String>),
    ) {
        com_init();
        let mut devices = Vec::new();
        for s in &sources {
            match Device::open(s) {
                Ok(d) => devices.push(d),
                Err(e) => { ready(Err(e)); return; }
            }
        }
        ready(Ok(()));

        let mut written: u64 = 0; // frames emitted so far
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(10));
            let now = clock();
            for d in devices.iter_mut() {
                d.pump(now.is_some());
            }
            let Some(now) = now else { continue };
            let target = (now.saturating_sub(LATENCY).as_secs_f64() * RATE as f64) as u64;
            if target <= written {
                continue;
            }
            let n = (target - written) as usize;
            let mut mix = vec![[0.0f32; 2]; n];
            for d in devices.iter_mut() {
                // Drift: a device running ahead of the clock gets its oldest audio trimmed.
                while d.queue.len() > n + MAX_QUEUE_FRAMES {
                    d.queue.pop_front();
                }
                for slot in mix.iter_mut() {
                    // Missing audio (loopback while nothing plays) stays silent.
                    let Some(f) = d.queue.pop_front() else { break };
                    slot[0] += f[0];
                    slot[1] += f[1];
                }
            }
            let pcm: Vec<i16> = mix
                .iter()
                .flat_map(|f| f.iter().map(|v| (v.clamp(-1.0, 1.0) * 32767.0) as i16))
                .collect();
            emit(pcm, Duration::from_secs_f64(written as f64 / RATE as f64));
            written += n as u64;
        }
    }

    /// Live level meter for Settings: peak per source (0–1, volume applied),
    /// stored as f32 bits in `levels` (index 0 = system, 1 = mic).
    pub fn meter(sources: Vec<SourceSpec>, stop: Arc<AtomicBool>, levels: Arc<[AtomicU32; 2]>) -> Result<(), String> {
        com_init();
        let mut devices = Vec::new();
        for s in &sources {
            devices.push((s.kind, Device::open(s)?));
        }
        let mut peaks = [0.0f32; 2];
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(40));
            for (kind, d) in devices.iter_mut() {
                d.pump(true);
                let peak = d.queue.drain(..).fold(0.0f32, |m, f| m.max(f[0].abs()).max(f[1].abs()));
                let i = if *kind == Kind::System { 0 } else { 1 };
                // Fast attack, slow release, like a real meter.
                peaks[i] = if peak > peaks[i] { peak } else { peaks[i] * 0.85 };
                levels[i].store(peaks[i].min(2.0).to_bits(), Ordering::Relaxed);
            }
        }
        Ok(())
    }
}
