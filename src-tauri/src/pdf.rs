//! Minimal PDF writer: one image per page, embedded as JPEG (DCTDecode), page
//! size matching the image at 96 dpi so it shows 1:1 at 100 % zoom.

use image::{ImageEncoder, RgbaImage};
use std::io::Write;

/// Flattens transparency onto white and encodes as JPEG.
fn to_jpeg(img: &RgbaImage, quality: u8) -> Result<Vec<u8>, String> {
    let (w, h) = img.dimensions();
    let mut rgb = image::RgbImage::new(w, h);
    for (src, dst) in img.pixels().zip(rgb.pixels_mut()) {
        let a = src[3] as u32;
        let blend = |c: u8| ((c as u32 * a + 255 * (255 - a)) / 255) as u8;
        *dst = image::Rgb([blend(src[0]), blend(src[1]), blend(src[2])]);
    }
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100))
        .write_image(&rgb, w, h, image::ExtendedColorType::Rgb8)
        .map_err(|e| e.to_string())?;
    Ok(out)
}

pub fn write_pdf(path: &str, pages: &[RgbaImage], quality: u8) -> Result<(), String> {
    if pages.is_empty() {
        return Err("No pages".into());
    }
    let mut buf: Vec<u8> = Vec::new();
    let mut offsets: Vec<usize> = Vec::new(); // byte offset of object n+1
    buf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    // Objects: 1 catalog, 2 pages tree, then per page: page, contents, image.
    let n = pages.len();
    let page_id = |i: usize| 3 + i * 3;
    let kids: Vec<String> = (0..n).map(|i| format!("{} 0 R", page_id(i))).collect();

    let obj = |buf: &mut Vec<u8>, offsets: &mut Vec<usize>, body: &[u8]| {
        offsets.push(buf.len());
        let id = offsets.len();
        buf.extend_from_slice(format!("{id} 0 obj\n").as_bytes());
        buf.extend_from_slice(body);
        buf.extend_from_slice(b"\nendobj\n");
    };

    obj(&mut buf, &mut offsets, b"<< /Type /Catalog /Pages 2 0 R >>");
    obj(&mut buf, &mut offsets, format!("<< /Type /Pages /Kids [{}] /Count {n} >>", kids.join(" ")).as_bytes());

    for (i, img) in pages.iter().enumerate() {
        let (w, h) = img.dimensions();
        // 96 px per inch, 72 points per inch.
        let (pw, ph) = (w as f64 * 0.75, h as f64 * 0.75);
        let (pid, cid, iid) = (page_id(i), page_id(i) + 1, page_id(i) + 2);
        let _ = pid;
        obj(&mut buf, &mut offsets, format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw:.2} {ph:.2}] /Resources << /XObject << /Im{i} {iid} 0 R >> >> /Contents {cid} 0 R >>"
        ).as_bytes());
        let content = format!("q {pw:.2} 0 0 {ph:.2} 0 0 cm /Im{i} Do Q");
        obj(&mut buf, &mut offsets, format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()).as_bytes());
        let jpeg = to_jpeg(img, quality)?;
        let mut body = format!(
            "<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
            jpeg.len()
        ).into_bytes();
        body.extend_from_slice(&jpeg);
        body.extend_from_slice(b"\nendstream");
        obj(&mut buf, &mut offsets, &body);
    }

    let xref_at = buf.len();
    let count = offsets.len() + 1;
    buf.extend_from_slice(format!("xref\n0 {count}\n0000000000 65535 f \n").as_bytes());
    for off in &offsets {
        buf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    buf.extend_from_slice(format!("trailer\n<< /Size {count} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n").as_bytes());

    let mut f = std::fs::File::create(path).map_err(|e| e.to_string())?;
    f.write_all(&buf).map_err(|e| e.to_string())
}
