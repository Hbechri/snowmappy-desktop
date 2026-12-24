//! New versions of SnowMapPy. GitHub is asked which one is the newest at start, once a day, and
//! from Settings. A version is downloaded and installed only when the person asks, and never while
//! a run is going: its installer closes every copy of this program, the workers of runs too.

use std::sync::{Mutex, RwLock, RwLockReadGuard, RwLockWriteGuard};
use std::time::Duration;

use serde_json::{Value, json};
use snowmappy_core::time;
use snowmappy_jobs::Res;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

use crate::{Answer, active, jobs, keep_on, show};

/// The newer version found last.
static FOUND: Mutex<Option<Update>> = Mutex::new(None);
/// Held for reading by all that an installer would cut short in this program (`going`), and for
/// writing while one is started (`free`).
static GOING: RwLock<()> = RwLock::new(());

/// Held while a file is saved, a run is started or new days are looked for: no new version goes in
/// meanwhile. Refused while one does.
pub fn going() -> Res<RwLockReadGuard<'static, ()>> {
    GOING.try_read().map_err(|_| "a new version of SnowMapPy is being installed: try again once it is open".into())
}

/// What the window shows of a version. The notes are not signed: text to show, never HTML.
fn told(update: &Update) -> Value {
    json!({"version": update.version, "notes": update.body, "date": update.date.map(|d| d.date().to_string())})
}

/// Why a version could not be had, in words.
fn reason(e: Error) -> String {
    match e {
        Error::Reqwest(_) | Error::Network(_) => "GitHub could not be reached: check the connection, then try again".into(),
        Error::ReleaseNotFound => "GitHub did not say which version is the newest: try again later".into(),
        Error::Minisign(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => "The file received is not the one the authors signed, so nothing was installed".into(),
        e => e.to_string(),
    }
}

/// Ask GitHub for the newest version: it, when it is newer than this one.
async fn look(app: &AppHandle) -> Answer<Option<Value>> {
    let handle = app.clone();
    let folder = std::env::current_exe().map_err(|e| e.to_string())?.parent().ok_or("SnowMapPy is in no folder")?.to_owned();
    let updater = app
        .updater_builder()
        .configure_client(|client| client.connect_timeout(Duration::from_secs(15)).read_timeout(Duration::from_secs(30)))
        // the installer opens SnowMapPy again (/R) without the arguments of this copy, so that one
        // started with Windows (`--background`) comes back with its window
        .restart_after_install(false)
        .installer_arg("/R")
        // into the folder of this copy, which need not be the one Windows lists; NSIS wants it last, unquoted
        .installer_arg(format!("/D={}", folder.display()))
        // hidden, not destroyed as the plugin does: should the installer not start, all comes back
        .on_before_exit(move || {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.hide();
            }
            if let Some(tray) = handle.tray_by_id("main") {
                let _ = tray.set_visible(false);
            }
        })
        .build()
        .map_err(reason)?;
    let found = updater.check().await.map_err(reason)?;
    let answer = found.as_ref().map(told);
    *FOUND.lock().unwrap() = found;
    Ok(answer)
}

/// Look at start, then once a day, an hour later when it failed, on the wall clock, so that time
/// asleep counts. Silent when it fails. Never in development, nor for a copy with a jobs folder of
/// its own (`SNOWMAPPY_JOBS`: tests).
pub fn watch(app: AppHandle) {
    if cfg!(debug_assertions) || std::env::var_os("SNOWMAPPY_JOBS").is_some() {
        return;
    }
    let mut next = 0;
    keep_on(Duration::from_secs(60), || {
        if time::now() >= next {
            let answer = tauri::async_runtime::block_on(look(&app));
            next = time::now() + if answer.is_ok() { 24 * 3600 } else { 3600 };
            if let Ok(Some(found)) = answer {
                let _ = app.emit("version", found);
            }
        }
    });
}

/// Refused while a run is going, whoever started it, a file is saved or new days are looked for.
/// Nothing of this program starts while the answer is held.
fn free() -> Answer<RwLockWriteGuard<'static, ()>> {
    let held = GOING.try_write().map_err(|_| "SnowMapPy is saving a file or looking for new days: install the new version in a moment")?;
    let runs = jobs().and_then(|folder| snowmappy_jobs::list(&folder)).map_err(|e| e.to_string())?;
    match runs.iter().find(|r| ["queued", "computing"].contains(&r["state"].as_str().unwrap_or(""))) {
        Some(run) => Err(format!("{} is still running: install the new version once it is done", run["request"]["name"].as_str().unwrap_or("A run"))),
        None => Ok(held),
    }
}

/// The newer version found last, for a window opened after it was found.
#[tauri::command]
pub fn version_found() -> Option<Value> {
    FOUND.lock().unwrap().as_ref().map(told)
}

/// Ask GitHub now; nothing when this version is the newest.
#[tauri::command]
pub async fn look_for_version(app: AppHandle) -> Answer<Option<Value>> {
    look(&app).await
}

/// Download the version found last, check its signature, then let its installer replace this copy
/// and open it again: this program ends there. It returns only when something failed. `progress`
/// gets the share downloaded, in percent.
#[tauri::command]
pub async fn install_version(app: AppHandle, progress: Channel<u64>) -> Answer<()> {
    let update = FOUND.lock().unwrap().clone().ok_or("No newer version was found")?;
    drop(free()?);
    let bytes = download(&update, progress).await?;
    let done = install(&update, bytes);
    // the window and the icon by the clock were hidden before the installer was started
    show(&app, "index.html");
    if let Some(tray) = app.tray_by_id("main") {
        let runs = jobs().and_then(|folder| snowmappy_jobs::list(&folder)).unwrap_or_default();
        let _ = tray.set_visible(!active(&runs).is_empty());
    }
    done
}

async fn download(update: &Update, progress: Channel<u64>) -> Answer<Vec<u8>> {
    let (mut got, mut sent) = (0, 0);
    let chunk = |n: usize, total: Option<u64>| {
        got += n as u64;
        let share = total.map_or(0, |total| 100 * got / total.max(1));
        if share != sent {
            sent = share;
            let _ = progress.send(share);
        }
    };
    update.download(chunk, || {}).await.map_err(reason)
}

fn install(update: &Update, bytes: Vec<u8>) -> Answer<()> {
    let _held = free()?; // again: a run may have started meanwhile
    update.install(bytes).map_err(|e| format!("The installer could not start: Windows or an antivirus may have blocked it ({})", reason(e)))
}
