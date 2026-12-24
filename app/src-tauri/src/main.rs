//! The SnowMapPy desktop app. One program: without arguments it is the
//! window; with `--background` (started with Windows) only its icon by the clock; with other
//! arguments it is the worker process of a run (`job-run`, started by the window) or the job
//! command line of `snowmappy_jobs::cli`.
//!
//! The window holds no state of its own: every run lives in the jobs folder, which the Python
//! package's command line and the MCP server share, so runs started elsewhere show up here. One
//! SnowMapPy runs per jobs folder; while a run is kept up to date it stays by the clock when its
//! window closes, looks for new days and tells when they arrive.

// no console window behind the app on Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::OsString;
use std::fs::{self, File};
use std::ops::Range;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock, RwLockReadGuard, mpsc};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};
use snowmappy_core::{store, time};
use snowmappy_jobs::results::{Region, Snow, Store};
use snowmappy_jobs::{Res, utc};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

mod update;

/// What a command gives the window: a value, or the reason it failed, as text to show.
type Answer<T> = Result<T, String>;

/// Do file work off the window's thread. A panic in it is an answer too: the window stays.
async fn work<T: Send + 'static>(task: impl FnOnce() -> Res<T> + Send + 'static) -> Answer<T> {
    let done = tauri::async_runtime::spawn_blocking(move || task().map_err(|e| e.to_string()));
    done.await.unwrap_or_else(|_| Err("an unexpected error stopped this: try again, and tell the authors of SnowMapPy if it comes back".into()))
}

/// Do `pass` for as long as SnowMapPy runs, with a `pause` after each. A panic ends that pass only.
fn keep_on(pause: Duration, mut pass: impl FnMut()) -> ! {
    loop {
        let _ = catch_unwind(AssertUnwindSafe(&mut pass));
        std::thread::sleep(pause);
    }
}

/// Held for reading while a file is saved: SnowMapPy quits only once it is whole.
static SAVING: RwLock<()> = RwLock::new(());

/// Save a file the same way; no update cuts it short, and neither does closing the window.
async fn save<T: Send + 'static>(task: impl FnOnce() -> Res<T> + Send + 'static) -> Answer<T> {
    work(move || {
        let (_going, _saving) = (update::going()?, SAVING.read());
        task()
    })
    .await
}

fn jobs() -> Res<PathBuf> {
    let folder = snowmappy_jobs::default_folder()?;
    std::fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// This program, as the worker of the runs it starts (`job-run`); none while a new version goes in,
/// whose installer would stop the run. No new version goes in while the answer is held.
fn me() -> Res<([OsString; 1], RwLockReadGuard<'static, ()>)> {
    let going = update::going()?;
    Ok(([std::env::current_exe()?.into()], going))
}

/// A folder chosen in the system's dialog; nothing if the dialog was closed. Paths reach the
/// other commands from here only.
#[tauri::command]
async fn pick_folder(app: AppHandle, title: String) -> Option<String> {
    let folder = app.dialog().file().set_title(title).blocking_pick_folder()?;
    Some(folder.into_path().ok()?.to_string_lossy().into_owned())
}

/// The result meant by a folder: its .zarr, also when the folder lies inside it or holds it and
/// no other; else the folder itself.
fn result_of(folder: PathBuf) -> PathBuf {
    let is_store = |path: &Path| path.extension().is_some_and(|e| e.eq_ignore_ascii_case("zarr"));
    if let Some(store) = folder.ancestors().find(|path| is_store(path)) {
        return store.into();
    }
    let mut inside = fs::read_dir(&folder).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| is_store(path));
    match (inside.next(), inside.next()) {
        (Some(only), None) => only,
        _ => folder,
    }
}

/// A result chosen in the system's dialog; nothing if the dialog was closed.
#[tauri::command]
async fn pick_result(app: AppHandle) -> Option<String> {
    let folder = app.dialog().file().set_title("A result: the folder whose name ends in .zarr").blocking_pick_folder()?;
    Some(result_of(folder.into_path().ok()?).to_string_lossy().into_owned())
}

/// A region file (.shp) chosen in the system's dialog; nothing if the dialog was closed.
#[tauri::command]
async fn pick_shapefile(app: AppHandle) -> Option<String> {
    let file = app.dialog().file().set_title("Region of the run").add_filter("Shapefile", &["shp"]).blocking_pick_file()?;
    Some(file.into_path().ok()?.to_string_lossy().into_owned())
}

/// What a region file holds: its name, its shapes, their extent and outline. Refused if it holds
/// no polygon (points, lines) or its coordinates are not on the globe.
#[tauri::command]
async fn read_region(path: String) -> Answer<Value> {
    work(move || {
        let region = snowmappy_ee::shp::Region::read(Path::new(&path))?;
        let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        for [x, y] in region.features.iter().flatten().flatten().flatten() {
            b = [b[0].min(*x), b[1].min(*y), b[2].max(*x), b[3].max(*y)];
        }
        // the outline for the map of the drawer; the first shape is the one that sets the region
        let features: Vec<Value> = region.ee_geometries().into_iter().enumerate().map(|(i, g)| serde_json::json!({"type": "Feature", "properties": {"first": i == 0}, "geometry": g})).collect();
        Ok(serde_json::json!({"name": region.name, "features": region.features.len(), "bounds": b, "geometry": {"type": "FeatureCollection", "features": features}}))
    })
    .await
}

/// The Earth Engine account on this computer: who is signed in and the project. Nothing secret.
#[tauri::command]
async fn ee_account() -> Answer<Value> {
    work(snowmappy_ee::auth::status).await
}

static SIGN_IN_CANCELLED: AtomicBool = AtomicBool::new(false);

/// Sign in on Google's page in the system browser; the answer comes back once it is done.
#[tauri::command]
async fn ee_sign_in(app: AppHandle) -> Answer<Value> {
    SIGN_IN_CANCELLED.store(false, Ordering::Relaxed);
    work(move || {
        let open = |url: &str| -> Res<()> { Ok(app.opener().open_url(url, None::<&str>)?) };
        let account = snowmappy_ee::auth::sign_in(open, &SIGN_IN_CANCELLED)?;
        nudge(); // the runs that waited for a sign-in
        Ok(account)
    })
    .await
}

#[tauri::command]
fn ee_cancel_sign_in() {
    SIGN_IN_CANCELLED.store(true, Ordering::Relaxed);
}

#[tauri::command]
async fn ee_sign_out() -> Answer<Value> {
    work(|| {
        snowmappy_ee::auth::sign_out()?;
        snowmappy_ee::auth::status()
    })
    .await
}

/// Keep the Cloud project, once Earth Engine has answered under it.
#[tauri::command]
async fn ee_set_project(project: String) -> Answer<Value> {
    work(move || {
        snowmappy_ee::choose_project(project.trim())?;
        nudge(); // the runs that waited for a sign-in and its project
        snowmappy_ee::auth::status()
    })
    .await
}

/// Sign in from now on with the person's own sign-in file, chosen in the system's dialog, or with
/// SnowMapPy's own again (`own` false). Closing the dialog changes nothing.
#[tauri::command]
async fn ee_use_client(app: AppHandle, own: bool) -> Answer<Value> {
    work(move || {
        let file = own.then(|| app.dialog().file().set_title("Choose your sign-in file").add_filter("Sign-in file from Google", &["json"]).blocking_pick_file());
        match file {
            Some(None) => {}
            Some(Some(file)) => snowmappy_ee::auth::use_client(Some(&fs::read_to_string(file.into_path()?)?))?,
            None => snowmappy_ee::auth::use_client(None)?,
        }
        snowmappy_ee::auth::status()
    })
    .await
}

/// Start a run in its own process (this program, as `job-run`). The answer is its id.
#[tauri::command]
async fn start_job(request: Value) -> Answer<String> {
    work(move || snowmappy_jobs::start(&jobs()?, &request, &me()?.0)).await
}

#[tauri::command]
async fn cancel_job(id: String) -> Answer<Value> {
    work(move || snowmappy_jobs::cancel(&jobs()?, &id)).await
}

#[tauri::command]
async fn resume_job(id: String) -> Answer<Value> {
    work(move || snowmappy_jobs::resume(&jobs()?, &id, &me()?.0)).await
}

#[tauri::command]
async fn list_jobs() -> Answer<Value> {
    work(|| Ok(utc(Value::Array(snowmappy_jobs::list(&jobs()?)?)))).await
}

/// Switch the updates of a run kept up to date off (`snowmappy_jobs::cancel`), or on
/// (`snowmappy_jobs::resume`): then it is resumed, or checked for new days at once.
#[tauri::command]
async fn set_follow(id: String, on: bool) -> Answer<()> {
    work(move || {
        let folder = jobs()?;
        if on { snowmappy_jobs::resume(&folder, &id, &me()?.0) } else { snowmappy_jobs::cancel(&folder, &id) }.map(drop)
    })
    .await
}

/// The updates of a run, or of every run (`id` null), have been seen.
#[tauri::command]
async fn mark_seen(id: Option<String>) -> Answer<()> {
    work(move || snowmappy_jobs::mark_seen(&jobs()?, id.as_deref())).await
}

/// Every update of every run kept up to date, newest first.
#[tauri::command]
async fn list_updates() -> Answer<Value> {
    work(|| Ok(utc(Value::Array(snowmappy_jobs::updates(&jobs()?)?)))).await
}

#[tauri::command]
fn check_now() {
    nudge();
}

/// The Run value that starts this copy with Windows, in the background; none elsewhere.
#[tauri::command]
fn autostart() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    cfg!(windows).then(|| format!("\"{}\" --background", exe.display()))
}

/// Remove a run that is not running from the list. With `result`, its result and its pixel
/// counters go to the Recycle Bin first, unless another run has or will have its result there.
#[tauri::command]
async fn delete_job(id: String, result: bool) -> Answer<()> {
    work(move || {
        let folder = jobs()?;
        let run = snowmappy_jobs::status(&folder, &id)?;
        let going = |run: &Value| ["queued", "computing"].contains(&run["state"].as_str().unwrap_or(""));
        if going(&run) {
            return Err("the run is still going: cancel it first".into());
        }
        let (out, name) = (run["request"]["out_dir"].as_str().unwrap_or(""), run["request"]["name"].as_str().unwrap_or(""));
        if result && Path::new(out).is_absolute() && !name.is_empty() {
            // the same place, however it is written
            let place = |r: &Value| Some(fs::canonicalize(r["request"]["out_dir"].as_str()?).ok()?.join(r["request"]["name"].as_str()?).to_string_lossy().to_lowercase());
            let here = place(&run);
            // a later run with something saved there has replaced this one's result
            let holds = |other: &Value| going(other) || other["follow"]["on"] == true || (other["id"].as_str() > run["id"].as_str() && (other["state"] == "done" || other["written"].as_i64() > Some(0)));
            if here.is_some() && snowmappy_jobs::list(&folder)?.iter().any(|other| other["id"] != run["id"] && holds(other) && place(other) == here) {
                return Err(format!("{name}.zarr is now the result of another run: remove this run without it").into());
            }
            // the run that saved another result there may have left the list since: each result knows its own id,
            // also one this window cannot open (version 0.0.1, a projected grid)
            let there = store::identity(&Path::new(out).join(format!("{name}.zarr")))[0].clone();
            if there.is_string() && run["result_id"].is_string() && there != run["result_id"] {
                return Err(format!("{name}.zarr is no longer the result of this run, another was saved there: remove this run without it").into());
            }
            let parts: Vec<PathBuf> = [format!("{name}.zarr"), format!("{name}_pixel_counters.csv")].iter().map(|f| Path::new(out).join(f)).filter(|p| p.exists()).collect();
            // its updates off first, so that no check starts the run again while its result goes
            let updating = run["follow"]["on"] == true;
            if updating && going(&snowmappy_jobs::cancel(&folder, &id)?) {
                return Err("the run has just started adding days, and is stopping now: delete it in a moment".into());
            }
            if !parts.is_empty()
                && let Err(e) = trash::delete_all(&parts)
            {
                if updating {
                    let _ = fs::remove_file(folder.join(&id).join("paused"));
                }
                return Err(format!("the result could not go to the Recycle Bin, so nothing was removed: {e}").into());
            }
        }
        snowmappy_jobs::remove(&folder, &id)
    })
    .await
}

/// Open the file manager on a run's output.
#[tauri::command]
fn show_in_folder(app: AppHandle, path: String) -> Answer<()> {
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// What a result holds: grid, days, settings, the colour scale, the gap counters. It may still
/// be growing; `written` says how many days are there.
#[tauri::command]
async fn open_store(path: String) -> Answer<Value> {
    work(move || Store::open(Path::new(&path))?.info()).await
}

/// A result and its days from `first` to `last`, both dates included. The window asks for days by
/// date: a result that has taken another's place since it was opened refuses those it does not hold.
fn days_of(path: &str, first: &str, last: &str) -> Res<(Store, Range<usize>)> {
    let store = Store::open(Path::new(path))?;
    let days = store.step_of(first)?..store.step_of(last)? + 1;
    Ok((store, days))
}

/// One day of a result as a PNG that fits `map_bounds` of `open_store` on a Web Mercator map.
/// Raw bytes, not JSON. With `snow`, the snow fraction of each pixel instead of its value.
#[tauri::command]
async fn render_day(path: String, date: String, snow: Option<Value>) -> Answer<tauri::ipc::Response> {
    work(move || {
        let (store, days) = days_of(&path, &date, &date)?;
        Ok(tauri::ipc::Response::new(store.picture(days.start, 2048, snow.as_ref().map(Snow::from_json).transpose()?)?.png()?))
    })
    .await
}

/// The date of the snowiest day of a store of fractional snow cover: the one with the largest area
/// under snow, the first of them when several are as large; none when no snow was seen.
#[tauri::command]
async fn snowiest_day(path: String) -> Answer<Option<Value>> {
    work(move || {
        let store = Store::open(Path::new(&path))?;
        // a store of fractional snow cover is read by its own values, whatever the threshold
        let months = store.monthly(0..store.days().1, Snow::from_json(&json!({"threshold": 0.4}))?)?;
        let area = |day: &Value| day["under_snow_km2"].as_f64().unwrap_or(0.0);
        Ok(months.iter().rev().map(|month| &month["snowiest_day"]).filter(|day| area(day) > 0.0).max_by(|a, b| area(a).total_cmp(&area(b))).map(|day| day["date"].clone()))
    })
    .await
}

/// A result and its region day by day, for one way of reading snow (`Snow::from_json`). It reads
/// every saved value, so the last answer is kept: the picture of the snow days comes from the same
/// reading. A result is known by its place, its days and when its `zarr.json` was written, as
/// another run may have replaced it.
fn region(path: &str, snow: &Value) -> Res<(Store, Arc<Region>)> {
    type Known = (String, Option<SystemTime>, usize, Snow);
    static KEPT: Mutex<Option<(Known, Arc<Region>)>> = Mutex::new(None);
    let snow = Snow::from_json(snow)?;
    // held while reading: a second asker of the same thing waits for the first reading
    let mut kept = KEPT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    // looked at before it is opened: replaced in between, it is read again the next time
    let written = fs::metadata(Path::new(path).join("zarr.json")).and_then(|file| file.modified()).ok();
    let store = Store::open(Path::new(path))?;
    let known = (path.to_owned(), written, store.days().1, snow);
    if let Some((_, region)) = kept.as_ref().filter(|(last, _)| *last == known) {
        return Ok((store, region.clone()));
    }
    let region = Arc::new(store.region(snow)?);
    *kept = Some((known, region.clone()));
    Ok((store, region))
}

/// Per saved day: the mean value, the area that holds a value and the area under snow (km2).
#[tauri::command]
async fn region_series(path: String, snow: Value) -> Answer<Value> {
    work(move || Ok(region(&path, &snow)?.1.series())).await
}

/// The share of its days each pixel spent under snow, as a PNG like `render_day`.
#[tauri::command]
async fn render_snow_days(path: String, snow: Value) -> Answer<tauri::ipc::Response> {
    work(move || {
        let (store, region) = region(&path, &snow)?;
        Ok(tauri::ipc::Response::new(store.snow_days(&region, 2048).png()?))
    })
    .await
}

/// The series of the pixel at a position. Resolved here from the coordinates, never from a picture.
#[tauri::command]
async fn pixel_at(path: String, lon: f64, lat: f64) -> Answer<Value> {
    work(move || Store::open(Path::new(&path))?.pixel(lon, lat)).await
}

/// Where to save a file, chosen in the system's dialog; nothing if the dialog was closed.
#[tauri::command]
async fn pick_save(app: AppHandle, title: String, name: String, kind: String, extension: String) -> Option<String> {
    let file = app.dialog().file().set_title(title).set_file_name(name).add_filter(kind, &[extension.as_str()]).blocking_save_file()?;
    Some(file.into_path().ok()?.to_string_lossy().into_owned())
}

/// The days from `first` to `last` of a result (`days_of`) as one GeoTIFF, a band per day, for GIS programs.
#[tauri::command]
async fn save_geotiff(path: String, first: String, last: String, out: String, snow: Option<Value>) -> Answer<Value> {
    save(move || {
        let (store, days) = days_of(&path, &first, &last)?;
        store.geotiff(days, Path::new(&out), snow.as_ref().map(Snow::from_json).transpose()?)
    })
    .await
}

/// The same days as one NetCDF file, for Python, R, Panoply, CDO.
#[tauri::command]
async fn save_netcdf(path: String, first: String, last: String, out: String, snow: Option<Value>) -> Answer<Value> {
    save(move || {
        let (store, days) = days_of(&path, &first, &last)?;
        store.netcdf(days, Path::new(&out), snow.as_ref().map(Snow::from_json).transpose()?)
    })
    .await
}

/// The region day by day as a CSV file with the `columns` asked for (the reading kept by
/// `region` when there is one); with `comma`, its numbers have decimal commas.
#[tauri::command]
async fn save_region_csv(path: String, snow: Value, columns: Vec<String>, comma: bool, out: String) -> Answer<Value> {
    save(move || {
        let (store, region) = region(&path, &snow)?;
        store.region_csv(&region, &columns, comma, Path::new(&out))
    })
    .await
}

/// Fractional snow cover as a Zarr store of its own. Saved from the result of the run `job`
/// (`path` is then not read), it grows with that run if the run is kept up to date; refused
/// while the run adds days (`snowmappy_jobs::fsc::save`).
#[tauri::command]
async fn save_fsc_zarr(path: String, snow: Value, out: String, job: Option<String>) -> Answer<Value> {
    save(move || match job {
        Some(id) => snowmappy_jobs::fsc::save(&jobs()?, &id, &snow, Path::new(&out)),
        None => Store::open(Path::new(&path))?.fsc_zarr(Snow::from_json(&snow)?, Path::new(&out)),
    })
    .await
}

/// The legal texts shown in the app (app/legal): every link written in them may be opened.
const LEGAL: [&str; 4] = [include_str!("../../legal/privacy.md"), include_str!("../../legal/terms.md"), include_str!("../../legal/data.md"), include_str!("../../legal/about.json")];
/// The other pages the window may open: the steps of setting up Earth Engine, the downloads of SnowMapPy.
const PAGES: [&str; 4] = ["https://console.cloud.google.com/earth-engine/configuration", "https://console.cloud.google.com/auth/overview/personal", "https://myaccount.google.com/permissions", "https://github.com/Hbechri/snowmappy-desktop/releases/latest"];

/// One of the pages above, one the legal texts name, or the guide on the website.
fn known(url: &str) -> bool {
    let guide = url.strip_suffix("guide/").is_some_and(|site| !site.is_empty() && LEGAL[3].contains(&format!("\"website\": \"{site}\"")));
    guide || PAGES.contains(&url) || LEGAL.iter().any(|text| text.contains(&format!("]({url})")))
}

/// Open a web page in the system browser: only a known one, never an address from elsewhere.
#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Answer<()> {
    if !known(&url) {
        return Err(format!("{url} is not a page SnowMapPy opens"));
    }
    app.opener().open_url(&url, None::<&str>).map_err(|e| e.to_string())
}

/// Open the licences of the open-source software inside SnowMapPy, installed beside it.
#[tauri::command]
fn open_notices(app: AppHandle) -> Answer<()> {
    let path = app.path().resource_dir().map_err(|e| e.to_string())?.join("THIRD-PARTY-NOTICES.txt");
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// The memory of this computer in MB, for the gauge of a run's memory; none where it is not known.
#[tauri::command]
fn computer_memory_mb() -> Option<u64> {
    #[cfg(windows)]
    {
        #[repr(C)]
        struct Status {
            length: u32,
            load: u32,
            total: u64,
            rest: [u64; 6],
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GlobalMemoryStatusEx(status: *mut Status) -> i32;
        }
        let mut status = Status { length: std::mem::size_of::<Status>() as u32, load: 0, total: 0, rest: [0; 6] };
        // SAFETY: a MEMORYSTATUSEX of the size it states, which the call fills in
        (unsafe { GlobalMemoryStatusEx(&mut status) } != 0).then_some(status.total >> 20)
    }
    #[cfg(not(windows))]
    None
}

/// The series of the pixel at a position as a CSV file; with `snow`, its snow fraction beside it.
#[tauri::command]
async fn save_pixel_csv(path: String, lon: f64, lat: f64, snow: Option<Value>, comma: bool, out: String) -> Answer<Value> {
    save(move || Store::open(Path::new(&path))?.pixel_csv(lon, lat, snow.as_ref().map(Snow::from_json).transpose()?, comma, Path::new(&out))).await
}

/// The folder where runs are recorded (one folder per run).
#[tauri::command]
fn jobs_folder() -> Answer<String> {
    jobs().map(|f| f.to_string_lossy().into_owned()).map_err(|e| e.to_string())
}

/// The MCP server, the program an AI assistant starts to use SnowMapPy: it is installed next
/// to this one. Its path, whether it is there, and which of the `folders` listed for it are not.
#[tauri::command]
async fn assistant_server(folders: Vec<PathBuf>) -> Answer<Value> {
    work(move || {
        let server = std::env::current_exe()?.with_file_name(format!("snowmappy-mcp{}", std::env::consts::EXE_SUFFIX));
        let gone: Vec<&PathBuf> = folders.iter().filter(|folder| !folder.is_dir()).collect();
        Ok(json!({"path": server, "found": server.is_file(), "gone": gone}))
    })
    .await
}

/// The runs kept up to date whose updates are on and not finished (`follow.active`).
fn active(runs: &[Value]) -> Vec<String> {
    runs.iter().filter(|r| r["follow"]["active"] == true).filter_map(|r| r["id"].as_str().map(str::to_owned)).collect()
}

/// "1 run", "2 runs".
fn runs(n: usize) -> String {
    format!("{n} run{}", if n == 1 { "" } else { "s" })
}

/// "12 Dec 2026" from an ISO date, as the window writes days.
fn day(iso: &str) -> String {
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    match iso.split('-').map(|part| part.parse::<usize>().unwrap_or(0)).collect::<Vec<_>>()[..] {
        [y, m @ 1..=12, d] => format!("{d} {} {y}", MONTHS[m - 1]),
        _ => iso.to_owned(),
    }
}

/// Bring the window to the front; when it was closed, it is built anew at `page`. After a crash or an
/// update, the browser of the window before takes a moment to end and lets no other one open its data
/// meanwhile: the window is then tried again, out of sight, twenty times. Not when the folder of its
/// data cannot be made (0x8000FFFF): Edge has just shown a message of its own, as it would each time.
fn show(app: &AppHandle, page: &str) {
    let mut config = app.config().app.windows[0].clone();
    config.url = WebviewUrl::App(page.into());
    for tries in 0.. {
        if let Some(window) = app.get_webview_window("main") {
            let _ = (window.unminimize(), window.show(), window.set_focus());
            return;
        }
        match WebviewWindowBuilder::from_config(app, &config).and_then(|window| window.build()) {
            Ok(_) if tries == 0 => return,
            Ok(_) => continue,
            Err(_) if tauri::webview_version().is_err() => return, // Tauri has just said that Windows lacks it
            Err(e) if tries == 20 || e.to_string().contains("0x8000FFFF") => return no_window(&e.to_string()),
            Err(_) => config.visible = false,
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Say, without a window, that there is none: else a start that fails looks like nothing at all.
#[cfg(windows)]
fn no_window(why: &str) {
    use windows::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MessageBoxW};
    use windows::core::HSTRING;
    let text = format!("SnowMapPy could not open its window. Restart the computer, then open SnowMapPy again. Your runs and results are safe.\n\nDetails: {why}");
    // SAFETY: both texts live until the message is closed
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from("SnowMapPy"), MB_ICONERROR) };
}

#[cfg(not(windows))]
fn no_window(why: &str) {
    eprintln!("the window could not open: {why}");
}

/// A Windows notification, silent, under the name of the installed SnowMapPy; clicked while it
/// is on screen, it opens the window at `page`. A copy that is not installed may show none.
#[cfg(windows)]
fn toast(app: &AppHandle, lines: &[&str], page: &'static str) {
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    use windows::core::HSTRING;
    let text: String = lines.iter().map(|line| format!("<text>{}</text>", line.replace('&', "&amp;").replace('<', "&lt;"))).collect();
    let shown = || -> windows::core::Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(format!(r#"<toast><visual><binding template="ToastGeneric">{text}</binding></visual><audio silent="true"/></toast>"#)))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        let app = app.clone();
        toast.Activated(&TypedEventHandler::new(move |_, _| {
            show(&app, page);
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("org.snowmappy.desktop"))?.Show(&toast)
    };
    let _ = shown();
}

#[cfg(not(windows))]
fn toast(_: &AppHandle, _: &[&str], _: &'static str) {}

/// Start with Windows while a run is kept up to date (`on`): the Run value `SnowMapPy`; when none
/// is, the value goes (there may be none). Never for a copy with a jobs folder of its own
/// (`SNOWMAPPY_JOBS`: tests, development).
#[cfg(windows)]
fn start_with_windows(on: bool) {
    use std::os::windows::process::CommandExt;
    const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let (Some(value), None) = (autostart(), std::env::var_os("SNOWMAPPY_JOBS")) else { return };
    let args: &[&str] = if on { &["add", RUN, "/v", "SnowMapPy", "/t", "REG_SZ", "/d", &value, "/f"] } else { &["delete", RUN, "/v", "SnowMapPy", "/f"] };
    let _ = std::process::Command::new("reg").args(args).creation_flags(0x0800_0000).output(); // no console window
}

#[cfg(not(windows))]
fn start_with_windows(_: bool) {}

/// Tell about new days once the runs kept up to date are done updating: one notice for the
/// runs that got days beyond the counts in the jobs folder's `notified` (made with the counts of
/// now, telling nothing, when it is missing): in the window's popup, which counts its seconds only
/// while the window is looked at, and as a Windows notification when the window is not in front.
/// And once, as a Windows notification, that the sign-in has ended while runs wait for it
/// (`notified.signin`, gone once they no longer wait).
fn tell(app: &AppHandle, folder: &Path, all: &[Value]) {
    let path = folder.join("notified");
    let follows: Vec<&Value> = all.iter().filter(|r| r["follow"].is_object()).collect();
    let id = |r: &Value| r["id"].as_str().unwrap_or_default().to_owned();
    let Some(mut notified) = fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(Value::is_object) else {
        let now: serde_json::Map<String, Value> = follows.iter().map(|r| (id(r), r["follow"]["updates"].clone())).collect();
        let _ = fs::write(&path, Value::Object(now).to_string());
        return;
    };
    if follows.iter().any(|r| ["queued", "computing"].contains(&r["state"].as_str().unwrap_or(""))) {
        return;
    }
    let before = notified.clone();
    let grown: Vec<(&Value, u64)> = (follows.iter())
        .map(|r| (*r, r["follow"]["updates"].as_u64().unwrap_or(0).saturating_sub(notified[id(r)].as_u64().unwrap_or(0))))
        .filter(|(_, new)| *new > 0)
        .collect();
    let lines = if grown.is_empty() { Vec::new() } else { snowmappy_jobs::updates(folder).unwrap_or_default() };
    // per run: its new days, and the last of them (the lines come newest first)
    let news: Vec<Value> = (grown.iter())
        .map(|&(r, new)| {
            let mine: Vec<&Value> = lines.iter().filter(|l| l["id"] == r["id"]).take(new as usize).collect();
            json!({"id": r["id"], "name": r["request"]["name"], "days": mine.iter().filter_map(|l| l["days"].as_i64()).sum::<i64>(), "last": mine.first().map(|l| &l["last"])})
        })
        .collect();
    for r in &follows {
        notified[id(r)] = r["follow"]["updates"].clone();
    }
    let front = || app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false) && !w.is_minimized().unwrap_or(true));
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    if !news.is_empty() {
        let _ = app.emit("notice", json!({"runs": news}));
    }
    match &news[..] {
        [] => {}
        _ if front() => {}
        [one] => {
            let days = one["days"].as_i64().unwrap_or(0);
            let line = format!("{}: {days} new day{}, to {}", text(&one["name"]), if days == 1 { "" } else { "s" }, day(&text(&one["last"])));
            toast(app, &[&line], "index.html#notifications");
        }
        _ => {
            let names: Vec<String> = news.iter().map(|n| text(&n["name"])).collect();
            toast(app, &[&format!("New days in {}", runs(news.len())), &names.join(", ")], "index.html#notifications");
        }
    }
    let waiting = all.iter().filter(|r| r["follow"]["active"] == true && r["follow"]["checked"]["error"]["kind"] == "signin").count();
    if waiting == 0 {
        notified.as_object_mut().map(|n| n.remove("signin"));
    } else if notified["signin"] != true {
        notified["signin"] = json!(true);
        let lines = [&format!("Sign in to keep {} up to date", runs(waiting)), "The Google sign-in has ended. New days are added once you sign in again."];
        toast(app, &lines, "index.html#notifications");
    }
    if notified != before {
        let _ = fs::write(&path, notified.to_string());
    }
}

/// Every half second: tell the window whenever a run changes, whoever started it (the `jobs`
/// event, when the list differs from what was sent last); bring the window when another start
/// of SnowMapPy asks for it (`show`); start with Windows and show the icon by the clock while runs
/// are kept up to date, and quit once none is and the window is closed; tell about new days.
fn watch(app: AppHandle) {
    let (mut sent, mut kept) = (None, None);
    keep_on(Duration::from_millis(500), || {
        if let Ok(folder) = jobs() {
            if fs::remove_file(folder.join("show")).is_ok() {
                show(&app, "index.html");
            }
            if let Ok(now) = snowmappy_jobs::list(&folder) {
                let active = active(&now);
                // told before a possible exit below, so the last update of a run is not lost
                tell(&app, &folder, &now);
                if kept.as_ref() != Some(&active) {
                    start_with_windows(!active.is_empty());
                    if let Some(tray) = app.tray_by_id("main") {
                        let _ = (tray.set_tooltip(Some(format!("SnowMapPy: {} kept up to date", runs(active.len())))), tray.set_visible(!active.is_empty()));
                    }
                    if active.is_empty() && app.get_webview_window("main").is_none() {
                        app.exit(0);
                    }
                    kept = Some(active);
                }
                if sent.as_ref() != Some(&now) {
                    let _ = app.emit("jobs", utc(Value::Array(now.clone())));
                    sent = Some(now);
                }
            }
        }
    });
}

static NUDGE: OnceLock<mpsc::Sender<()>> = OnceLock::new();

/// Look for new days now: Check now, a sign-in. (A run's updates switched on are looked at by
/// `snowmappy_jobs::resume` itself.)
fn nudge() {
    if let Some(scheduler) = NUDGE.get() {
        let _ = scheduler.send(());
    }
}

/// Whether a run kept up to date is due for a check, on the wall clock, so that time asleep
/// counts: never while it adds days (queued or computing); 30 minutes after its last check when
/// that found no connection or no sign-in, or when the run was interrupted or cancelled; else 6
/// hours after it; at once when it was never checked.
fn due(run: &Value) -> bool {
    let (checked, state) = (&run["follow"]["checked"], run["state"].as_str());
    let since = |at: &Value| at.as_i64().map_or(i64::MAX, |at| time::now() - at);
    let short = matches!(state, Some("interrupted" | "cancelled")) || matches!(checked["error"]["kind"].as_str(), Some("offline" | "signin"));
    run["follow"]["active"] == true && !matches!(state, Some("queued" | "computing")) && since(&checked["at"]).min(since(&checked["error"]["at"])) >= if short { 30 * 60 } else { 6 * 3600 }
}

/// Look for new days for the runs kept up to date: every minute, when one is `due`; `nudge`
/// checks at once. One check looks at every run.
fn schedule(nudged: mpsc::Receiver<()>) {
    // the pause of a pass is its wait for a nudge
    keep_on(Duration::ZERO, || {
        let asked = nudged.recv_timeout(Duration::from_secs(60)).is_ok();
        while nudged.try_recv().is_ok() {}
        let Ok(folder) = jobs() else { return };
        if asked || snowmappy_jobs::list(&folder).unwrap_or_default().iter().any(due) {
            let _ = me().and_then(|worker| snowmappy_jobs::check(&folder, &worker.0, None));
        }
    });
}

/// The icon by the clock, shown by `watch` while a run is kept up to date: open the window, look
/// for new days now, quit. A click opens the window.
fn tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(app, &[&item("open", "Open SnowMapPy")?, &item("check", "Check for new days now")?, &item("quit", "Quit SnowMapPy")?])?;
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().ok_or("no icon")?.clone())
        .tooltip("SnowMapPy")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app, "index.html"),
            "check" => nudge(),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle(), "index.html");
            }
        })
        .build(app)?
        .set_visible(false)?;
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // started with Windows: read here, as the job command line would refuse it
    let background = args == ["--background"];
    if !args.is_empty() && !background {
        return match snowmappy_jobs::cli(&args) {
            Ok(answer) => {
                println!("{answer}");
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("{e}");
                ExitCode::FAILURE
            }
        };
    }
    match app(background) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("the window could not start: {e}");
            if !background {
                let folder = snowmappy_jobs::default_folder().unwrap_or_default();
                no_window(&format!("{e}\nFolder of the runs: {}", folder.display()));
            }
            ExitCode::FAILURE
        }
    }
}

/// The window, and the icon by the clock; started with Windows (`background`), the icon alone,
/// and only while a run is kept up to date.
fn app(background: bool) -> Res<()> {
    let folder = jobs()?;
    if background && active(&snowmappy_jobs::list(&folder)?).is_empty() {
        start_with_windows(false);
        return Ok(());
    }
    // one SnowMapPy per jobs folder: another start asks this one for its window, and ends
    let lock = File::options().write(true).create(true).truncate(false).open(folder.join("window.lock"))?;
    if lock.try_lock().is_err() {
        if !background {
            File::create(folder.join("show"))?;
        }
        return Ok(());
    }
    // one left by a start while the copy before this one was ending
    let _ = fs::remove_file(folder.join("show"));
    let (nudge, nudged) = mpsc::channel();
    let _ = NUDGE.set(nudge);
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            if !background {
                show(app.handle(), "index.html");
            }
            tray(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || watch(handle));
            let handle = app.handle().clone();
            std::thread::spawn(move || update::watch(handle));
            std::thread::spawn(move || schedule(nudged));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_folder, pick_result, pick_shapefile, read_region, ee_account, ee_sign_in, ee_cancel_sign_in, ee_sign_out, ee_set_project, ee_use_client, start_job, cancel_job, resume_job, list_jobs, delete_job, show_in_folder,
            open_store, render_day, snowiest_day, region_series, render_snow_days, pixel_at, assistant_server, jobs_folder, pick_save, save_geotiff, save_pixel_csv,
            save_netcdf, save_region_csv, save_fsc_zarr, computer_memory_mb, open_link, open_notices, set_follow, mark_seen, list_updates, check_now, autostart,
            update::version_found, update::look_for_version, update::install_version
        ])
        .build(tauri::generate_context!())?;
    app.run(move |app, event| {
        let RunEvent::ExitRequested { code, api, .. } = event else { return };
        // the window closed: SnowMapPy stays by the clock while a run is kept up to date, and says
        // so the first time (`tray-noticed`); else it quits, once a file being saved is whole
        if code.is_none() && !active(&snowmappy_jobs::list(&folder).unwrap_or_default()).is_empty() {
            api.prevent_exit();
            if File::create_new(folder.join("tray-noticed")).is_ok() {
                toast(app, &["SnowMapPy is still running", "It checks for new days of the runs kept up to date. To quit it, right-click its icon by the clock."], "index.html");
            }
        } else if SAVING.try_write().is_err() {
            api.prevent_exit();
            let app = app.clone();
            std::thread::spawn(move || {
                drop(SAVING.write());
                // unless it was opened again meanwhile
                if code.is_some() || app.get_webview_window("main").is_none() {
                    app.exit(0);
                }
            });
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every address written in the screens opens; no other does.
    #[test]
    fn links_of_the_screens() {
        let screens = [include_str!("../../src/Account.tsx"), include_str!("../../src/Settings.tsx"), include_str!("../../src/api.ts")];
        let written: Vec<&str> = screens.iter().flat_map(|text| text.split('"')).filter(|part| part.starts_with("https://")).collect();
        assert!(written.len() >= 5, "{written:?}");
        for url in written {
            assert!(known(url), "{url}");
        }
        let about: Value = serde_json::from_str(LEGAL[3]).unwrap();
        assert!(known(&format!("{}guide/", about["website"].as_str().unwrap())));
        for url in ["guide/", "https://example.com/", "https://example.com/guide/", ""] {
            assert!(!known(url), "{url}");
        }
    }

    /// A command that panics gives the window an answer, and a pass that panics is followed by the next.
    #[test]
    fn a_panic_ends_only_its_own_work() {
        let told = tauri::async_runtime::block_on(work(|| -> Res<()> { panic!("made up for this test") }));
        assert!(told.unwrap_err().starts_with("an unexpected error"));
        let (seen, passes) = mpsc::channel();
        std::thread::spawn(move || {
            let mut pass = 0;
            keep_on(Duration::from_millis(1), || {
                pass += 1;
                assert!(pass > 1, "made up for this test");
                let _ = seen.send(pass);
                std::thread::park();
            })
        });
        assert_eq!(passes.recv_timeout(Duration::from_secs(20)), Ok(2));
    }

    #[test]
    fn the_result_meant_by_a_folder() {
        let root = std::env::temp_dir().join(format!("snowapp-{}", std::process::id()));
        let store = root.join("one").join("basin.ZARR");
        let day = store.join("NDSI_Snow_Cover").join("c");
        for folder in [&day, &root.join("two").join("a.zarr"), &root.join("two").join("b.zarr")] {
            fs::create_dir_all(folder).unwrap();
        }
        for (chosen, meant) in [(&store, &store), (&root.join("one"), &store), (&day, &store), (&root.join("two"), &root.join("two")), (&root.join("absent"), &root.join("absent"))] {
            assert_eq!(&result_of(chosen.clone()), meant);
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn due_rules() {
        let run = |state: &str, checked: Value| json!({"state": state, "follow": {"active": true, "checked": checked}});
        let ago = |minutes: i64| time::now() - minutes * 60;
        assert!(due(&run("done", Value::Null)), "never checked");
        assert!(!due(&run("done", json!({"at": ago(359)}))) && due(&run("done", json!({"at": ago(360)}))), "6 h after a check");
        for kind in ["offline", "signin"] {
            let failed = |minutes| run("done", json!({"at": ago(600), "error": {"kind": kind, "message": "", "at": ago(minutes)}}));
            assert!(!due(&failed(29)) && due(&failed(30)), "30 min after {kind}");
        }
        assert!(!due(&run("computing", Value::Null)) && !due(&run("queued", Value::Null)), "skipped while adding days");
        assert!(!due(&run("interrupted", json!({"at": ago(29)}))) && due(&run("interrupted", json!({"at": ago(30)}))), "interrupted, 30 min after a check");
        assert!(!due(&json!({"state": "done", "follow": {"active": false}})), "updates off or finished");
    }
}
