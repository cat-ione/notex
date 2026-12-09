mod grants;

use grants::Grants;
use std::fs;
use std::io::Write;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::atomic::{AtomicU64, Ordering};
use std::path::{Component, Path, PathBuf};
use tauri::{Manager, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};
use tauri_plugin_opener::OpenerExt;

// Every path the window sends is checked against the files and folders picked in notex's own
// dialogs (see grants.rs): the dialogs are opened from here, so the window can't add any itself.

/// Write a file's bytes (a PDF made in the app) where the user chose, through a native dialog.
#[tauri::command]
fn write_bytes(grants: State<Grants>, path: String, contents: Vec<u8>) -> Result<(), String> {
    fs::write(grants.file(&path)?, contents).map_err(|e| format!("could not write {path}: {e}"))
}

/// Read a note file chosen by the user through a native dialog. (A LaTeX or markdown file that
/// isn't UTF-8 is an old one, made on Windows: read as windows-1252, as the web version does.)
#[tauri::command]
fn read_note(grants: State<Grants>, path: String) -> Result<String, String> {
    let bytes = fs::read(grants.file(&path)?).map_err(|e| format!("could not read {path}: {e}"))?;
    match String::from_utf8(bytes) {
        Ok(s) => Ok(s),
        Err(e) if !path.to_lowercase().ends_with(".ntx") => Ok(windows_1252(&e.into_bytes())),
        Err(e) => Err(format!("could not read {path}: {e}")),
    }
}

/// Bytes as windows-1252 has them: Latin-1, but for 0x80 to 0x9F, which are its quotes, dashes, € and the rest.
fn windows_1252(bytes: &[u8]) -> String {
    const HIGH: [char; 32] = [
        '\u{20AC}', '\u{81}', '\u{201A}', '\u{192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}', '\u{2C6}', '\u{2030}', '\u{160}', '\u{2039}', '\u{152}', '\u{8D}', '\u{17D}', '\u{8F}',
        '\u{90}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}', '\u{2DC}', '\u{2122}', '\u{161}', '\u{203A}', '\u{153}', '\u{9D}', '\u{17E}', '\u{178}',
    ];
    bytes.iter().map(|&b| if (0x80..0xA0).contains(&b) { HIGH[(b - 0x80) as usize] } else { b as char }).collect()
}

/// Write a file atomically: write a sibling temp file, then rename over the target,
/// so a crash mid-write never leaves a truncated note behind (on the disk before it's renamed:
/// after a power cut, the name could otherwise be there and the text not).
pub(crate) fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    let write = || {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(contents.as_bytes())?;
        f.sync_all()
    };
    write().and_then(|_| fs::rename(&tmp, path)).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("could not save {}: {e}", path.display())
    })
}

#[tauri::command(async)]
fn write_note(grants: State<Grants>, path: String, contents: String) -> Result<(), String> {
    write_atomic(&grants.file(&path)?, &contents)
}

/// When a file last changed, in ms (none there: None), to tell whether another program (a sync
/// tool) wrote it since notex last did.
#[tauri::command]
fn note_time(grants: State<Grants>, path: String) -> Result<Option<u64>, String> {
    Ok(fs::metadata(grants.file(&path)?).ok().map(|m| modified_ms(&m)))
}

/// A note file in the same folder as `path` (a [[link]] between note files): the window may use it
/// from now on, if it's a note file there already (see Grants::beside).
#[tauri::command]
fn grant_beside(grants: State<Grants>, path: String, beside: String) -> Result<(), String> {
    grants.beside(&path, &beside).map(|_| ())
}

/// A note's file changed by another program, about to be written over: that version (`contents`)
/// kept in a file beside it, "Name (changed elsewhere).ntx" (then 2, 3…). Where it went.
#[tauri::command(async)]
fn keep_beside(grants: State<Grants>, path: String, contents: String) -> Result<String, String> {
    grants.file(&path)?;
    let copy = beside(&path);
    write_atomic(&copy, &contents)?;
    grants.add_file(&copy);
    Ok(copy.to_string_lossy().into_owned())
}

/// The first free name for `keep_beside`'s copy.
fn beside(path: &str) -> PathBuf {
    let stem = if path.to_lowercase().ends_with(".ntx") { &path[..path.len() - 4] } else { path };
    let mut copy = PathBuf::from(format!("{stem} (changed elsewhere).ntx"));
    let mut k = 2;
    while copy.exists() {
        copy = PathBuf::from(format!("{stem} (changed elsewhere) {k}.ntx"));
        k += 1;
    }
    copy
}

// ── the dialogs: a file to open, where to save, a folder ──

#[derive(serde::Deserialize)]
struct Filter {
    name: String,
    extensions: Vec<String>,
}

fn dialog(window: &tauri::Window, title: Option<String>, filters: &[Filter]) -> FileDialogBuilder<tauri::Wry> {
    let mut d = window.dialog().file();
    #[cfg(any(windows, target_os = "macos"))]
    {
        d = d.set_parent(window);
    }
    if let Some(title) = title {
        d = d.set_title(title);
    }
    for f in filters {
        let exts: Vec<&str> = f.extensions.iter().map(|s| &**s).collect();
        d = d.add_filter(&f.name, &exts);
    }
    d
}

/// A file to open, picked by the user (None: cancelled). From then on the window may read and write it.
#[tauri::command(async)]
fn pick_file(window: tauri::Window, grants: State<Grants>, title: Option<String>, filters: Vec<Filter>) -> Result<Option<String>, String> {
    let Some(picked) = dialog(&window, title, &filters).blocking_pick_file() else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    grants.add_file(&path);
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Where to save, picked by the user (None: cancelled): `suggested` a name, or a path to start
/// from; the first of `exts` added if it ends with none of them.
#[tauri::command(async)]
fn pick_save(window: tauri::Window, grants: State<Grants>, suggested: String, filters: Vec<Filter>, exts: Vec<String>) -> Result<Option<String>, String> {
    let mut d = dialog(&window, None, &filters);
    // (separators as the system has them: a name, or a folder and a name)
    let start: PathBuf = Path::new(&suggested).components().collect();
    if let Some(name) = start.file_name() {
        if let Some(dir) = start.parent().filter(|d| d.components().count() > 0 && d.is_dir()) {
            d = d.set_directory(dir);
        }
        d = d.set_file_name(name.to_string_lossy());
    }
    let Some(picked) = d.blocking_save_file() else { return Ok(None) };
    let mut path = picked.into_path().map_err(|e| e.to_string())?.to_string_lossy().into_owned();
    let lower = path.to_lowercase();
    if let Some(first) = exts.first()
        && !exts.iter().any(|e| lower.ends_with(&format!(".{}", e.to_lowercase())))
    {
        path = format!("{path}.{first}");
    }
    grants.add_file(Path::new(&path));
    Ok(Some(path))
}

/// A folder picked by the user (None: cancelled): the notes folder, or a vault to import.
#[tauri::command(async)]
fn pick_folder(window: tauri::Window, grants: State<Grants>, title: Option<String>) -> Result<Option<String>, String> {
    let Some(picked) = dialog(&window, title, &[]).blocking_pick_folder() else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    grants.add_dir(&path);
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// The files and folders an older notex had open, on the first start of one that checks (see
/// Grants::known). Whether they were taken.
#[tauri::command]
fn grant_known(grants: State<Grants>, files: Vec<String>, dirs: Vec<String>) -> bool {
    grants.known(&files, &dirs)
}

// ── an image from the web, for a note: fetched here, as the window can't reach the web ──

/// The most an image may be.
const IMAGE_MAX: usize = 25 << 20;

/// What kind of image some bytes are, from how they start (None: not one notex shows).
fn image_kind(b: &[u8]) -> Option<&'static str> {
    let head = String::from_utf8_lossy(&b[..b.len().min(512)]).to_lowercase();
    if b.starts_with(b"\x89PNG") {
        Some("image/png")
    } else if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if b.starts_with(b"GIF8") {
        Some("image/gif")
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("image/webp")
    } else if b.len() > 12 && &b[4..8] == b"ftyp" && (&b[8..12] == b"avif" || &b[8..12] == b"avis") {
        Some("image/avif")
    } else if b.starts_with(b"BM") {
        Some("image/bmp")
    } else if head.trim_start().starts_with('<') && head.contains("<svg") {
        Some("image/svg+xml")
    } else {
        None
    }
}

/// An address on the internet: not this computer, its network, or one kept for other uses. (Only
/// those are fetched, so a note someone sends you can't make the app send requests to your
/// router, or to a service running on this computer.)
fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => {
            let [x, y, ..] = a.octets();
            !(a.is_loopback() || a.is_private() || a.is_link_local() || a.is_unspecified() || a.is_broadcast() || a.is_multicast() || x == 0 || (x == 100 && (64..128).contains(&y)))
        }
        IpAddr::V6(a) => match a.to_ipv4_mapped() {
            Some(v4) => public(IpAddr::V4(v4)),
            None => {
                let s = a.segments()[0];
                !(a.is_loopback() || a.is_unspecified() || a.is_multicast() || s & 0xfe00 == 0xfc00 || s & 0xffc0 == 0xfe80)
            }
        },
    }
}

const NOT_PUBLIC: &str = "that address is on this computer or its network";

/// The address a link gives as numbers, if it does (http://192.168.1.1/…).
fn written_ip(url: &reqwest::Url) -> Option<IpAddr> {
    url.host_str()?.trim_start_matches('[').trim_end_matches(']').parse().ok()
}

/// Names looked up as usual, answered with only their addresses on the internet (see `public`).
/// (Here, so the address checked is the one connected to: no second lookup can give another.)
struct PublicOnly;
impl reqwest::dns::Resolve for PublicOnly {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_owned();
        Box::pin(async move {
            let all = tauri::async_runtime::spawn_blocking(move || (host.as_str(), 0).to_socket_addrs().map(|a| a.collect::<Vec<SocketAddr>>())).await??;
            let ok: Vec<SocketAddr> = all.into_iter().filter(|a| public(a.ip())).collect();
            if ok.is_empty() {
                return Err(NOT_PUBLIC.into());
            }
            Ok(Box::new(ok.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

/// An image at a web address: its kind and a newline, then its bytes (sent as they are). Only
/// http and https, only addresses on the internet (redirects too), only images, and none over IMAGE_MAX.
#[tauri::command]
async fn fetch_image(url: String) -> Result<tauri::ipc::Response, String> {
    let address = reqwest::Url::parse(&url).map_err(|_| format!("{url} isn't a web address"))?;
    if !matches!(address.scheme(), "http" | "https") {
        return Err(format!("{url} isn't a web address"));
    }
    if written_ip(&address).is_some_and(|ip| !public(ip)) {
        return Err(NOT_PUBLIC.into());
    }
    // (as the updater does: the TLS it shares with it, set up once. It has no post-quantum key
    // exchange, hence the warning; for an image anyone can fetch that doesn't matter)
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("notex")
        .dns_resolver(PublicOnly)
        .redirect(reqwest::redirect::Policy::custom(|to| {
            if to.previous().len() >= 10 {
                to.error("too many redirects")
            } else if written_ip(to.url()).is_some_and(|ip| !public(ip)) {
                to.error(NOT_PUBLIC)
            } else {
                to.follow()
            }
        }))
        .build()
        .map_err(|e| e.to_string())?;
    let mut got = client.get(address).send().await.map_err(|e| format!("couldn't reach it: {e}"))?;
    if !got.status().is_success() {
        return Err(format!("the site answered {}", got.status()));
    }
    let too_big = || format!("the image is over {} MB", IMAGE_MAX >> 20);
    if got.content_length().is_some_and(|n| n as usize > IMAGE_MAX) {
        return Err(too_big());
    }
    let mut bytes = vec![];
    while let Some(part) = got.chunk().await.map_err(|e| e.to_string())? {
        bytes.extend_from_slice(&part);
        if bytes.len() > IMAGE_MAX {
            return Err(too_big());
        }
    }
    let kind = image_kind(&bytes).ok_or("that link isn't to an image")?;
    let mut out = format!("{kind}\n").into_bytes();
    out.extend_from_slice(&bytes);
    Ok(tauri::ipc::Response::new(out))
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

fn list_in(root: &str) -> Result<VaultList, String> {
    let mut out = VaultList { files: vec![], dirs: vec![] };
    walk(Path::new(root), "", &mut out)?;
    Ok(out)
}

/// A note written into the notes folder (its folders made first, as write_note writes it);
/// when it changed then, in ms.
fn write_in(root: &str, path: &str, contents: &str) -> Result<u64, String> {
    let file = inside(root, path)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
    }
    write_atomic(&file, contents)?;
    fs::metadata(&file).map(|m| modified_ms(&m)).map_err(|e| e.to_string())
}

/// When a note's file last changed (see note_time). The folder not there: an error, not None.
fn time_in(root: &str, path: &str) -> Result<Option<u64>, String> {
    Ok(fs::metadata(inside(root, path)?).ok().map(|m| modified_ms(&m)))
}

/// A note's file taken away (none there: nothing to do).
fn remove_in(root: &str, path: &str) -> Result<(), String> {
    match fs::remove_file(inside(root, path)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("could not delete {path}: {e}")),
        _ => Ok(()),
    }
}

fn make_dir_in(root: &str, path: &str) -> Result<(), String> {
    fs::create_dir_all(inside(root, path)?).map_err(|e| format!("could not make {path}: {e}"))
}

/// A file or a folder renamed where it is (a folder, with all it holds).
fn rename_in(root: &str, from: &str, to: &str) -> Result<(), String> {
    fs::rename(inside(root, from)?, inside(root, to)?).map_err(|e| format!("could not rename {from}: {e}"))
}

// (the commands: the notes folder has to be one picked)

#[tauri::command(async)]
fn vault_list(grants: State<Grants>, root: String) -> Result<VaultList, String> {
    grants.dir(&root)?;
    list_in(&root)
}

#[tauri::command(async)]
fn vault_write(grants: State<Grants>, root: String, path: String, contents: String) -> Result<u64, String> {
    grants.dir(&root)?;
    write_in(&root, &path, &contents)
}

#[tauri::command(async)]
fn vault_read(grants: State<Grants>, root: String, path: String) -> Result<String, String> {
    grants.dir(&root)?;
    fs::read_to_string(inside(&root, &path)?).map_err(|e| format!("could not read {path}: {e}"))
}

#[tauri::command]
fn vault_time(grants: State<Grants>, root: String, path: String) -> Result<Option<u64>, String> {
    grants.dir(&root)?;
    time_in(&root, &path)
}

#[tauri::command]
fn vault_remove(grants: State<Grants>, root: String, path: String) -> Result<(), String> {
    grants.dir(&root)?;
    remove_in(&root, &path)
}

#[tauri::command]
fn vault_make_dir(grants: State<Grants>, root: String, path: String) -> Result<(), String> {
    grants.dir(&root)?;
    make_dir_in(&root, &path)
}

/// A folder taken away if nothing's left in it (what else is in it is never deleted).
#[tauri::command]
fn vault_remove_dir(grants: State<Grants>, root: String, path: String) -> Result<bool, String> {
    grants.dir(&root)?;
    Ok(fs::remove_dir(inside(&root, &path)?).is_ok())
}

#[tauri::command]
fn vault_rename(grants: State<Grants>, root: String, from: String, to: String) -> Result<(), String> {
    grants.dir(&root)?;
    rename_in(&root, &from, &to)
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
fn list_tree(grants: State<Grants>, root: String) -> Result<Vec<(String, u64)>, String> {
    let mut out = vec![];
    walk_all(&grants.dir(&root)?, "", &mut out)?;
    Ok(out)
}

/// A file's bytes (an image a note shows), sent as they are rather than as a list of numbers.
#[tauri::command]
fn read_bytes(grants: State<Grants>, path: String) -> Result<tauri::ipc::Response, String> {
    fs::read(grants.file(&path)?).map(tauri::ipc::Response::new).map_err(|e| format!("could not read {path}: {e}"))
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
    write_atomic(&config_file(&app)?, &contents)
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
#[allow(clippy::too_many_arguments)]
async fn save_pdf(window: tauri::WebviewWindow, grants: State<'_, Grants>, path: String, width: f64, height: f64, margin: f64, side: f64, scale: f64) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    grants.file(&path)?;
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
// ── closing the window: the page saves every note first (see onWindowClose in files.ts) ──

/// Times the window was asked to close, and the last of them the page said it heard.
static CLOSE_ASKED: AtomicU64 = AtomicU64::new(0);
static CLOSE_HEARD: AtomicU64 = AtomicU64::new(0);

/// The page heard the window being asked to close, and is saving (it closes it itself, or asks).
#[tauri::command]
fn closing_heard() {
    CLOSE_HEARD.store(CLOSE_ASKED.load(Ordering::SeqCst), Ordering::SeqCst);
}

/// A window asked to close waits for the page (Tauri lets only the page close it while it listens
/// for that). A page that doesn't say it heard within a while is hung: the window closes all the same.
fn on_close_asked(window: &tauri::Window) {
    let n = CLOSE_ASKED.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(10));
        if CLOSE_HEARD.load(Ordering::SeqCst) < n {
            let _ = window.destroy();
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                on_close_asked(window);
            }
        })
        .setup(|app| {
            // (the files and folders picked, kept beside the settings)
            let kept = app.path().app_config_dir().ok().map(|d| {
                let _ = fs::create_dir_all(&d);
                d.join("grants.json")
            });
            app.manage(Grants::load(kept));
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window("main") {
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
            keep_beside,
            pick_file,
            pick_save,
            pick_folder,
            grant_known,
            grant_beside,
            closing_heard,
            fetch_image,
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

    #[test]
    fn images_are_fetched_only_from_addresses_on_the_internet() {
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        for s in ["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "255.255.255.255", "::1", "::", "fd00::1", "fe80::1", "::ffff:192.168.1.1"] {
            assert!(!public(ip(s)), "{s}");
        }
        for s in ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111"] {
            assert!(public(ip(s)), "{s}");
        }
        let url = |s: &str| reqwest::Url::parse(s).unwrap();
        assert_eq!(written_ip(&url("http://192.168.1.1/a.png")), Some(ip("192.168.1.1")));
        assert_eq!(written_ip(&url("http://[::1]:8080/a.png")), Some(ip("::1")));
        assert_eq!(written_ip(&url("https://pictures.example/a.png")), None);
    }

    #[test]
    fn a_name_leading_to_this_computer_is_answered_with_nothing() {
        let got = tauri::async_runtime::block_on(reqwest::dns::Resolve::resolve(&PublicOnly, "localhost".parse().unwrap()));
        assert!(got.is_err());
    }

    #[test]
    fn an_old_windows_file_has_its_quotes_dashes_and_accents() {
        // ("café – ‘x’ €" as Windows wrote it)
        assert_eq!(windows_1252(&[0x63, 0x61, 0x66, 0xE9, 0x20, 0x96, 0x20, 0x91, 0x78, 0x92, 0x20, 0x80]), "café – ‘x’ €");
    }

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
        let time = write_in(&root, "math/Limits.ntx", "one").unwrap();
        write_in(&root, "math/Limits.ntx", "two").unwrap();
        let seen = list_in(&root).unwrap();
        assert_eq!(seen.dirs, ["math"]);
        assert_eq!(seen.files.len(), 1);
        assert!(seen.files[0].1 >= time);
        assert_eq!(fs::read_to_string(inside(&root, "math/Limits.ntx").unwrap()).unwrap(), "two");
        // (nothing left beside it)
        assert_eq!(fs::read_dir(dir.join("math")).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_notes_folder_that_is_gone_is_not_made_again() {
        let (dir, root) = folder("gone");
        fs::remove_dir_all(&dir).unwrap();
        assert!(write_in(&root, "a.ntx", "x").is_err());
        assert!(make_dir_in(&root, "math").is_err());
        assert!(list_in(&root).is_err());
        assert!(time_in(&root, "a.ntx").is_err());
        assert!(!dir.exists());
    }

    #[test]
    fn a_path_out_of_the_notes_folder_is_refused() {
        let (dir, root) = folder("out");
        for p in ["../evil.ntx", "a/../../evil.ntx", "/evil.ntx", ""] {
            assert!(write_in(&root, p, "x").is_err(), "{p}");
            assert!(remove_in(&root, p).is_err(), "{p}");
        }
        assert!(!dir.parent().unwrap().join("evil.ntx").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_copy_kept_beside_a_note_takes_the_first_free_name() {
        let (dir, _) = folder("beside");
        let note = dir.join("Limits.ntx").to_string_lossy().into_owned();
        let first = beside(&note);
        assert_eq!(first, dir.join("Limits (changed elsewhere).ntx"));
        fs::write(&first, "x").unwrap();
        assert_eq!(beside(&note), dir.join("Limits (changed elsewhere) 2.ntx"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_images_are_taken_from_the_web() {
        assert_eq!(image_kind(b"\x89PNG\r\n\x1a\n...."), Some("image/png"));
        assert_eq!(image_kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(image_kind(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(image_kind(b"<?xml version=\"1.0\"?><svg xmlns=\"http://www.w3.org/2000/svg\"/>"), Some("image/svg+xml"));
        assert_eq!(image_kind(b"<!doctype html><html><body>not found</body></html>"), None);
        assert_eq!(image_kind(b"%PDF-1.7"), None);
        assert_eq!(image_kind(b""), None);
    }

    #[test]
    fn a_folder_is_renamed_in_its_capitals_with_its_notes() {
        let (dir, root) = folder("caps");
        write_in(&root, "math/a.ntx", "x").unwrap();
        rename_in(&root, "math", "Math").unwrap();
        let seen = list_in(&root).unwrap();
        assert_eq!(seen.dirs, ["Math"]);
        assert_eq!(seen.files[0].0, "Math/a.ntx");
        fs::remove_dir_all(dir).unwrap();
    }
}
