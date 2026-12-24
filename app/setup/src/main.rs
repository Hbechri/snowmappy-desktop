//! The SnowMapPy setup window: the terms to accept and the folder, then the Windows installer
//! Tauri builds (app/installer.mjs), carried inside this program and run without its own pages.
//! Where WebView2 is missing this window cannot show, so that installer runs with its pages
//! instead (it installs WebView2 as well).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// The installer, as built; empty in a build without one (build.rs).
const PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.exe"));
/// The texts the window shows: the only pages it opens are the ones they link to.
const LEGAL: [&str; 4] = [include_str!("../../legal/privacy.md"), include_str!("../../legal/terms.md"), include_str!("../../legal/data.md"), include_str!("../../legal/about.json")];
/// Where Windows lists SnowMapPy once installed (the installer writes it for the current user).
const LISTED: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SnowMapPy";
const APP: &str = "snowmappy-app.exe";
/// Run a console program without flashing a console window.
const NO_WINDOW: u32 = 0x0800_0000;

type Answer<T> = Result<T, String>;

/// A value of SnowMapPy's entry in Windows' list of installed programs, if it is there.
fn listed(value: &str) -> Option<String> {
    let text = windows_registry::CURRENT_USER.open(LISTED).ok()?.get_string(value).ok()?;
    Some(text.trim_matches('"').to_string()).filter(|v| !v.is_empty())
}

/// Write the installer to the temporary folder, run it with these arguments and wait for it.
/// `last` goes at the end as it is, unquoted, as NSIS wants its /D=.
fn run(args: &[&str], last: Option<String>) -> Answer<i32> {
    if PAYLOAD.is_empty() {
        return Err("This setup was built without SnowMapPy inside.".into());
    }
    let path = std::env::temp_dir().join(format!("snowmappy-installer-{}.exe", std::process::id()));
    std::fs::write(&path, PAYLOAD).map_err(|e| format!("The installer could not be unpacked: {e}"))?;
    let mut command = Command::new(&path);
    command.args(args);
    if let Some(last) = last {
        command.raw_arg(last);
    }
    let status = command.status();
    let _ = std::fs::remove_file(&path);
    Ok(status.map_err(|e| format!("The installer could not start: {e}"))?.code().unwrap_or(-1))
}

#[derive(serde::Serialize)]
struct About {
    /// The version this setup installs.
    version: &'static str,
    /// Where SnowMapPy is, or where it would go.
    folder: String,
    /// The version installed there, if any.
    installed: Option<String>,
    /// Whether SnowMapPy is open now: installing closes it.
    running: bool,
}

/// What the window shows first.
#[tauri::command]
fn about() -> About {
    // listed, and still there: else it is a first install, into any folder
    let folder = listed("InstallLocation").filter(|folder| Path::new(folder).join(APP).is_file());
    let tasks = Command::new("tasklist").args(["/FI", &format!("IMAGENAME eq {APP}"), "/NH"]).creation_flags(NO_WINDOW).output();
    About {
        version: env!("SNOWMAPPY_VERSION"),
        installed: folder.as_ref().and_then(|_| listed("DisplayVersion")),
        folder: folder.unwrap_or_else(|| Path::new(&std::env::var("LOCALAPPDATA").unwrap_or_default()).join("SnowMapPy").to_string_lossy().into_owned()),
        running: tasks.is_ok_and(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains(APP)),
    }
}

/// A folder chosen in the system's dialog, with SnowMapPy's own folder inside it; nothing if
/// the dialog was closed.
#[tauri::command]
async fn choose_folder(app: AppHandle) -> Option<String> {
    let mut path = app.dialog().file().set_title("Install SnowMapPy in").blocking_pick_folder()?.into_path().ok()?;
    if !path.ends_with("SnowMapPy") {
        path.push("SnowMapPy");
    }
    Some(path.to_string_lossy().into_owned())
}

/// Install into `folder`, with a shortcut on the desktop or without one.
#[tauri::command]
async fn install(app: AppHandle, folder: String, shortcut: bool) -> Answer<()> {
    if !Path::new(&folder).is_absolute() || folder.contains(['"', '\r', '\n']) {
        return Err(format!("{folder} is not a folder SnowMapPy can go to."));
    }
    // silent, the installer always puts a shortcut on the desktop (its switch for none drops
    // the Start menu's too), so an unwanted one is removed after
    match run(&["/S"], Some(format!("/D={folder}")))? {
        0 => {}
        2 => return Err(format!("The files could not be written into {folder}. If SnowMapPy is open, close it and try again. If the folder is not yours, choose another.")),
        code => return Err(format!("The installer stopped with code {code}.")),
    }
    if !shortcut && let Ok(desktop) = app.path().desktop_dir() {
        let _ = std::fs::remove_file(desktop.join("SnowMapPy.lnk"));
    }
    Ok(())
}

/// Open SnowMapPy from `folder` and close this window.
#[tauri::command]
fn launch(app: AppHandle, folder: String) -> Answer<()> {
    let folder = PathBuf::from(folder);
    Command::new(folder.join(APP)).current_dir(&folder).spawn().map_err(|e| format!("SnowMapPy could not start: {e}"))?;
    app.exit(0);
    Ok(())
}

/// The installer with its own pages, in place of this window.
#[tauri::command]
async fn classic(app: AppHandle) -> Answer<()> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    let done = run(&[], None);
    app.exit(0);
    done.map(|_| ())
}

/// Open a page the texts link to in the system browser; no other address.
#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Answer<()> {
    if !LEGAL.iter().any(|text| text.contains(&format!("]({url})"))) {
        return Err(format!("{url} is not a page SnowMapPy opens"));
    }
    app.opener().open_url(&url, None::<&str>).map_err(|e| e.to_string())
}

fn main() {
    if tauri::webview_version().is_err() {
        let _ = run(&[], None);
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // what the window's browser keeps goes where Windows cleans up: nothing uninstalls this program
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?;
            if window.data_directory(std::env::temp_dir().join("snowmappy-setup")).build().is_err() {
                let _ = run(&[], None); // the installer's own pages need no browser
                std::process::exit(0);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![about, choose_folder, install, launch, classic, open_link])
        .run(tauri::generate_context!())
        .expect("the setup window could not start");
}
