use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

/// Write a file's bytes (a PDF made in the app) where the user chose, through a native dialog.
#[tauri::command]
fn write_bytes(path: String, contents: Vec<u8>) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("could not write {path}: {e}"))
}

/// Read a note file chosen by the user through a native dialog. (A LaTeX or markdown file that
/// isn't UTF-8 is an old one: each of its bytes a letter, as Latin-1 has them.)
#[tauri::command]
fn read_note(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("could not read {path}: {e}"))?;
    match String::from_utf8(bytes) {
        Ok(s) => Ok(s),
        Err(e) if !path.to_lowercase().ends_with(".ntx") => Ok(e.into_bytes().iter().map(|&b| b as char).collect()),
        Err(e) => Err(format!("could not read {path}: {e}")),
    }
}

/// Write a note atomically: write a sibling temp file, then rename over the target,
/// so a crash mid-write never leaves a truncated note behind (on the disk before it's renamed:
/// after a power cut, the name could otherwise be there and the text not).
#[tauri::command(async)]
fn write_note(path: String, contents: String) -> Result<(), String> {
    let tmp = format!("{path}.tmp");
    let write = || {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(contents.as_bytes())?;
        f.sync_all()
    };
    write().and_then(|_| fs::rename(&tmp, &path)).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("could not save {path}: {e}")
    })
}

/// When a file last changed, in ms (none there: None), to tell whether another program (a sync
/// tool) wrote it since notex last did.
#[tauri::command]
fn note_time(path: String) -> Option<u64> {
    fs::metadata(&path).ok().map(|m| modified_ms(&m))
}

// ── the notes folder: the folder picked for the notes, with a folder of its own for each of theirs ──

/// A path in the notes folder. The folder itself has to be there, and is never made: if it's gone
/// it was moved, or its drive isn't here, and an empty one in its place would look as if every
/// note had been deleted. And the path stays in it, whatever a note or a folder is called.
fn inside(root: &str, path: &str) -> Result<PathBuf, String> {
    let dir = Path::new(root);
    if !dir.is_dir() {
        return Err(format!("the folder {root} isn't there"));
    }
    let rel = Path::new(path);
    if path.is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!("{path} isn't a place in the notes folder"));
    }
    Ok(dir.join(rel))
}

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

#[tauri::command(async)]
fn vault_list(root: String) -> Result<VaultList, String> {
    let mut out = VaultList { files: vec![], dirs: vec![] };
    walk(std::path::Path::new(&root), "", &mut out)?;
    Ok(out)
}

/// A note written into the notes folder (its folders made first, as write_note writes it);
/// when it changed then, in ms.
#[tauri::command(async)]
fn vault_write(root: String, path: String, contents: String) -> Result<u64, String> {
    let file = inside(&root, &path)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
    }
    write_note(file.to_string_lossy().into_owned(), contents)?;
    fs::metadata(&file).map(|m| modified_ms(&m)).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn vault_read(root: String, path: String) -> Result<String, String> {
    fs::read_to_string(inside(&root, &path)?).map_err(|e| format!("could not read {path}: {e}"))
}

/// When a note's file last changed (see note_time). The folder not there: an error, not None.
#[tauri::command]
fn vault_time(root: String, path: String) -> Result<Option<u64>, String> {
    Ok(fs::metadata(inside(&root, &path)?).ok().map(|m| modified_ms(&m)))
}

/// A note's file taken away (none there: nothing to do).
#[tauri::command]
fn vault_remove(root: String, path: String) -> Result<(), String> {
    match fs::remove_file(inside(&root, &path)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("could not delete {path}: {e}")),
        _ => Ok(()),
    }
}

#[tauri::command]
fn vault_make_dir(root: String, path: String) -> Result<(), String> {
    fs::create_dir_all(inside(&root, &path)?).map_err(|e| format!("could not make {path}: {e}"))
}

/// A folder taken away if nothing's left in it (what else is in it is never deleted).
#[tauri::command]
fn vault_remove_dir(root: String, path: String) -> Result<bool, String> {
    Ok(fs::remove_dir(inside(&root, &path)?).is_ok())
}

/// A file or a folder renamed where it is (a folder, with all it holds).
#[tauri::command]
fn vault_rename(root: String, from: String, to: String) -> Result<(), String> {
    fs::rename(inside(&root, &from)?, inside(&root, &to)?).map_err(|e| format!("could not rename {from}: {e}"))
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
            vault_read,
            vault_time,
            note_time,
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

#[cfg(test)]
mod tests {
    use super::*;

    /// An empty folder of the test's own.
    fn folder(name: &str) -> (PathBuf, String) {
        let dir = std::env::temp_dir().join(format!("notex-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().into_owned();
        (dir, root)
    }

    #[test]
    fn a_note_is_written_in_its_folders_and_listed_with_its_time() {
        let (dir, root) = folder("write");
        let time = vault_write(root.clone(), "math/Limits.ntx".into(), "one".into()).unwrap();
        vault_write(root.clone(), "math/Limits.ntx".into(), "two".into()).unwrap();
        let seen = vault_list(root.clone()).unwrap();
        assert_eq!(seen.dirs, ["math"]);
        assert_eq!(seen.files.len(), 1);
        assert!(seen.files[0].1 >= time);
        assert_eq!(vault_read(root, "math/Limits.ntx".into()).unwrap(), "two");
        // (nothing left beside it)
        assert_eq!(fs::read_dir(dir.join("math")).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_notes_folder_that_is_gone_is_not_made_again() {
        let (dir, root) = folder("gone");
        fs::remove_dir_all(&dir).unwrap();
        assert!(vault_write(root.clone(), "a.ntx".into(), "x".into()).is_err());
        assert!(vault_make_dir(root.clone(), "math".into()).is_err());
        assert!(vault_list(root.clone()).is_err());
        assert!(vault_time(root, "a.ntx".into()).is_err());
        assert!(!dir.exists());
    }

    #[test]
    fn a_path_out_of_the_notes_folder_is_refused() {
        let (dir, root) = folder("out");
        for p in ["../evil.ntx", "a/../../evil.ntx", "/evil.ntx", ""] {
            assert!(vault_write(root.clone(), p.into(), "x".into()).is_err(), "{p}");
            assert!(vault_remove(root.clone(), p.into()).is_err(), "{p}");
        }
        assert!(!dir.parent().unwrap().join("evil.ntx").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_folder_is_renamed_in_its_capitals_with_its_notes() {
        let (dir, root) = folder("caps");
        vault_write(root.clone(), "math/a.ntx".into(), "x".into()).unwrap();
        vault_rename(root.clone(), "math".into(), "Math".into()).unwrap();
        let seen = vault_list(root).unwrap();
        assert_eq!(seen.dirs, ["Math"]);
        assert_eq!(seen.files[0].0, "Math/a.ntx");
        fs::remove_dir_all(dir).unwrap();
    }
}
