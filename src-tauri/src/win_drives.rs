use crate::models::{DriveInfo, QuickFolder};
use std::path::PathBuf;

#[cfg(windows)]
mod win_ffi {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetLogicalDrives() -> u32;
        pub fn GetDriveTypeW(lpRootPathName: *const u16) -> u32;
        pub fn GetDiskFreeSpaceExW(
            lpDirectoryName: *const u16,
            lpFreeBytesAvailableToCaller: *mut u64,
            lpTotalNumberOfBytes: *mut u64,
            lpTotalNumberOfFreeBytes: *mut u64,
        ) -> i32;
        pub fn GetVolumeInformationW(
            lpRootPathName: *const u16,
            lpVolumeNameBuffer: *mut u16,
            nVolumeNameSize: u32,
            lpVolumeSerialNumber: *mut u32,
            lpMaximumComponentLength: *mut u32,
            lpFileSystemFlags: *mut u32,
            lpFileSystemNameBuffer: *mut u16,
            nFileSystemNameSize: u32,
        ) -> i32;
    }

    pub fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn from_wide_buf(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len])
    }
}

pub fn list_drives() -> Vec<DriveInfo> {
    #[cfg(windows)]
    {
        let mut drives = Vec::new();
        let mask = unsafe { win_ffi::GetLogicalDrives() };
        for i in 0..26u32 {
            if (mask & (1 << i)) == 0 {
                continue;
            }
            let ch = (b'A' + i as u8) as char;
            let letter = format!("{ch}:");
            let root = format!("{ch}:\\");
            let wide_root = win_ffi::to_wide(&root);

            let dtype_code = unsafe { win_ffi::GetDriveTypeW(wide_root.as_ptr()) };
            if dtype_code <= 1 {
                continue;
            }
            let drive_type = match dtype_code {
                2 => "可移动磁盘",
                3 => "本地磁盘",
                4 => "网络驱动器",
                5 => "光驱",
                6 => "RAM 磁盘",
                _ => "磁盘驱动器",
            }
            .to_string();

            let mut avail: u64 = 0;
            let mut total: u64 = 0;
            let mut free: u64 = 0;
            let ok_space = unsafe {
                win_ffi::GetDiskFreeSpaceExW(
                    wide_root.as_ptr(),
                    &mut avail,
                    &mut total,
                    &mut free,
                )
            };
            if ok_space == 0 && dtype_code == 5 {
                // Skip empty optical drives
                continue;
            }

            let mut vol_buf = [0u16; 260];
            let mut fs_buf = [0u16; 64];
            let ok_vol = unsafe {
                win_ffi::GetVolumeInformationW(
                    wide_root.as_ptr(),
                    vol_buf.as_mut_ptr(),
                    vol_buf.len() as u32,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    fs_buf.as_mut_ptr(),
                    fs_buf.len() as u32,
                )
            };

            let volume_name = if ok_vol != 0 {
                win_ffi::from_wide_buf(&vol_buf)
            } else {
                String::new()
            };
            let fs_type = if ok_vol != 0 {
                let s = win_ffi::from_wide_buf(&fs_buf);
                if s.is_empty() { "NTFS".to_string() } else { s }
            } else {
                "未知".to_string()
            };

            let display_label = if volume_name.trim().is_empty() {
                format!("{} ({})", drive_type, letter)
            } else {
                format!("{} ({})", volume_name.trim(), letter)
            };

            let used_bytes = total.saturating_sub(free);

            drives.push(DriveInfo {
                path: root,
                letter,
                name: display_label,
                volume_name,
                drive_type,
                fs_type,
                total_bytes: total,
                free_bytes: free,
                used_bytes,
            });
        }
        drives
    }

    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

pub fn list_quick_folders() -> Vec<QuickFolder> {
    let mut folders = Vec::new();
    let home = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_default();

    if home.as_os_str().is_empty() {
        return folders;
    }

    let candidates = [
        ("桌面", "Desktop", "desktop"),
        ("下载", "Downloads", "download"),
        ("文档", "Documents", "doc"),
        ("图片", "Pictures", "image"),
        ("视频", "Videos", "video"),
        ("音乐", "Music", "music"),
    ];

    for (label, sub, icon) in candidates {
        let p = home.join(sub);
        if p.is_dir() {
            folders.push(QuickFolder {
                label: label.to_string(),
                path: p.to_string_lossy().to_string(),
                icon: icon.to_string(),
            });
        }
    }

    folders
}

pub fn dir_exists(path: &str) -> bool {
    let trimmed = path.trim();
    !trimmed.is_empty() && std::path::Path::new(trimmed).is_dir()
}

pub fn pick_folder(title: Option<String>) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        use std::ffi::c_void;
        use std::ptr::null_mut;

        #[repr(C)]
        struct Guid {
            data1: u32,
            data2: u16,
            data3: u16,
            data4: [u8; 8],
        }

        #[repr(C)]
        struct IFileDialogVtbl {
            query_interface: *const c_void,
            add_ref: *const c_void,
            release: unsafe extern "system" fn(this: *mut IFileDialog) -> u32,
            show: unsafe extern "system" fn(this: *mut IFileDialog, hwnd_owner: *mut c_void) -> i32,
            set_file_types: *const c_void,
            set_file_type_index: *const c_void,
            get_file_type_index: *const c_void,
            advise: *const c_void,
            unadvise: *const c_void,
            set_options: unsafe extern "system" fn(this: *mut IFileDialog, fos: u32) -> i32,
            get_options: unsafe extern "system" fn(this: *mut IFileDialog, pfos: *mut u32) -> i32,
            set_default_folder: *const c_void,
            set_folder: *const c_void,
            get_folder: *const c_void,
            get_current_selection: *const c_void,
            set_file_name: *const c_void,
            get_file_name: *const c_void,
            set_title: unsafe extern "system" fn(this: *mut IFileDialog, psz_title: *const u16) -> i32,
            set_ok_button_label: *const c_void,
            set_file_name_label: *const c_void,
            get_result: unsafe extern "system" fn(this: *mut IFileDialog, ppsi: *mut *mut IShellItem) -> i32,
        }

        #[repr(C)]
        struct IFileDialog {
            lp_vtbl: *const IFileDialogVtbl,
        }

        #[repr(C)]
        struct IShellItemVtbl {
            query_interface: *const c_void,
            add_ref: *const c_void,
            release: unsafe extern "system" fn(this: *mut IShellItem) -> u32,
            bind_to_handler: *const c_void,
            get_parent: *const c_void,
            get_display_name: unsafe extern "system" fn(
                this: *mut IShellItem,
                sigdn_name: u32,
                ppsz_name: *mut *mut u16,
            ) -> i32,
        }

        #[repr(C)]
        struct IShellItem {
            lp_vtbl: *const IShellItemVtbl,
        }

        #[link(name = "ole32")]
        extern "system" {
            fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
            fn CoUninitialize();
            fn CoCreateInstance(
                rclsid: *const Guid,
                p_unk_outer: *mut c_void,
                dw_cls_context: u32,
                riid: *const Guid,
                ppv: *mut *mut c_void,
            ) -> i32;
            fn CoTaskMemFree(pv: *mut c_void);
        }

        #[link(name = "user32")]
        extern "system" {
            fn GetForegroundWindow() -> *mut c_void;
        }

        struct ComGuard(bool);
        impl Drop for ComGuard {
            fn drop(&mut self) {
                if self.0 {
                    unsafe { CoUninitialize() };
                }
            }
        }

        struct DialogGuard(*mut IFileDialog);
        impl Drop for DialogGuard {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe { ((*(*self.0).lp_vtbl).release)(self.0) };
                }
            }
        }

        struct ShellItemGuard(*mut IShellItem);
        impl Drop for ShellItemGuard {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe { ((*(*self.0).lp_vtbl).release)(self.0) };
                }
            }
        }

        const CLSID_FILE_OPEN_DIALOG: Guid = Guid {
            data1: 0xDC1C5A9C,
            data2: 0xE88A,
            data3: 0x4DDE,
            data4: [0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7],
        };
        const IID_IFILE_DIALOG: Guid = Guid {
            data1: 0x42F85136,
            data2: 0xDB7E,
            data3: 0x439C,
            data4: [0x85, 0xF1, 0xE4, 0x07, 0x5D, 0x13, 0x5F, 0xC8],
        };
        const COINIT_APARTMENTTHREADED: u32 = 0x2;
        const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
        const CLSCTX_INPROC_SERVER: u32 = 0x1;
        const FOS_PICKFOLDERS: u32 = 0x20;
        const FOS_FORCEFILESYSTEM: u32 = 0x40;
        const FOS_PATHMUSTEXIST: u32 = 0x800;
        const SIGDN_FILESYSPATH: u32 = 0x80058000;
        const HRESULT_ERROR_CANCELLED: i32 = 0x800704C7u32 as i32;

        unsafe {
            let hr_init = CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            let _com_guard = ComGuard(hr_init == 0 || hr_init == 1);
            if hr_init < 0 && hr_init != 0x80010106u32 as i32 {
                return Err(format!("初始化 COM 组件失败 (0x{:08X})", hr_init as u32));
            }

            let mut raw_dialog: *mut c_void = null_mut();
            let hr_create = CoCreateInstance(
                &CLSID_FILE_OPEN_DIALOG,
                null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_IFILE_DIALOG,
                &mut raw_dialog,
            );
            if hr_create < 0 || raw_dialog.is_null() {
                return Err(format!("创建文件夹选择对话框失败 (0x{:08X})", hr_create as u32));
            }
            let dialog = DialogGuard(raw_dialog as *mut IFileDialog);

            let mut opts: u32 = 0;
            let hr_get_opts = ((*(*dialog.0).lp_vtbl).get_options)(dialog.0, &mut opts);
            if hr_get_opts < 0 {
                return Err(format!("读取对话框选项失败 (0x{:08X})", hr_get_opts as u32));
            }

            let hr_set_opts = ((*(*dialog.0).lp_vtbl).set_options)(
                dialog.0,
                opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST,
            );
            if hr_set_opts < 0 {
                return Err(format!("设置对话框选项失败 (0x{:08X})", hr_set_opts as u32));
            }

            let wide_title = win_ffi::to_wide(title.as_deref().unwrap_or("选择常用文件夹"));
            let _ = ((*(*dialog.0).lp_vtbl).set_title)(dialog.0, wide_title.as_ptr());

            let owner = GetForegroundWindow();
            let hr_show = ((*(*dialog.0).lp_vtbl).show)(dialog.0, owner);
            if hr_show == HRESULT_ERROR_CANCELLED {
                return Ok(None);
            }
            if hr_show < 0 {
                return Err(format!("打开文件夹选择框失败 (0x{:08X})", hr_show as u32));
            }

            let mut raw_item: *mut IShellItem = null_mut();
            let hr_res = ((*(*dialog.0).lp_vtbl).get_result)(dialog.0, &mut raw_item);
            if hr_res < 0 || raw_item.is_null() {
                return Err(format!("获取所选文件夹失败 (0x{:08X})", hr_res as u32));
            }
            let item = ShellItemGuard(raw_item);

            let mut psz: *mut u16 = null_mut();
            let hr_name = ((*(*item.0).lp_vtbl).get_display_name)(item.0, SIGDN_FILESYSPATH, &mut psz);
            if hr_name < 0 || psz.is_null() {
                return Err(format!("读取文件夹路径失败 (0x{:08X})", hr_name as u32));
            }

            let mut len = 0usize;
            while *psz.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(psz, len);
            let mut path = String::from_utf16_lossy(slice);
            CoTaskMemFree(psz as *mut c_void);

            if let Some(stripped) = path.strip_prefix(r"\\?\") {
                path = stripped.to_string();
            }

            Ok(Some(path))
        }
    }

    #[cfg(not(windows))]
    {
        let _ = title;
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::dir_exists;

    #[test]
    fn test_dir_exists() {
        assert!(dir_exists("."));
        let temp = std::env::temp_dir();
        assert!(dir_exists(&temp.to_string_lossy()));
        assert!(!dir_exists(r"Z:\__novafiles_nonexistent_dir_123456__"));
        assert!(!dir_exists("   "));
    }
}
