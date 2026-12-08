use std::fs;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

/// Write a file's bytes (a PDF made in the app) where the user chose, through a native dialog.
#[tauri::command]
fn write_bytes(path: String, contents: Vec<u8>) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("could not write {path}: {e}"))
}

/// Read a note file chosen by the user through a native dialog.
#[tauri::command]
fn read_note(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("could not read {path}: {e}"))
}

/// Write a note atomically: write a sibling temp file, then rename over the target,
/// so a crash mid-write never leaves a truncated note behind.
#[tauri::command]
fn write_note(path: String, contents: String) -> Result<(), String> {
    let tmp = format!("{path}.tmp");
    fs::write(&tmp, contents).map_err(|e| format!("could not write {path}: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("could not save {path}: {e}"))
}

// ── the notes folder: the folder picked for the notes, with a folder of its own for each of theirs ──

/// What's in the notes folder: each note file (its path from the folder, with / between,
/// and when it last changed, in ms) and each folder, however deep. Hidden folders (.git,
/// .obsidian) are left out.
#[derive(serde::Serialize)]
struct VaultList {
    files: Vec<(String, u64)>,
    dirs: Vec<String>,
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn walk(dir: &std::path::Path, rel: &str, out: &mut VaultList) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| format!("could not read {}: {e}", dir.display()))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        if meta.is_dir() {
            out.dirs.push(path.clone());
            walk(&entry.path(), &path, out)?;
        } else if name.to_lowercase().ends_with(".ntx") {
            out.files.push((path, modified_ms(&meta)));
        }
    }
    Ok(())
}

#[tauri::command]
fn vault_list(root: String) -> Result<VaultList, String> {
    let mut out = VaultList { files: vec![], dirs: vec![] };
    walk(std::path::Path::new(&root), "", &mut out)?;
    Ok(out)
}

/// A note written into the notes folder (its folders made first, as write_note writes it);
/// when it changed then, in ms.
#[tauri::command]
fn vault_write(path: String, contents: String) -> Result<u64, String> {
    if let Some(dir) = std::path::Path::new(&path).parent() {
        fs::create_dir_all(dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
    }
    write_note(path.clone(), contents)?;
    fs::metadata(&path).map(|m| modified_ms(&m)).map_err(|e| e.to_string())
}

/// When a note's file last changed, in ms (none there: None), to tell whether another program
/// (a sync tool) wrote it since notex last did.
#[tauri::command]
fn vault_time(path: String) -> Option<u64> {
    fs::metadata(&path).ok().map(|m| modified_ms(&m))
}

/// A note's file taken away (none there: nothing to do).
#[tauri::command]
fn vault_remove(path: String) -> Result<(), String> {
    match fs::remove_file(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("could not delete {path}: {e}")),
        _ => Ok(()),
    }
}

#[tauri::command]
fn vault_make_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| format!("could not make {path}: {e}"))
}

/// A folder taken away if nothing's left in it (what else is in it is never deleted).
#[tauri::command]
fn vault_remove_dir(path: String) -> Result<bool, String> {
    Ok(fs::remove_dir(&path).is_ok())
}

/// A folder renamed or moved, all it holds with it.
#[tauri::command]
fn vault_rename(from: String, to: String) -> Result<(), String> {
    if let Some(dir) = std::path::Path::new(&to).parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::rename(&from, &to).map_err(|e| format!("could not move {from}: {e}"))
}

// ── importing: a folder of someone's notes from another app (an Obsidian vault), read in ──

fn walk_all(dir: &std::path::Path, rel: &str, out: &mut Vec<(String, u64)>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| format!("could not read {}: {e}", dir.display()))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        if meta.is_dir() {
            walk_all(&entry.path(), &path, out)?;
        } else {
            out.push((path, modified_ms(&meta)));
        }
    }
    Ok(())
}

/// Every file in a folder, however deep (its path from the folder, with / between, and when it
/// last changed, in ms). Hidden files and folders (.obsidian, .trash) are left out.
#[tauri::command]
fn list_tree(root: String) -> Result<Vec<(String, u64)>, String> {
    let mut out = vec![];
    walk_all(std::path::Path::new(&root), "", &mut out)?;
    Ok(out)
}

/// A file's bytes (an image a note shows), sent as they are rather than as a list of numbers.
#[tauri::command]
fn read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("could not read {path}: {e}"))
}

fn config_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("config.json"))
}

/// The user's config file contents, or None on first run.
#[tauri::command]
fn load_config(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = config_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_config(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    write_note(config_file(&app)?.to_string_lossy().into_owned(), contents)
}

/// The config file taken away (resetting notex): the next start makes it afresh, with the defaults.
#[tauri::command]
fn reset_config(app: tauri::AppHandle) -> Result<(), String> {
    let path = config_file(&app)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Open the config file in the user's default editor.
#[tauri::command]
fn open_config(app: tauri::AppHandle) -> Result<String, String> {
    let path = config_file(&app)?;
    let shown = path.to_string_lossy().into_owned();
    app.opener()
        .open_path(shown.clone(), None::<&str>)
        .map_err(|e| e.to_string())?;
    Ok(shown)
}

/// Write the page, as it prints, to a PDF file (sizes in inches). Windows only: elsewhere
/// the page is printed through the system's dialog, which can save a PDF too.
#[cfg(windows)]
#[tauri::command]
async fn save_pdf(window: tauri::WebviewWindow, path: String, width: f64, height: f64, margin: f64, side: f64, scale: f64) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let failed = tx.clone();
    window
        .with_webview(move |wv| {
            let start = || -> windows::core::Result<()> {
                unsafe {
                    let view: ICoreWebView2_7 = wv.controller().CoreWebView2()?.cast()?;
                    let env: ICoreWebView2Environment6 = wv.environment().cast()?;
                    let s = env.CreatePrintSettings()?;
                    s.SetPageWidth(width)?;
                    s.SetPageHeight(height)?;
                    s.SetMarginTop(margin)?;
                    s.SetMarginBottom(margin)?;
                    s.SetMarginLeft(side)?;
                    s.SetMarginRight(side)?;
                    // (the page laid out as wide as the screen shows it, shrunk to fit: see Paper.scale)
                    s.SetScaleFactor(scale.clamp(0.1, 2.0))?;
                    s.SetShouldPrintBackgrounds(true)?;
                    s.SetShouldPrintHeaderAndFooter(false)?;
                    let done = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                        let ok = hr.is_ok() && bool::from(ok);
                        let _ = tx.send(if ok { Ok(()) } else { Err("the PDF could not be written".into()) });
                        Ok(())
                    }));
                    view.PrintToPdf(&HSTRING::from(path.as_str()), &s, &done)
                }
            };
            if let Err(e) = start() {
                let _ = failed.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| e.to_string())?)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(not(windows))]
#[tauri::command]
async fn save_pdf() -> Result<(), String> {
    Err("saving a PDF directly works on Windows only; print and choose PDF instead".into())
}

/// A bare Alt press and release (often the tail of another app's Alt+… shortcut) puts a
/// Windows window into keyboard menu mode, even with no menu bar: keys then go to the
/// invisible menu until Esc. The window turns that request down. (Alt+Space still opens
/// the window menu, and Alt+key shortcuts reach the page as before.)
#[cfg(windows)]
mod alt_menu {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{SC_KEYMENU, WM_SYSCOMMAND};

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        // menu mode from the keyboard with no key named (lparam 0): bare Alt
        if msg == WM_SYSCOMMAND && (wparam as u32 & 0xFFF0) == SC_KEYMENU && lparam == 0 {
            return 0;
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    pub fn install(hwnd: HWND) {
        unsafe {
            SetWindowSubclass(hwnd, Some(proc), 1, 0);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_app| {
            #[cfg(windows)]
            if let Some(w) = _app.get_webview_window("main") {
                if let Ok(hwnd) = w.hwnd() {
                    alt_menu::install(hwnd.0 as _);
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // (updates: checked against the channel's release, see src/lib/updates.ts; restarted into)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            reset_config,
            vault_list,
            vault_write,
            vault_time,
            vault_remove,
            vault_make_dir,
            vault_remove_dir,
            vault_rename,
            list_tree,
            read_bytes,
            read_note,
            write_note,
            load_config,
            save_config,
            open_config,
            save_pdf,
            write_bytes
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
