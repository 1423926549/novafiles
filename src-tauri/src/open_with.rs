use crate::fs_ops::normalize_path;
use crate::models::OpenWithApp;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
mod win_reg {
    use std::ffi::{c_void, CStr};
    use std::os::windows::ffi::OsStrExt;

    pub type HKEY = isize;
    pub const HKEY_CLASSES_ROOT: HKEY = -2147483648isize; // 0x80000000
    pub const HKEY_CURRENT_USER: HKEY = -2147483647isize; // 0x80000001
    pub const HKEY_LOCAL_MACHINE: HKEY = -2147483646isize; // 0x80000002

    pub const KEY_READ: u32 = 0x20019;
    pub const REG_SZ: u32 = 1;
    pub const REG_EXPAND_SZ: u32 = 2;
    pub const ERROR_SUCCESS: i32 = 0;

    #[link(name = "advapi32")]
    extern "system" {
        pub fn RegOpenKeyExW(
            hKey: HKEY,
            lpSubKey: *const u16,
            ulOptions: u32,
            samDesired: u32,
            phkResult: *mut HKEY,
        ) -> i32;
        pub fn RegQueryValueExW(
            hKey: HKEY,
            lpValueName: *const u16,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        pub fn RegEnumValueW(
            hKey: HKEY,
            dwIndex: u32,
            lpValueName: *mut u16,
            lpcchValueName: *mut u32,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        pub fn RegEnumKeyExW(
            hKey: HKEY,
            dwIndex: u32,
            lpName: *mut u16,
            lpcchName: *mut u32,
            lpReserved: *mut u32,
            lpClass: *mut u16,
            lpcchClass: *mut u32,
            lpftLastWriteTime: *mut c_void,
        ) -> i32;
        pub fn RegCloseKey(hKey: HKEY) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn ExpandEnvironmentStringsW(
            lpSrc: *const u16,
            lpDst: *mut u16,
            nSize: u32,
        ) -> u32;
        pub fn LoadLibraryW(lpLibFileName: *const u16) -> isize;
        pub fn GetProcAddress(hModule: isize, lpProcName: *const i8) -> *const c_void;
        pub fn FreeLibrary(hLibModule: isize) -> i32;
    }

    pub struct RegKey(pub HKEY);
    impl Drop for RegKey {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe {
                    RegCloseKey(self.0);
                }
            }
        }
    }

    pub fn to_wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn open_key(root: HKEY, subkey: &str) -> Option<RegKey> {
        let w = to_wide(subkey);
        let mut handle: HKEY = 0;
        let rc = unsafe { RegOpenKeyExW(root, w.as_ptr(), 0, KEY_READ, &mut handle) };
        if rc == ERROR_SUCCESS && handle != 0 {
            Some(RegKey(handle))
        } else {
            None
        }
    }

    pub fn expand_env(input: &str) -> String {
        if !input.contains('%') {
            return input.to_string();
        }
        let src = to_wide(input);
        let needed = unsafe { ExpandEnvironmentStringsW(src.as_ptr(), std::ptr::null_mut(), 0) };
        if needed == 0 || needed > 4096 {
            return input.to_string();
        }
        let mut buf = vec![0u16; needed as usize];
        let written =
            unsafe { ExpandEnvironmentStringsW(src.as_ptr(), buf.as_mut_ptr(), needed) };
        if written == 0 {
            return input.to_string();
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len])
    }

    pub fn query_string(root: HKEY, subkey: &str, value_name: Option<&str>) -> Option<String> {
        let key = open_key(root, subkey)?;
        let val_w = value_name.map(to_wide);
        let val_ptr = val_w
            .as_ref()
            .map(|v| v.as_ptr())
            .unwrap_or(std::ptr::null());
        let mut reg_type: u32 = 0;
        let mut size: u32 = 0;
        let rc1 = unsafe {
            RegQueryValueExW(
                key.0,
                val_ptr,
                std::ptr::null_mut(),
                &mut reg_type,
                std::ptr::null_mut(),
                &mut size,
            )
        };
        if rc1 != ERROR_SUCCESS || size == 0 || (reg_type != REG_SZ && reg_type != REG_EXPAND_SZ) {
            return None;
        }
        let mut buf = vec![0u16; (size as usize + 1) / 2];
        let rc2 = unsafe {
            RegQueryValueExW(
                key.0,
                val_ptr,
                std::ptr::null_mut(),
                &mut reg_type,
                buf.as_mut_ptr() as *mut u8,
                &mut size,
            )
        };
        if rc2 != ERROR_SUCCESS {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let s = String::from_utf16_lossy(&buf[..len]);
        if reg_type == REG_EXPAND_SZ {
            Some(expand_env(&s))
        } else {
            Some(s)
        }
    }

    pub fn enum_value_names_and_strings(
        root: HKEY,
        subkey: &str,
    ) -> Vec<(String, Option<String>)> {
        let Some(key) = open_key(root, subkey) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let mut index = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            let mut reg_type: u32 = 0;
            let mut data_buf = [0u8; 1024];
            let mut data_len = data_buf.len() as u32;
            let rc = unsafe {
                RegEnumValueW(
                    key.0,
                    index,
                    name_buf.as_mut_ptr(),
                    &mut name_len,
                    std::ptr::null_mut(),
                    &mut reg_type,
                    data_buf.as_mut_ptr(),
                    &mut data_len,
                )
            };
            if rc != ERROR_SUCCESS {
                break;
            }
            let vname = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let str_val = if (reg_type == REG_SZ || reg_type == REG_EXPAND_SZ) && data_len >= 2 {
                let u16_slice = unsafe {
                    std::slice::from_raw_parts(
                        data_buf.as_ptr() as *const u16,
                        (data_len as usize) / 2,
                    )
                };
                let end = u16_slice
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(u16_slice.len());
                let s = String::from_utf16_lossy(&u16_slice[..end]);
                Some(if reg_type == REG_EXPAND_SZ {
                    expand_env(&s)
                } else {
                    s
                })
            } else {
                None
            };
            out.push((vname, str_val));
            index += 1;
        }
        out
    }

    pub fn enum_subkeys(root: HKEY, subkey: &str) -> Vec<String> {
        let Some(key) = open_key(root, subkey) else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let mut index = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            let rc = unsafe {
                RegEnumKeyExW(
                    key.0,
                    index,
                    name_buf.as_mut_ptr(),
                    &mut name_len,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if rc != ERROR_SUCCESS {
                break;
            }
            out.push(String::from_utf16_lossy(&name_buf[..name_len as usize]));
            index += 1;
        }
        out
    }

    #[repr(C)]
    pub struct OPENASINFO {
        pub pcsz_file: *const u16,
        pub pcsz_class: *const u16,
        pub oaif_in_flags: u32,
    }

    pub fn show_native_open_with_dialog(file_path: &str) -> Result<(), String> {
        let shell32 = unsafe { LoadLibraryW(to_wide("shell32.dll").as_ptr()) };
        if shell32 == 0 {
            return Err("无法加载 shell32.dll".to_string());
        }
        let proc_name = CStr::from_bytes_with_nul(b"SHOpenWithDialog\0").unwrap();
        let fn_ptr = unsafe { GetProcAddress(shell32, proc_name.as_ptr()) };
        if fn_ptr.is_null() {
            unsafe {
                FreeLibrary(shell32);
            }
            return Err("找不到 SHOpenWithDialog".to_string());
        }

        let ole32 = unsafe { LoadLibraryW(to_wide("ole32.dll").as_ptr()) };
        let mut co_uninit_fn: Option<extern "system" fn()> = None;
        if ole32 != 0 {
            let co_init_name = CStr::from_bytes_with_nul(b"CoInitializeEx\0").unwrap();
            let co_uninit_name = CStr::from_bytes_with_nul(b"CoUninitialize\0").unwrap();
            let co_init_ptr = unsafe { GetProcAddress(ole32, co_init_name.as_ptr()) };
            let co_uninit_ptr = unsafe { GetProcAddress(ole32, co_uninit_name.as_ptr()) };
            if !co_init_ptr.is_null() {
                let co_init: extern "system" fn(*const c_void, u32) -> i32 =
                    unsafe { std::mem::transmute(co_init_ptr) };
                // COINIT_APARTMENTTHREADED = 0x2
                let hr = co_init(std::ptr::null(), 0x2);
                if hr >= 0 && !co_uninit_ptr.is_null() {
                    co_uninit_fn = Some(unsafe { std::mem::transmute(co_uninit_ptr) });
                }
            }
        }

        let sh_open_with: extern "system" fn(isize, *const OPENASINFO) -> i32 =
            unsafe { std::mem::transmute(fn_ptr) };
        let file_w = to_wide(file_path);
        // OAIF_ALLOW_REGISTRATION (0x1) | OAIF_REGISTER_EXT (0x2) | OAIF_EXEC (0x4) = 0x7
        let info = OPENASINFO {
            pcsz_file: file_w.as_ptr(),
            pcsz_class: std::ptr::null(),
            oaif_in_flags: 0x7,
        };
        let hr = sh_open_with(0, &info);

        if let Some(uninit) = co_uninit_fn {
            uninit();
        }
        if ole32 != 0 {
            unsafe {
                FreeLibrary(ole32);
            }
        }
        unsafe {
            FreeLibrary(shell32);
        }

        // HRESULT_FROM_WIN32(ERROR_CANCELLED) == 0x800704C7 (-2147023673)
        if hr < 0 && hr != -2147023673i32 {
            return Err(format!("SHOpenWithDialog 返回错误: 0x{:08X}", hr as u32));
        }
        Ok(())
    }
}

fn tokenize_command(cmd: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = cmd.trim().chars().peekable();

    while let Some(c) = chars.next() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
            }
            ch if ch.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            _ => cur.push(c),
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

pub fn parse_command_template(command: &str, file_path: &str) -> Option<(String, Vec<String>)> {
    let expanded = {
        #[cfg(windows)]
        {
            win_reg::expand_env(command)
        }
        #[cfg(not(windows))]
        {
            command.to_string()
        }
    };
    let tokens = tokenize_command(&expanded);
    let exe = tokens.first()?.clone();
    let mut args = Vec::new();
    let mut replaced = false;

    for tok in tokens.into_iter().skip(1) {
        if tok == "%1" || tok == "%L" || tok == "%l" || tok == "%V" {
            args.push(file_path.to_string());
            replaced = true;
        } else if tok.contains("%1") {
            args.push(tok.replace("%1", file_path));
            replaced = true;
        } else if tok.contains("%L") {
            args.push(tok.replace("%L", file_path));
            replaced = true;
        } else if tok == "%*" {
            args.push(file_path.to_string());
            replaced = true;
        } else {
            args.push(tok);
        }
    }
    if !replaced {
        args.push(file_path.to_string());
    }
    Some((exe, args))
}

fn extract_exe_from_command(cmd: &str) -> Option<String> {
    let expanded = {
        #[cfg(windows)]
        {
            win_reg::expand_env(cmd)
        }
        #[cfg(not(windows))]
        {
            cmd.to_string()
        }
    };
    let tokens = tokenize_command(&expanded);
    let raw_exe = tokens.first()?.trim();
    if raw_exe.is_empty() {
        return None;
    }
    let lower = raw_exe.to_ascii_lowercase();
    if lower.ends_with("rundll32.exe")
        || lower.ends_with("dllhost.exe")
        || lower.ends_with("tailscale-ipn.exe")
        || lower.ends_with("iexplore.exe")
    {
        return None;
    }
    if Path::new(raw_exe).is_file() {
        Some(raw_exe.to_string())
    } else {
        None
    }
}

fn friendly_name_for_exe(exe_path: &str) -> String {
    let file_name = Path::new(exe_path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| exe_path.to_string());

    #[cfg(windows)]
    {
        if let Some(n) = win_reg::query_string(
            win_reg::HKEY_CLASSES_ROOT,
            &format!("Applications\\{file_name}"),
            Some("FriendlyAppName"),
        ) {
            if !n.trim().is_empty() && !n.trim().starts_with('@') {
                return n.trim().to_string();
            }
        }
        if let Some(n) = win_reg::query_string(
            win_reg::HKEY_CURRENT_USER,
            "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache",
            Some(&format!("{exe_path}.FriendlyAppName")),
        ) {
            if !n.trim().is_empty() {
                return n.trim().to_string();
            }
        }
    }

    match file_name.to_ascii_lowercase().as_str() {
        "notepad.exe" => "记事本".to_string(),
        "code.exe" => "Visual Studio Code".to_string(),
        "cursor.exe" => "Cursor".to_string(),
        "msedge.exe" => "Microsoft Edge".to_string(),
        "chrome.exe" => "Google Chrome".to_string(),
        "firefox.exe" => "Mozilla Firefox".to_string(),
        "notepad++.exe" => "Notepad++".to_string(),
        "mspaint.exe" => "画图".to_string(),
        "wordpad.exe" => "写字板".to_string(),
        "winword.exe" => "Microsoft Word".to_string(),
        "excel.exe" => "Microsoft Excel".to_string(),
        "powerpnt.exe" => "Microsoft PowerPoint".to_string(),
        "wps.exe" => "WPS Office".to_string(),
        "vlc.exe" => "VLC media player".to_string(),
        "potplayermini64.exe" | "potplayermini.exe" => "PotPlayer".to_string(),
        "photoshop.exe" => "Adobe Photoshop".to_string(),
        "7zfm.exe" => "7-Zip File Manager".to_string(),
        "winrar.exe" => "WinRAR".to_string(),
        "bandizip.exe" => "Bandizip".to_string(),
        "powershell.exe" => "Windows PowerShell".to_string(),
        "pwsh.exe" => "PowerShell 7".to_string(),
        "wt.exe" => "Windows Terminal".to_string(),
        _ => Path::new(&file_name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or(file_name),
    }
}

fn is_text_like_ext(ext: &str) -> bool {
    matches!(
        ext,
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "toml"
            | "yaml"
            | "yml"
            | "rs"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "py"
            | "go"
            | "html"
            | "css"
            | "scss"
            | "log"
            | "ini"
            | "cfg"
            | "conf"
            | "csv"
            | "xml"
            | "sql"
            | "ps1"
            | "bat"
            | "cmd"
            | "sh"
    )
}

fn try_push_command(
    cmd: String,
    apps: &mut Vec<OpenWithApp>,
    seen_exes: &mut HashSet<String>,
    seen_basenames: &mut HashSet<String>,
    seen_names: &mut HashSet<String>,
) {
    if apps.len() >= 12 {
        return;
    }
    let Some(exe) = extract_exe_from_command(&cmd) else {
        return;
    };
    let lower_exe = exe.to_ascii_lowercase();
    let basename = Path::new(&exe)
        .file_name()
        .map(|s| s.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| lower_exe.clone());

    if seen_exes.contains(&lower_exe) || seen_basenames.contains(&basename) {
        return;
    }

    let name = friendly_name_for_exe(&exe);
    let lower_name = name.trim().to_ascii_lowercase();
    if seen_names.contains(&lower_name) {
        return;
    }

    seen_exes.insert(lower_exe);
    seen_basenames.insert(basename);
    seen_names.insert(lower_name);
    let icon_data_url = crate::icon_extract::extract_exe_icon_data_url(&exe);
    apps.push(OpenWithApp {
        name,
        exe_path: exe,
        command: cmd,
        icon_data_url,
    });
}

fn is_image_ext(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "psd" | "tif" | "tiff"
    )
}

fn is_archive_ext(ext: &str) -> bool {
    matches!(ext, "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso")
}

pub fn list_open_with_apps(file_path: String) -> Vec<OpenWithApp> {
    let mut apps = Vec::new();
    let mut seen_exes: HashSet<String> = HashSet::new();
    let mut seen_basenames: HashSet<String> = HashSet::new();
    let mut seen_names: HashSet<String> = HashSet::new();

    let ext = Path::new(&file_path)
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    #[cfg(windows)]
    {
        let mut progids: Vec<String> = Vec::new();
        let mut exe_names: Vec<String> = Vec::new();
        let mut perceived = String::new();

        if !ext.is_empty() {
            let dot_ext = format!(".{ext}");

            // 1. UserChoice
            if let Some(pid) = win_reg::query_string(
                win_reg::HKEY_CURRENT_USER,
                &format!(
                    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\UserChoice"
                ),
                Some("ProgId"),
            ) {
                progids.push(pid);
            }

            // 2. HKCU OpenWithProgids
            for (vname, _) in win_reg::enum_value_names_and_strings(
                win_reg::HKEY_CURRENT_USER,
                &format!(
                    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\OpenWithProgids"
                ),
            ) {
                if !vname.is_empty() {
                    progids.push(vname);
                }
            }

            // 3. HKCU OpenWithList
            for (vname, val) in win_reg::enum_value_names_and_strings(
                win_reg::HKEY_CURRENT_USER,
                &format!(
                    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\OpenWithList"
                ),
            ) {
                if vname.eq_ignore_ascii_case("MRUList") {
                    continue;
                }
                if let Some(exe) = val {
                    if exe.to_ascii_lowercase().ends_with(".exe") {
                        exe_names.push(exe);
                    }
                }
            }

            // 4. HKCR\.ext default ProgID & PerceivedType
            if let Some(pid) = win_reg::query_string(win_reg::HKEY_CLASSES_ROOT, &dot_ext, None) {
                if !pid.trim().is_empty() {
                    progids.push(pid.trim().to_string());
                }
            }
            if let Some(pt) =
                win_reg::query_string(win_reg::HKEY_CLASSES_ROOT, &dot_ext, Some("PerceivedType"))
            {
                perceived = pt.trim().to_ascii_lowercase();
            }

            // 5. HKCR\.ext\OpenWithProgids & OpenWithList
            for (vname, _) in win_reg::enum_value_names_and_strings(
                win_reg::HKEY_CLASSES_ROOT,
                &format!("{dot_ext}\\OpenWithProgids"),
            ) {
                if !vname.is_empty() {
                    progids.push(vname);
                }
            }
            for sub in win_reg::enum_subkeys(
                win_reg::HKEY_CLASSES_ROOT,
                &format!("{dot_ext}\\OpenWithList"),
            ) {
                if sub.to_ascii_lowercase().ends_with(".exe") {
                    exe_names.push(sub);
                }
            }

            // 6. SystemFileAssociations\<PerceivedType>
            if !perceived.is_empty() {
                if let Some(cmd) = win_reg::query_string(
                    win_reg::HKEY_CLASSES_ROOT,
                    &format!("SystemFileAssociations\\{perceived}\\shell\\open\\command"),
                    None,
                ) {
                    try_push_command(
                        cmd,
                        &mut apps,
                        &mut seen_exes,
                        &mut seen_basenames,
                        &mut seen_names,
                    );
                }
                for (vname, _) in win_reg::enum_value_names_and_strings(
                    win_reg::HKEY_CLASSES_ROOT,
                    &format!("SystemFileAssociations\\{perceived}\\OpenWithProgids"),
                ) {
                    if !vname.is_empty() {
                        progids.push(vname);
                    }
                }
                for sub in win_reg::enum_subkeys(
                    win_reg::HKEY_CLASSES_ROOT,
                    &format!("SystemFileAssociations\\{perceived}\\OpenWithList"),
                ) {
                    if sub.to_ascii_lowercase().ends_with(".exe") {
                        exe_names.push(sub);
                    }
                }
            }
        }

        // 7. Wildcard HKCR\*\OpenWithList & OpenWithProgids
        for (vname, _) in
            win_reg::enum_value_names_and_strings(win_reg::HKEY_CLASSES_ROOT, "*\\OpenWithProgids")
        {
            if !vname.is_empty() {
                progids.push(vname);
            }
        }
        for sub in win_reg::enum_subkeys(win_reg::HKEY_CLASSES_ROOT, "*\\OpenWithList") {
            if sub.to_ascii_lowercase().ends_with(".exe") {
                exe_names.push(sub);
            }
        }

        // Resolve ProgIDs
        for pid in progids {
            if apps.len() >= 12 {
                break;
            }
            if let Some(cmd) = win_reg::query_string(
                win_reg::HKEY_CLASSES_ROOT,
                &format!("{pid}\\shell\\open\\command"),
                None,
            ) {
                try_push_command(
                    cmd,
                    &mut apps,
                    &mut seen_exes,
                    &mut seen_basenames,
                    &mut seen_names,
                );
            }
        }

        // Wildcard HKCR\*\shell\<verb>\command (e.g. Notepad++ / VS Code)
        for verb in win_reg::enum_subkeys(win_reg::HKEY_CLASSES_ROOT, "*\\shell") {
            if apps.len() >= 12 {
                break;
            }
            if let Some(cmd) = win_reg::query_string(
                win_reg::HKEY_CLASSES_ROOT,
                &format!("*\\shell\\{verb}\\command"),
                None,
            ) {
                let lower = cmd.to_ascii_lowercase();
                if lower.contains("explorer.exe")
                    || lower.contains("cmd.exe")
                    || lower.contains("powershell.exe")
                {
                    continue;
                }
                try_push_command(
                    cmd,
                    &mut apps,
                    &mut seen_exes,
                    &mut seen_basenames,
                    &mut seen_names,
                );
            }
        }

        // Category-appropriate installed editors/tools via App Paths
        if is_text_like_ext(&ext) || perceived == "text" {
            for candidate in [
                "notepad++.exe",
                "Code.exe",
                "cursor.exe",
                "sublime_text.exe",
                "notepad.exe",
            ] {
                exe_names.push(candidate.to_string());
            }
        } else if is_image_ext(&ext) || perceived == "image" {
            for candidate in ["Photoshop.exe", "mspaint.exe"] {
                exe_names.push(candidate.to_string());
            }
        } else if is_archive_ext(&ext) {
            for candidate in ["WinRAR.exe", "7zFM.exe", "Bandizip.exe"] {
                exe_names.push(candidate.to_string());
            }
        }

        // Resolve exe names via Applications\ and App Paths\
        for exe_name in exe_names {
            if apps.len() >= 12 {
                break;
            }
            if let Some(cmd) = win_reg::query_string(
                win_reg::HKEY_CLASSES_ROOT,
                &format!("Applications\\{exe_name}\\shell\\open\\command"),
                None,
            ) {
                try_push_command(
                    cmd,
                    &mut apps,
                    &mut seen_exes,
                    &mut seen_basenames,
                    &mut seen_names,
                );
                continue;
            }
            if let Some(app_path) = win_reg::query_string(
                win_reg::HKEY_LOCAL_MACHINE,
                &format!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{exe_name}"),
                None,
            )
            .or_else(|| {
                win_reg::query_string(
                    win_reg::HKEY_CURRENT_USER,
                    &format!(
                        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{exe_name}"
                    ),
                    None,
                )
            }) {
                let clean = app_path.trim_matches('"').to_string();
                if Path::new(&clean).is_file() {
                    try_push_command(
                        format!("\"{clean}\" \"%1\""),
                        &mut apps,
                        &mut seen_exes,
                        &mut seen_basenames,
                        &mut seen_names,
                    );
                }
            }
        }

        // Common user-local VS Code path if not registered globally
        if (is_text_like_ext(&ext) || perceived == "text") && apps.len() < 12 {
            if let Some(local) = std::env::var_os("LOCALAPPDATA") {
                let vscode = Path::new(&local)
                    .join("Programs")
                    .join("Microsoft VS Code")
                    .join("Code.exe");
                if vscode.is_file() {
                    try_push_command(
                        format!("\"{}\" \"%1\"", vscode.to_string_lossy()),
                        &mut apps,
                        &mut seen_exes,
                        &mut seen_basenames,
                        &mut seen_names,
                    );
                }
            }
        }
    }

    if (is_text_like_ext(&ext) || ext.is_empty()) && apps.len() < 12 {
        let notepad = "C:\\Windows\\System32\\notepad.exe";
        if Path::new(notepad).is_file() {
            try_push_command(
                format!("\"{notepad}\" \"%1\""),
                &mut apps,
                &mut seen_exes,
                &mut seen_basenames,
                &mut seen_names,
            );
        }
    }

    apps
}

pub fn open_with_app(file_path: String, exe_path: String, command: String) -> Result<(), String> {
    let norm = normalize_path(&file_path);
    let (parsed_exe, args) = parse_command_template(&command, &norm)
        .unwrap_or_else(|| (exe_path.clone(), vec![norm.clone()]));
    let target_exe = if Path::new(&parsed_exe).is_file() {
        parsed_exe
    } else {
        exe_path
    };

    Command::new(&target_exe)
        .args(&args)
        .spawn()
        .map_err(|e| format!("无法启动程序 ({target_exe}): {e}"))?;
    Ok(())
}

pub fn open_with_dialog(file_path: String) -> Result<(), String> {
    let norm = normalize_path(&file_path);
    #[cfg(windows)]
    {
        std::thread::spawn(move || {
            if win_reg::show_native_open_with_dialog(&norm).is_err() {
                let _ = Command::new("rundll32.exe")
                    .args([
                        OsStr::new("shell32.dll,OpenAs_RunDLL"),
                        OsStr::new(&norm),
                    ])
                    .spawn();
            }
        });
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        let _ = OsStrExt::encode_wide;
        let _ = norm;
        Err("仅支持 Windows".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_command_template() {
        let (exe, args) = parse_command_template(
            "\"C:\\Program Files\\Microsoft VS Code\\Code.exe\" --wait \"%1\"",
            "D:\\AgyProjects\\test file.txt",
        )
        .unwrap();
        assert_eq!(exe, "C:\\Program Files\\Microsoft VS Code\\Code.exe");
        assert_eq!(args, vec!["--wait", "D:\\AgyProjects\\test file.txt"]);

        let (exe2, args2) =
            parse_command_template("C:\\Windows\\notepad.exe", "D:\\a.txt").unwrap();
        assert_eq!(exe2, "C:\\Windows\\notepad.exe");
        assert_eq!(args2, vec!["D:\\a.txt"]);
    }

    #[test]
    fn test_list_open_with_apps_for_txt() {
        let apps = list_open_with_apps("D:\\sample.txt".to_string());
        assert!(!apps.is_empty(), "Expected at least one app (e.g., Notepad) for .txt");
        assert!(apps.iter().all(|a| Path::new(&a.exe_path).is_file()));

        let mut names = HashSet::new();
        for app in &apps {
            assert!(
                names.insert(app.name.to_ascii_lowercase()),
                "Duplicate app name returned: {}",
                app.name
            );
        }
    }
}
