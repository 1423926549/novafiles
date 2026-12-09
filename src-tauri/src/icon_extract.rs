use std::collections::HashMap;
use std::sync::{OnceLock, RwLock};

static ICON_CACHE: OnceLock<RwLock<HashMap<String, Option<String>>>> = OnceLock::new();

fn cache() -> &'static RwLock<HashMap<String, Option<String>>> {
    ICON_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

#[cfg(windows)]
mod win_icon {
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;

    pub const SHGFI_ICON: u32 = 0x000000100;
    pub const SHGFI_LARGEICON: u32 = 0x000000000;
    pub const DI_NORMAL: u32 = 0x0003;
    pub const BI_RGB: u32 = 0;
    pub const DIB_RGB_COLORS: u32 = 0;

    #[repr(C)]
    pub struct SHFILEINFOW {
        pub h_icon: isize,
        pub i_icon: i32,
        pub dw_attributes: u32,
        pub sz_display_name: [u16; 260],
        pub sz_type_name: [u16; 80],
    }

    const _: () = assert!(std::mem::size_of::<SHFILEINFOW>() == 696);

    #[repr(C)]
    pub struct BITMAPINFOHEADER {
        pub bi_size: u32,
        pub bi_width: i32,
        pub bi_height: i32,
        pub bi_planes: u16,
        pub bi_bit_count: u16,
        pub bi_compression: u32,
        pub bi_size_image: u32,
        pub bi_x_pels_per_meter: i32,
        pub bi_y_pels_per_meter: i32,
        pub bi_clr_used: u32,
        pub bi_clr_important: u32,
    }

    const _: () = assert!(std::mem::size_of::<BITMAPINFOHEADER>() == 40);

    #[repr(C)]
    pub struct BITMAPINFO {
        pub bmi_header: BITMAPINFOHEADER,
        pub bmi_colors: [u32; 1],
    }

    #[repr(C)]
    pub struct ICONINFO {
        pub f_icon: i32,
        pub x_hotspot: u32,
        pub y_hotspot: u32,
        pub hbm_mask: isize,
        pub hbm_color: isize,
    }

    #[link(name = "shell32")]
    extern "system" {
        pub fn SHGetFileInfoW(
            pszPath: *const u16,
            dwFileAttributes: u32,
            psfi: *mut SHFILEINFOW,
            cbFileInfo: u32,
            uFlags: u32,
        ) -> usize;
        pub fn ExtractIconExW(
            lpszFile: *const u16,
            nIconIndex: i32,
            phiconLarge: *mut isize,
            phiconSmall: *mut isize,
            nIcons: u32,
        ) -> u32;
    }

    #[link(name = "user32")]
    extern "system" {
        pub fn DrawIconEx(
            hdc: isize,
            xLeft: i32,
            yTop: i32,
            hIcon: isize,
            cxWidth: i32,
            cyWidth: i32,
            istepIfAniCur: u32,
            hbrFlickerFreeDraw: isize,
            diFlags: u32,
        ) -> i32;
        pub fn DestroyIcon(hIcon: isize) -> i32;
        pub fn GetIconInfo(hIcon: isize, piconinfo: *mut ICONINFO) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        pub fn CreateCompatibleDC(hdc: isize) -> isize;
        pub fn DeleteDC(hdc: isize) -> i32;
        pub fn CreateDIBSection(
            hdc: isize,
            pbmi: *const BITMAPINFO,
            usage: u32,
            ppvBits: *mut *mut c_void,
            hSection: isize,
            offset: u32,
        ) -> isize;
        pub fn SelectObject(hdc: isize, h: isize) -> isize;
        pub fn DeleteObject(ho: isize) -> i32;
        pub fn GetDIBits(
            hdc: isize,
            hbm: isize,
            start: u32,
            cLines: u32,
            lpvBits: *mut c_void,
            lpbmi: *mut BITMAPINFO,
            usage: u32,
        ) -> i32;
    }

    pub fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    struct IconGuard(isize);
    impl Drop for IconGuard {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe {
                    DestroyIcon(self.0);
                }
            }
        }
    }

    struct DcGuard(isize);
    impl Drop for DcGuard {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe {
                    DeleteDC(self.0);
                }
            }
        }
    }

    struct ObjGuard(isize);
    impl Drop for ObjGuard {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe {
                    DeleteObject(self.0);
                }
            }
        }
    }

    pub fn extract_32x32_rgba(exe_path: &str) -> Option<Vec<u8>> {
        let wide = to_wide(exe_path);
        let mut shfi: SHFILEINFOW = unsafe { std::mem::zeroed() };
        let res = unsafe {
            SHGetFileInfoW(
                wide.as_ptr(),
                0,
                &mut shfi,
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            )
        };
        let mut h_icon = if res != 0 { shfi.h_icon } else { 0 };
        if h_icon == 0 {
            let mut large = 0isize;
            let count = unsafe {
                ExtractIconExW(wide.as_ptr(), 0, &mut large, std::ptr::null_mut(), 1)
            };
            if count > 0 && large != 0 {
                h_icon = large;
            }
        }
        if h_icon == 0 {
            return None;
        }
        let _icon_guard = IconGuard(h_icon);

        let hdc = unsafe { CreateCompatibleDC(0) };
        if hdc == 0 {
            return None;
        }
        let _dc_guard = DcGuard(hdc);

        let bmi = BITMAPINFO {
            bmi_header: BITMAPINFOHEADER {
                bi_size: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                bi_width: 32,
                bi_height: -32, // top-down
                bi_planes: 1,
                bi_bit_count: 32,
                bi_compression: BI_RGB,
                bi_size_image: 0,
                bi_x_pels_per_meter: 0,
                bi_y_pels_per_meter: 0,
                bi_clr_used: 0,
                bi_clr_important: 0,
            },
            bmi_colors: [0],
        };

        let mut bits_ptr: *mut c_void = std::ptr::null_mut();
        let hbm = unsafe {
            CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &mut bits_ptr, 0, 0)
        };
        if hbm == 0 || bits_ptr.is_null() {
            return None;
        }
        let _bm_guard = ObjGuard(hbm);

        let pixel_count = 32usize * 32usize;
        let byte_len = pixel_count * 4;
        unsafe {
            std::ptr::write_bytes(bits_ptr as *mut u8, 0, byte_len);
        }

        let old_obj = unsafe { SelectObject(hdc, hbm) };
        let ok_draw = unsafe { DrawIconEx(hdc, 0, 0, h_icon, 32, 32, 0, 0, DI_NORMAL) };
        unsafe {
            SelectObject(hdc, old_obj);
        }
        if ok_draw == 0 {
            return None;
        }

        let mut bgra = vec![0u8; byte_len];
        unsafe {
            std::ptr::copy_nonoverlapping(bits_ptr as *const u8, bgra.as_mut_ptr(), byte_len);
        }

        // Check if legacy icon has all-zero alpha channel
        let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
        if !has_alpha {
            let has_color = bgra.chunks_exact(4).any(|px| px[0] != 0 || px[1] != 0 || px[2] != 0);
            if !has_color {
                return None;
            }
            // Try reading hbmMask from GetIconInfo for exact transparency
            let mut ii: ICONINFO = unsafe { std::mem::zeroed() };
            let mut mask_applied = false;
            if unsafe { GetIconInfo(h_icon, &mut ii) } != 0 {
                let _m_guard = ObjGuard(ii.hbm_mask);
                let _c_guard = ObjGuard(ii.hbm_color);
                if ii.hbm_mask != 0 {
                    let mut mask_bmi = bmi;
                    let mut mask_bgra = vec![0u8; byte_len];
                    let got = unsafe {
                        GetDIBits(
                            hdc,
                            ii.hbm_mask,
                            0,
                            32,
                            mask_bgra.as_mut_ptr() as *mut c_void,
                            &mut mask_bmi,
                            DIB_RGB_COLORS,
                        )
                    };
                    if got > 0 {
                        mask_applied = true;
                        for (px, mpx) in bgra.chunks_exact_mut(4).zip(mask_bgra.chunks_exact(4)) {
                            // Mask bit 0 = opaque pixel, 255 = transparent
                            px[3] = if mpx[0] == 0 { 255 } else { 0 };
                        }
                    }
                }
            }
            if !mask_applied {
                for px in bgra.chunks_exact_mut(4) {
                    if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                        px[3] = 255;
                    }
                }
            }
        }

        // Convert BGRA -> RGBA
        let mut rgba = Vec::with_capacity(byte_len);
        for px in bgra.chunks_exact(4) {
            rgba.push(px[2]);
            rgba.push(px[1]);
            rgba.push(px[0]);
            rgba.push(px[3]);
        }
        Some(rgba)
    }
}

fn crc32(data: &[u8]) -> u32 {
    let mut c: u32 = 0xffff_ffff;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if (c & 1) != 0 {
                (c >> 1) ^ 0xedb8_8320
            } else {
                c >> 1
            };
        }
    }
    !c
}

fn adler32(data: &[u8]) -> u32 {
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for &b in data {
        s1 = (s1 + b as u32) % 65521;
        s2 = (s2 + s1) % 65521;
    }
    (s2 << 16) | s1
}

fn push_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let c = crc32(&out[crc_start..]);
    out.extend_from_slice(&c.to_be_bytes());
}

fn encode_rgba_32x32_png(rgba: &[u8]) -> Vec<u8> {
    let mut png = Vec::with_capacity(4300);
    png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    // IHDR: 32x32, 8-bit RGBA
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&32u32.to_be_bytes());
    ihdr.extend_from_slice(&32u32.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // RGBA
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    push_png_chunk(&mut png, b"IHDR", &ihdr);

    // Raw filtered scanlines (32 rows * (1 + 32*4) = 4128 bytes)
    let row_bytes = 32 * 4;
    let mut raw = Vec::with_capacity(32 * (1 + row_bytes));
    for y in 0..32 {
        raw.push(0); // filter None
        let start = y * row_bytes;
        raw.extend_from_slice(&rgba[start..start + row_bytes]);
    }

    // Valid zlib stored block stream (4128 <= 65535)
    let len = raw.len() as u16;
    let nlen = !len;
    let mut zlib = Vec::with_capacity(2 + 5 + raw.len() + 4);
    zlib.push(0x78);
    zlib.push(0x01);
    zlib.push(0x01); // BFINAL=1, BTYPE=00 (stored)
    zlib.extend_from_slice(&len.to_le_bytes());
    zlib.extend_from_slice(&nlen.to_le_bytes());
    zlib.extend_from_slice(&raw);
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    push_png_chunk(&mut png, b"IDAT", &zlib);
    push_png_chunk(&mut png, b"IEND", &[]);
    png
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn extract_exe_icon_data_url(exe_path: &str) -> Option<String> {
    let key = exe_path.trim().to_ascii_lowercase();
    {
        let guard = cache().read().unwrap();
        if let Some(hit) = guard.get(&key) {
            return hit.clone();
        }
    }

    let computed = {
        #[cfg(windows)]
        {
            win_icon::extract_32x32_rgba(exe_path).map(|rgba| {
                let png = encode_rgba_32x32_png(&rgba);
                format!("data:image/png;base64,{}", base64_encode(&png))
            })
        }
        #[cfg(not(windows))]
        {
            None
        }
    };

    let mut guard = cache().write().unwrap();
    guard.insert(key, computed.clone());
    computed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_notepad_icon_data_url() {
        let notepad = "C:\\Windows\\System32\\notepad.exe";
        if std::path::Path::new(notepad).is_file() {
            let url = extract_exe_icon_data_url(notepad)
                .expect("Expected valid icon data URL for notepad.exe");
            assert!(url.starts_with("data:image/png;base64,"));
            assert!(url.len() > 200);
        }
    }
}
