//! One local gear snapshot shared between the dashboard and the Wayland surface.
//! No user-provided paths, clipboard history or network requests.
use serde_json::Value;
use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

static SAVE_LOCK: Mutex<()> = Mutex::new(());
const MAX_SIZE: u64 = 512 * 1024;

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map(|dir| dir.join("gear.json")).map_err(|e| e.to_string())
}

fn read(path: &Path) -> io::Result<Option<Value>> {
    let file = match fs::File::open(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        other => other?,
    };
    if file.metadata()?.len() > MAX_SIZE {
        return Err(io::Error::other("Oversized gear profile"));
    }
    let profile: Value = serde_json::from_reader(file)?;
    Ok(Some(profile))
}

fn save(path: &Path, profile: &Value) -> io::Result<()> {
    if !profile.is_object() {
        return Err(io::Error::other("Expected a gear profile"));
    }
    let bytes = serde_json::to_vec_pretty(profile)?;
    if bytes.len() as u64 > MAX_SIZE {
        return Err(io::Error::other("Oversized gear profile"));
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let temporary = path.with_extension(format!("json.{}.tmp", std::process::id()));
    let mut file = fs::OpenOptions::new().mode(0o600).create_new(true).write(true).open(&temporary)?;
    let result = (|| {
        file.write_all(&bytes)?;
        file.sync_all()?;
        if path.exists() {
            fs::copy(path, path.with_extension("backup.json"))?;
        }
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

#[tauri::command]
pub fn get_gear_profile(app: AppHandle) -> Result<Option<Value>, String> {
    read(&path(&app)?).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_gear_profile(app: AppHandle, profile: Value) -> Result<(), String> {
    let _guard = SAVE_LOCK.lock().map_err(|_| "Gear profile busy")?;
    save(&path(&app)?, &profile).map_err(|e| e.to_string())?;
    app.emit("gear-profile-changed", profile).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn retains_last_good_snapshot() {
        let dir = std::env::temp_dir().join(format!("lazy-profile-{}", std::process::id()));
        let file = dir.join("gear.json");
        assert_eq!(read(&file).unwrap(), None);
        let first = json!({"level": 1});
        let next = json!({"level": 2});
        save(&file, &first).unwrap();
        save(&file, &next).unwrap();
        assert!(save(&file, &Value::Null).is_err());
        assert!(save(&file, &json!({"x":"a".repeat(MAX_SIZE as usize)})).is_err());
        assert_eq!(read(&file).unwrap(), Some(next));
        assert_eq!(read(&dir.join("gear.backup.json")).unwrap(), Some(first));
        fs::remove_dir_all(dir).unwrap();
    }
}
