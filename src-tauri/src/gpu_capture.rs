//! GPU screen capture for MP4 recording (Windows 8+).
//!
//! DXGI Desktop Duplication hands us the monitor's image as a texture on the
//! graphics card; we crop it, draw the cursor, and let the D3D11 video processor
//! scale it and convert it to NV12. The NV12 texture goes straight to the Media
//! Foundation encoder, so frames never travel through system memory when the
//! encoder is a hardware one (NVENC, Quick Sync, AMF).
//!
//! Only used when the area lies on a single, unrotated monitor; otherwise (or if
//! anything fails) the recorder falls back to the GDI grabber in `native.rs`.

use std::time::{Duration, Instant};

use windows::core::Interface;
use windows::Win32::Foundation::{HMODULE, RECT};
use windows::Win32::Graphics::Direct3D::*;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::Media::MediaFoundation::*;

/// COM pointer moved to another thread. D3D11 (with multithread protection on)
/// and Media Foundation objects are free-threaded; windows-rs just doesn't know.
pub struct SendCom<T>(pub T);
unsafe impl<T> Send for SendCom<T> {}

/// Samples in the pool: frames waiting for the encoder plus those it holds.
const POOL: u32 = 10;

pub struct GpuCapture {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    video_device: ID3D11VideoDevice,
    video_context: ID3D11VideoContext,
    enumerator: ID3D11VideoProcessorEnumerator,
    processor: ID3D11VideoProcessor,
    output: IDXGIOutput1,
    dup: Option<IDXGIOutputDuplication>,
    last_retry: Instant,
    /// Latest desktop image of the area (kept between frames with no change).
    desk: ID3D11Texture2D,
    /// `desk` plus the cursor; the video processor's input.
    compose: ID3D11Texture2D,
    input_view: ID3D11VideoProcessorInputView,
    manager: IMFDXGIDeviceManager,
    allocator: IMFVideoSampleAllocatorEx,
    /// Area in physical desktop pixels and its offset inside the monitor.
    src: (i32, i32, u32, u32),
    origin: (i32, i32),
    cursor: bool,
}

fn err(e: windows::core::Error) -> String {
    format!("GPU capture: {}", e.message())
}

impl GpuCapture {
    /// `src` = desktop rect (physical px), `out` = encoded size (even numbers).
    /// Call on a thread where COM (MTA) and MFStartup are initialized.
    pub fn new(src: (i32, i32, u32, u32), out: (u32, u32), cursor: bool) -> Result<Self, String> {
        unsafe {
            let (adapter, output, mon) = find_output(src).ok_or("area isn't on a single monitor")?;
            if mon.Rotation != DXGI_MODE_ROTATION_IDENTITY && mon.Rotation != DXGI_MODE_ROTATION_UNSPECIFIED {
                return Err("rotated monitor".into());
            }
            let origin = (mon.DesktopCoordinates.left, mon.DesktopCoordinates.top);

            let mut device = None;
            let mut context = None;
            D3D11CreateDevice(
                &adapter,
                D3D_DRIVER_TYPE_UNKNOWN,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
                Some(&[D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_10_0]),
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )
            .map_err(err)?;
            let device: ID3D11Device = device.ok_or("no D3D11 device")?;
            let context: ID3D11DeviceContext = context.ok_or("no D3D11 context")?;
            // The encoder uses the device from its own thread.
            if let Ok(mt) = device.cast::<ID3D11Multithread>() {
                let _ = mt.SetMultithreadProtected(true);
            }
            let video_device: ID3D11VideoDevice = device.cast().map_err(err)?;
            let video_context: ID3D11VideoContext = context.cast().map_err(err)?;

            let dup = duplicate(&output, &device).map_err(err)?;

            let (w, h) = (src.2, src.3);
            let tex = |bind: D3D11_BIND_FLAG, misc: D3D11_RESOURCE_MISC_FLAG| -> Result<ID3D11Texture2D, String> {
                let desc = D3D11_TEXTURE2D_DESC {
                    Width: w,
                    Height: h,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: bind.0 as u32,
                    CPUAccessFlags: 0,
                    MiscFlags: misc.0 as u32,
                };
                let mut t = None;
                device.CreateTexture2D(&desc, None, Some(&mut t)).map_err(err)?;
                t.ok_or_else(|| "CreateTexture2D".to_string())
            };
            let desk = tex(D3D11_BIND_SHADER_RESOURCE, D3D11_RESOURCE_MISC_FLAG(0))?;
            // GDI-compatible so the cursor can be drawn with DrawIconEx.
            let compose = tex(D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE, D3D11_RESOURCE_MISC_GDI_COMPATIBLE)?;

            let rate = DXGI_RATIONAL { Numerator: 60, Denominator: 1 };
            let content = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
                InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
                InputFrameRate: rate,
                InputWidth: w,
                InputHeight: h,
                OutputFrameRate: rate,
                OutputWidth: out.0,
                OutputHeight: out.1,
                Usage: D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
            };
            let enumerator = video_device.CreateVideoProcessorEnumerator(&content).map_err(err)?;
            let processor = video_device.CreateVideoProcessor(&enumerator, 0).map_err(err)?;
            let in_desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
                FourCC: 0,
                ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
                Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPIV { MipSlice: 0, ArraySlice: 0 } },
            };
            let mut input_view = None;
            video_device.CreateVideoProcessorInputView(&compose, &enumerator, &in_desc, Some(&mut input_view)).map_err(err)?;
            let input_view = input_view.ok_or("no input view")?;

            // Screen RGB (full range) → BT.709 limited range, what players expect.
            let rgb_full = D3D11_VIDEO_PROCESSOR_COLOR_SPACE { _bitfield: 0 };
            let yuv_709 = D3D11_VIDEO_PROCESSOR_COLOR_SPACE { _bitfield: (1 << 2) | (1 << 4) };
            video_context.VideoProcessorSetStreamColorSpace(&processor, 0, &rgb_full);
            video_context.VideoProcessorSetOutputColorSpace(&processor, &yuv_709);
            video_context.VideoProcessorSetStreamFrameFormat(&processor, 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
            video_context.VideoProcessorSetStreamAutoProcessingMode(&processor, 0, false);

            // Device manager shared with the encoder, and a pool of NV12 samples.
            let mut token = 0u32;
            let mut manager = None;
            MFCreateDXGIDeviceManager(&mut token, &mut manager).map_err(err)?;
            let manager = manager.ok_or("no DXGI device manager")?;
            manager.ResetDevice(&device, token).map_err(err)?;

            let mut raw = std::ptr::null_mut();
            MFCreateVideoSampleAllocatorEx(&IMFVideoSampleAllocatorEx::IID, &mut raw).map_err(err)?;
            let allocator = IMFVideoSampleAllocatorEx::from_raw(raw);
            allocator.SetDirectXManager(&manager).map_err(err)?;
            let mt = nv12_type(out.0, out.1).map_err(err)?;
            let init = |bind: u32| -> windows::core::Result<()> {
                let mut attrs = None;
                MFCreateAttributes(&mut attrs, 1)?;
                let attrs = attrs.unwrap();
                attrs.SetUINT32(&MF_SA_D3D11_BINDFLAGS, bind)?;
                allocator.InitializeSampleAllocatorEx(2, POOL, &attrs, &mt)
            };
            // Some drivers refuse the encoder bind flag; render target alone works too.
            init((D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_VIDEO_ENCODER.0) as u32)
                .or_else(|_| init(D3D11_BIND_RENDER_TARGET.0 as u32))
                .map_err(err)?;

            let mut me = Self {
                device,
                context,
                video_device,
                video_context,
                enumerator,
                processor,
                output,
                dup: Some(dup),
                last_retry: Instant::now(),
                desk,
                compose,
                input_view,
                manager,
                allocator,
                src,
                origin,
                cursor,
            };
            // The first frame always carries the full image; wait a little for it.
            me.update(100);
            Ok(me)
        }
    }

    pub fn manager(&self) -> IMFDXGIDeviceManager {
        self.manager.clone()
    }

    /// Takes in the newest desktop image, if there is one. Keeps the last one
    /// when nothing changed or the duplication is lost (UAC prompt, mode change).
    fn update(&mut self, timeout_ms: u32) {
        unsafe {
            if self.dup.is_none() {
                if self.last_retry.elapsed() < Duration::from_millis(250) {
                    return;
                }
                self.last_retry = Instant::now();
                self.dup = duplicate(&self.output, &self.device).ok();
            }
            let Some(dup) = &self.dup else { return };
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut res: Option<IDXGIResource> = None;
            match dup.AcquireNextFrame(timeout_ms, &mut info, &mut res) {
                Ok(()) => {
                    if info.LastPresentTime != 0 {
                        if let Some(tex) = res.and_then(|r| r.cast::<ID3D11Texture2D>().ok()) {
                            let (x, y) = ((self.src.0 - self.origin.0) as u32, (self.src.1 - self.origin.1) as u32);
                            let b = D3D11_BOX { left: x, top: y, front: 0, right: x + self.src.2, bottom: y + self.src.3, back: 1 };
                            self.context.CopySubresourceRegion(&self.desk, 0, 0, 0, 0, &tex, 0, Some(&b));
                        }
                    }
                    let _ = dup.ReleaseFrame();
                }
                Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => {}
                Err(_) => self.dup = None, // access lost: recreate on a later frame
            }
        }
    }

    /// Captures a frame as an NV12 sample ready for the encoder. `None` when every
    /// pooled sample is still with the encoder (the frame is dropped).
    pub fn grab(&mut self) -> Result<Option<IMFSample>, String> {
        self.update(0);
        unsafe {
            self.context.CopyResource(&self.compose, &self.desk);
            if self.cursor {
                self.draw_cursor();
            }
            let sample = match self.allocator.AllocateSample() {
                Ok(s) => s,
                Err(e) if e.code() == MF_E_SAMPLEALLOCATOR_EMPTY => return Ok(None),
                Err(e) => return Err(err(e)),
            };
            let buffer = sample.GetBufferByIndex(0).map_err(err)?;
            // The sink writer rejects buffers whose length is 0 (E_INVALIDARG).
            if let Ok(b2d) = buffer.cast::<IMF2DBuffer>() {
                if let Ok(len) = b2d.GetContiguousLength() {
                    let _ = buffer.SetCurrentLength(len);
                }
            }
            let dxgi: IMFDXGIBuffer = buffer.cast().map_err(err)?;
            let mut raw = std::ptr::null_mut();
            dxgi.GetResource(&ID3D11Texture2D::IID, &mut raw).map_err(err)?;
            let target = ID3D11Texture2D::from_raw(raw);
            let index = dxgi.GetSubresourceIndex().unwrap_or(0);

            let out_desc = if index == 0 {
                D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                    ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
                    Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 { Texture2D: D3D11_TEX2D_VPOV { MipSlice: 0 } },
                }
            } else {
                D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                    ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2DARRAY,
                    Anonymous: D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC_0 {
                        Texture2DArray: D3D11_TEX2D_ARRAY_VPOV { MipSlice: 0, FirstArraySlice: index, ArraySize: 1 },
                    },
                }
            };
            let mut out_view = None;
            self.video_device
                .CreateVideoProcessorOutputView(&target, &self.enumerator, &out_desc, Some(&mut out_view))
                .map_err(err)?;
            let out_view = out_view.ok_or("no output view")?;

            let stream = D3D11_VIDEO_PROCESSOR_STREAM {
                Enable: true.into(),
                pInputSurface: std::mem::ManuallyDrop::new(Some(self.input_view.clone())),
                ..Default::default()
            };
            let streams = [stream];
            let r = self.video_context.VideoProcessorBlt(&self.processor, &out_view, 0, &streams);
            let [mut stream] = streams;
            std::mem::ManuallyDrop::drop(&mut stream.pInputSurface);
            r.map_err(err)?;
            Ok(Some(sample))
        }
    }

    fn draw_cursor(&self) {
        use windows::Win32::Graphics::Gdi::DeleteObject;
        use windows::Win32::UI::WindowsAndMessaging::{
            DrawIconEx, GetCursorInfo, GetIconInfo, CURSORINFO, CURSOR_SHOWING, DI_NORMAL, HICON, ICONINFO,
        };
        unsafe {
            let mut ci = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
            if GetCursorInfo(&mut ci).is_err() || (ci.flags.0 & CURSOR_SHOWING.0) == 0 {
                return;
            }
            let (x, y) = (ci.ptScreenPos.x - self.src.0, ci.ptScreenPos.y - self.src.1);
            // Skip when the cursor is clearly outside the area (big cursors are ~256 px).
            if x < -256 || y < -256 || x > self.src.2 as i32 + 256 || y > self.src.3 as i32 + 256 {
                return;
            }
            let hicon = HICON(ci.hCursor.0);
            let mut ii = ICONINFO::default();
            if GetIconInfo(hicon, &mut ii).is_err() {
                return;
            }
            if !ii.hbmColor.is_invalid() { let _ = DeleteObject(ii.hbmColor.into()); }
            if !ii.hbmMask.is_invalid() { let _ = DeleteObject(ii.hbmMask.into()); }
            let Ok(surface) = self.compose.cast::<IDXGISurface1>() else { return };
            let Ok(dc) = surface.GetDC(false) else { return };
            let _ = DrawIconEx(dc, x - ii.xHotspot as i32, y - ii.yHotspot as i32, hicon, 0, 0, 0, None, DI_NORMAL);
            let _ = surface.ReleaseDC(None::<*const RECT>);
        }
    }
}

/// The NV12 type the encoder receives (BT.709, limited range).
pub fn nv12_type(w: u32, h: u32) -> windows::core::Result<IMFMediaType> {
    unsafe {
        let t = MFCreateMediaType()?;
        t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        t.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?;
        t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        t.SetUINT64(&MF_MT_FRAME_SIZE, ((w as u64) << 32) | h as u64)?;
        t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1)?;
        t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?;
        t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
        Ok(t)
    }
}

/// The adapter and monitor that fully contain the area.
unsafe fn find_output(src: (i32, i32, u32, u32)) -> Option<(IDXGIAdapter1, IDXGIOutput1, DXGI_OUTPUT_DESC)> {
    let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
    let (x0, y0, x1, y1) = (src.0, src.1, src.0 + src.2 as i32, src.1 + src.3 as i32);
    let mut a = 0;
    while let Ok(adapter) = factory.EnumAdapters1(a) {
        let mut o = 0;
        while let Ok(output) = adapter.EnumOutputs(o) {
            if let Ok(desc) = output.GetDesc() {
                let r = desc.DesktopCoordinates;
                if desc.AttachedToDesktop.as_bool() && x0 >= r.left && y0 >= r.top && x1 <= r.right && y1 <= r.bottom {
                    return Some((adapter, output.cast().ok()?, desc));
                }
            }
            o += 1;
        }
        a += 1;
    }
    None
}

/// Per-monitor DPI aware apps need DuplicateOutput1; older Windows only has DuplicateOutput.
unsafe fn duplicate(output: &IDXGIOutput1, device: &ID3D11Device) -> windows::core::Result<IDXGIOutputDuplication> {
    if let Ok(o5) = output.cast::<IDXGIOutput5>() {
        if let Ok(d) = o5.DuplicateOutput1(device, 0, &[DXGI_FORMAT_B8G8R8A8_UNORM]) {
            return Ok(d);
        }
    }
    output.DuplicateOutput(device)
}
