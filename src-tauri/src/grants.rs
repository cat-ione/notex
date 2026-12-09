// The files and folders the window may use: the ones picked in notex's own dialogs, the notes
// folder among them. Every file command checks its path here first, so a script that somehow ran
// in the window could reach nothing else on the disk. They're remembered between starts (in
// grants.json beside the settings), the latest first, the oldest let go past a limit.

use std::collections::VecDeque;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// How many files and folders are remembered. (A file let go is opened again through the dialog.)
const FILES: usize = 500;
const FOLDERS: usize = 50;

#[derive(Default, serde::Serialize, serde::Deserialize)]
struct List {
    files: VecDeque<PathBuf>,
    dirs: VecDeque<PathBuf>,
}

pub struct Grants {
    list: Mutex<List>,
    /// Where they're kept (none: the tests', kept in memory).
    file: Option<PathBuf>,
    /// None kept yet: the first start of a notex that checks. The paths an older one had open are
    /// taken then, once (see `known`).
    fresh: Mutex<bool>,
}

/// A whole path: from a drive or the root, with no . or .. in it to climb out of a folder by.
fn whole(p: &Path) -> bool {
    p.is_absolute() && p.components().all(|c| !matches!(c, Component::ParentDir | Component::CurDir))
}

fn refused(path: &str) -> String {
    format!("notex can't use {path}: it isn't a file you opened or saved, or in a folder you picked")
}

impl Grants {
    pub fn load(file: Option<PathBuf>) -> Self {
        let read = file.as_ref().and_then(|f| fs::read_to_string(f).ok());
        let fresh = read.is_none();
        let list = read.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Grants { list: Mutex::new(list), file, fresh: Mutex::new(fresh) }
    }

    /// A file the window may read or write: one picked, or one in a folder picked.
    pub fn file(&self, path: &str) -> Result<PathBuf, String> {
        let p = PathBuf::from(path);
        let l = self.list.lock().unwrap();
        if whole(&p) && (l.files.contains(&p) || l.dirs.iter().any(|d| p.starts_with(d))) {
            Ok(p)
        } else {
            Err(refused(path))
        }
    }

    /// A folder the window may use (the notes folder, a vault being imported): one picked, or in one.
    pub fn dir(&self, path: &str) -> Result<PathBuf, String> {
        let p = PathBuf::from(path);
        let l = self.list.lock().unwrap();
        if whole(&p) && l.dirs.iter().any(|d| p.starts_with(d)) {
            Ok(p)
        } else {
            Err(refused(path))
        }
    }

    pub fn add_file(&self, p: &Path) {
        self.add(p, false);
    }

    pub fn add_dir(&self, p: &Path) {
        self.add(p, true);
    }

    fn add(&self, p: &Path, dir: bool) {
        if !whole(p) {
            return;
        }
        {
            let mut l = self.list.lock().unwrap();
            let (q, max) = if dir { (&mut l.dirs, FOLDERS) } else { (&mut l.files, FILES) };
            q.retain(|x| x != p);
            q.push_front(p.to_path_buf());
            q.truncate(max);
        }
        *self.fresh.lock().unwrap() = false;
        self.save();
    }

    fn save(&self) {
        let Some(file) = &self.file else { return };
        let text = serde_json::to_string(&*self.list.lock().unwrap());
        if let Ok(text) = text {
            let _ = crate::write_atomic(file, &text);
        }
    }

    /// A note file in the same folder as `path`, a file the window may use, the window may use too
    /// once it's there (a [[link]] between note files in one folder). Only a .ntx file there,
    /// that's there already: so nothing can be put beside it, and nothing outside that folder read.
    pub fn beside(&self, path: &str, beside: &str) -> Result<PathBuf, String> {
        let file = self.file(path)?;
        let p = PathBuf::from(beside);
        let ntx = p.extension().is_some_and(|x| x.eq_ignore_ascii_case("ntx"));
        if !whole(&p) || !ntx || p.parent() != file.parent() || !p.is_file() {
            return Err(refused(beside));
        }
        self.add_file(&p);
        Ok(p)
    }

    /// The first start that checks: the files and folders an older notex had open (its notes
    /// folder, the recent files, the notes open in panes), taken as picked. Only then: after that,
    /// nothing but a dialog adds any. Whether they were taken.
    pub fn known(&self, files: &[String], dirs: &[String]) -> bool {
        {
            let mut fresh = self.fresh.lock().unwrap();
            if !*fresh {
                return false;
            }
            *fresh = false;
        }
        {
            let mut guard = self.list.lock().unwrap();
            let l = &mut *guard;
            for (paths, q, max) in [(files, &mut l.files, FILES), (dirs, &mut l.dirs, FOLDERS)] {
                for p in paths.iter().map(PathBuf::from).filter(|p| whole(p)) {
                    if !q.contains(&p) && q.len() < max {
                        q.push_back(p);
                    }
                }
            }
        }
        // (written even with none, so the next start isn't the first)
        self.save();
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> PathBuf {
        std::env::temp_dir().join("notex-grants")
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn only_what_was_picked_is_allowed() {
        let g = Grants::load(None);
        let notes = root().join("notes");
        let file = root().join("elsewhere").join("a.ntx");
        assert!(g.file(&s(&file)).is_err());
        g.add_file(&file);
        g.add_dir(&notes);
        assert!(g.file(&s(&file)).is_ok());
        assert!(g.file(&s(&notes.join("math").join("b.ntx"))).is_ok());
        assert!(g.dir(&s(&notes)).is_ok());
        // (a file beside one picked, a folder above the notes folder)
        assert!(g.file(&s(&root().join("elsewhere").join("b.ntx"))).is_err());
        assert!(g.dir(&s(&root())).is_err());
        assert!(g.file(&s(&root().join("secret.txt"))).is_err());
    }

    #[test]
    fn a_path_climbing_out_of_a_folder_picked_is_refused() {
        let g = Grants::load(None);
        let notes = root().join("notes");
        g.add_dir(&notes);
        assert!(g.file(&format!("{}/../secret.txt", s(&notes))).is_err());
        assert!(g.file(&format!("{}/math/../../secret.txt", s(&notes))).is_err());
        // (a . in the middle stays where it is)
        assert!(g.file(&format!("{}/./a.ntx", s(&notes))).is_ok());
        assert!(g.file("notes/a.ntx").is_err());
        assert!(g.file("").is_err());
    }

    #[test]
    fn a_note_file_beside_one_picked_is_allowed_only_if_its_there() {
        let dir = std::env::temp_dir().join(format!("notex-beside-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("inner")).unwrap();
        for f in ["a.ntx", "b.ntx", "secret.txt", "inner/c.ntx"] {
            fs::write(dir.join(f), "x").unwrap();
        }
        fs::write(std::env::temp_dir().join("notex-beside-outside.ntx"), "x").unwrap();
        let g = Grants::load(None);
        let a = s(&dir.join("a.ntx"));
        // (none beside a file the window may not use)
        assert!(g.beside(&a, &s(&dir.join("b.ntx"))).is_err());
        g.add_file(&dir.join("a.ntx"));
        assert!(g.file(&s(&dir.join("b.ntx"))).is_err());
        assert!(g.beside(&a, &s(&dir.join("b.ntx"))).is_ok());
        assert!(g.file(&s(&dir.join("b.ntx"))).is_ok());
        // (not another kind of file, one not there, one in a folder in it or above it, or a path climbing out)
        assert!(g.beside(&a, &s(&dir.join("secret.txt"))).is_err());
        assert!(g.beside(&a, &s(&dir.join("new.ntx"))).is_err());
        assert!(g.beside(&a, &s(&dir.join("inner").join("c.ntx"))).is_err());
        assert!(g.beside(&a, &s(&std::env::temp_dir().join("notex-beside-outside.ntx"))).is_err());
        assert!(g.beside(&a, &format!("{}/inner/../b.ntx", s(&dir))).is_err());
        let _ = fs::remove_file(std::env::temp_dir().join("notex-beside-outside.ntx"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn what_an_older_notex_had_open_is_taken_on_the_first_start_only() {
        let g = Grants::load(None);
        let old = s(&root().join("old.ntx"));
        let notes = s(&root().join("notes"));
        assert!(g.known(&[old.clone(), "relative.ntx".into()], &[notes.clone()]));
        assert!(g.file(&old).is_ok());
        assert!(g.dir(&notes).is_ok());
        assert!(g.file("relative.ntx").is_err());
        let later = s(&root().join("later.ntx"));
        assert!(!g.known(&[later.clone()], &[]));
        assert!(g.file(&later).is_err());
    }

    #[test]
    fn grants_are_remembered_between_starts_and_a_kept_list_is_not_fresh() {
        let dir = std::env::temp_dir().join(format!("notex-grants-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let kept = dir.join("grants.json");
        let file = root().join("a.ntx");
        {
            let g = Grants::load(Some(kept.clone()));
            assert!(g.known(&[], &[]));
            g.add_file(&file);
        }
        let g = Grants::load(Some(kept));
        assert!(g.file(&s(&file)).is_ok());
        assert!(!g.known(&[s(&root().join("b.ntx"))], &[]));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_oldest_are_let_go_past_the_limit() {
        let g = Grants::load(None);
        for k in 0..FILES + 5 {
            g.add_file(&root().join(format!("{k}.ntx")));
        }
        assert!(g.file(&s(&root().join("0.ntx"))).is_err());
        assert!(g.file(&s(&root().join(format!("{}.ntx", FILES + 4)))).is_ok());
    }
}
