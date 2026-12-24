// Drive the real app window (not the stand-in backend) through WebView2's debugging port.
//
//   node checks/app_check.mjs [--long synth256_480] [--app PROGRAM] [--keep]        (Windows; Node 22 or later)
//
// Starts the app (the shipping build, target/app/snowmappy-app.exe, or --app) with its own jobs folder, then, inside the window:
// the first screen (home) renders with the bundled font and no console error; a run started through
// the same command the Start button uses appears in the list by itself (the `jobs` event);
// its page shows progress that moves; Cancel stops it and the page offers Resume; Resume takes
// it to Done, with its time on a stopwatch and its memory on a gauge. Then the result: its last
// day is drawn on the map, the pixel with the highest mean is charted without a click, the day
// slider draws another day, and a pixel given by longitude and latitude gets its chart, with
// the same values as the backend reads for that place. Days, a pixel and the region are saved
// as GeoTIFF, NetCDF and CSV through the commands the save buttons call (the place to save in
// comes from the system's dialog, so it is given here). Last, the "Connect an AI assistant" screen: the program it
// names is there and answers an assistant's first message, and the screen waits for a folder
// (choosing one, and so the entry and its Copy button, needs the system's dialog). Then Settings:
// the privacy policy opens in its drawer, and the backend refuses to open an address it does not know.
// Last, the run: "Edit and run again" opens New run with its settings, and Delete takes it off the
// list while its result stays on disk.
// Runs kept up to date: the region CSV takes the columns ticked, its Save button
// where GeoTIFF and NetCDF have theirs, and fractional snow cover is saved as Zarr. A run kept up
// to date on a copy of a fixture cut to its first days, then grown, gets its new days at "Check
// now", with its store of fractional snow cover; they are told once (popup, red dot, the bell's
// count, Home, the notifications page) and seen once the run is opened. Closing the window keeps
// SnowMapPy by the clock; a second start of it shows that window and ends, as does one started
// with Windows; `autostart` gives the Run value, and the real one is left as it was. Once no run
// is kept up to date (switched off from the command line) and the window is closed, SnowMapPy quits,
// but not before a file it is saving is whole. Started while another browser still holds its
// window's data, as after a crash, it opens once that one has ended; where it cannot make the
// folder of its runs, it says so. A run filled in and not started waits in New run while other
// pages are looked at, and the page of a run whose update ends reads everything again.
// Screenshots of the real window go to checks/results/app-*.png.
// The folder dialogs are the system's own and are not driven: the run is started by calling
// the backend command directly. Windows notifications are not seen from here (checked by hand).
// Exit 0 only if every step passes.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises"; // rmSync gives up at once on a file still held
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const checks = dirname(fileURLToPath(import.meta.url));
const arg = (flag, fallback) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : fallback);
const fixture = join(checks, "fixtures", arg("--long", "synth256_480"));
const tmp = mkdtempSync(join(tmpdir(), "snowapp-"));
const port = 9333;
const results = [];
const step = (name, ok, note = "") => {
  results.push(ok);
  console.log(`${name}: ${ok ? "PASS" : "FAIL"}${note ? ` (${note})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the Run value that starts SnowMapPy with Windows: a copy with its own jobs folder never touches it
const RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const runValue = () => ((r) => `${r.status} ${r.stdout}`)(spawnSync("reg", ["query", RUN, "/v", "SnowMapPy"], { encoding: "latin1" }));
const runBefore = runValue();
const program = resolve(arg("--app", join(checks, "../target/app/snowmappy-app.exe")));
// its own browser profile, so that a copy of the app already open (which would share its browser process, and ignore the port) does not matter
const env = { ...process.env, SNOWMAPPY_JOBS: join(tmp, "jobs"), WEBVIEW2_USER_DATA_FOLDER: join(tmp, "webview"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
const app = spawn(program, [], { env, stdio: "ignore" });
let reopened, holder; // the app again, and a copy that holds the data of its window, at the end

let socket, nextId = 0;
const waiting = new Map();
const errors = [];
const asked = []; // the backend commands the window called, and when
const send = (method, params = {}) =>
  new Promise((done, fail) => {
    waiting.set(++nextId, { done, fail });
    socket.send(JSON.stringify({ id: nextId, method, params }));
  });
/** Evaluate an expression in the window; promises are awaited. */
const page = async (expression) => {
  const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
  return answer.result.value;
};
const until = async (expression, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await page(expression);
    if (value) return value;
  }
  return null;
};
const shot = async (name) => {
  await new Promise((settled) => setTimeout(settled, 1200)); // numbers and pages finish moving
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  mkdirSync(join(checks, "results"), { recursive: true });
  writeFileSync(join(checks, "results", `app-${name}.png`), Buffer.from(data, "base64"));
};
const click = (label) => page(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
/** A backend command, as the window calls it; `refusal` gives the reason it failed, or "". */
const invoke = (command, args = {}) => page(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);
const refusal = (command, args) => page(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(() => "", (e) => String(e))`);
/** The window's pages on the debugging port: none while it is closed. */
const pages = (at = port) => fetch(`http://127.0.0.1:${at}/json`).then((r) => r.json()).then((all) => all.filter((p) => p.type === "page" && /tauri/.test(p.url)), () => []);
let chosen; // the folder that answers the system's dialog in `openFolder`
/** Open a result from its folder: the system's dialog cannot be driven, so its question is answered here. */
const openFolder = async (path) => {
  chosen = path;
  await send("Fetch.enable", { patterns: [{ urlPattern: "http://ipc.localhost/pick_result*" }] });
  await click("Open a result");
  await until(`document.querySelector(".page-head .path")?.textContent === ${JSON.stringify(path)}`, 10);
  await send("Fetch.disable");
};
/** Drive the window: wait for its page, then listen to its errors. */
const connect = async () => {
  let target;
  for (const end = Date.now() + 30_000; Date.now() < end && !target; await sleep(300)) target = (await pages())[0];
  if (!target) throw new Error("the window did not open (no page on the debugging port)");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((open, fail) => ((socket.onopen = open), (socket.onerror = fail)));
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") errors.push(message.params.entry.text);
    if (message.method === "Network.requestWillBeSent") asked.push([message.params.request.url.split("/").pop(), message.params.wallTime * 1000]);
    if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Tauri-Response", "Tauri-Response": "ok", "Content-Type": "application/json" };
      if (request.method !== "POST") send("Fetch.continueRequest", { requestId });
      else send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })), body: Buffer.from(JSON.stringify(chosen)).toString("base64") });
    }
    const call = waiting.get(message.id);
    if (call) (waiting.delete(message.id), message.error ? call.fail(new Error(message.error.message)) : call.done(message.result));
  };
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  await send("Network.enable");
  // the debugging port names the page before it is there: a reload then would cancel its loading for good
  for (const end = Date.now() + 15_000; Date.now() < end && !(await page(`location.host === "tauri.localhost" && document.readyState === "complete"`).catch(() => false)); ) await sleep(100);
};

try {
  await connect();
  await send("Page.reload"); // so that errors of the first load are seen too

  const first = await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps" && document.fonts.ready.then(() => document.fonts.check('16px "Reddit Sans"'))`, 15);
  const empty = await until(`document.querySelector(".rail .note")?.textContent ?? ""`, 5);
  const guide = await until(`/Make your first snow map/.test(document.querySelector("main")?.textContent ?? "")`, 5);
  await shot("home");
  step("first screen", !!first && /No runs yet/.test(empty ?? "") && !!guide, first ? "bundled font loaded, empty list explained, first steps shown" : "no heading or no font");
  await click("New run");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "New run"`, 5);
  await shot("new-run");

  // the smallest window: nothing lies over the buttons beside the form, and the page does not scroll sideways
  await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 520, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  const reached = await page(`[...document.querySelectorAll(".summary button")].map((b) => {
    b.scrollIntoView({ block: "center" });
    const box = b.getBoundingClientRect();
    return [0.1, 0.5, 0.9].every((x) => [0.2, 0.5, 0.8].every((y) => b.contains(document.elementFromPoint(box.left + x * box.width, box.top + y * box.height))));
  })`);
  const sideways = await page(`[document.querySelector("main"), document.querySelector(".rail")].map((e) => e.scrollWidth - e.clientWidth).join()`);
  await shot("smallest");
  await send("Emulation.clearDeviceMetricsOverride");
  step("in the smallest window the buttons beside the form can be pressed, and nothing scrolls sideways", reached.length > 0 && reached.every(Boolean) && sideways === "0,0", `${reached.length} buttons, ${sideways} px too wide`);

  // a run filled in and not started is still there after a look at another page, until it is cleared
  const nameField = `[...document.querySelectorAll("form label")].find((l) => l.textContent.startsWith("Name"))?.querySelector("input[type=text]")`;
  await page(`(() => { const field = ${nameField}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "not_started"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await click("Home");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps"`, 5);
  await click("New run");
  const kept = await until(`${nameField}?.value === "not_started"`, 5);
  await click("Clear the form");
  const cleared = await until(`${nameField}?.value === ""`, 5);
  step("a run filled in and not started is kept, until it is cleared", !!kept && !!cleared);

  const request = { from_cached: fixture, out_dir: join(tmp, "out"), name: "app_check", method: "nearest", spatial: "elevation_mean", dtype: "float16", threads: 1, overwrite: false };
  // Earth Engine: the account is read (nothing secret comes back), and the form says what is missing
  const account = await page(`window.__TAURI_INTERNALS__.invoke("ee_account")`);
  const told = account?.signed_in && account.project ? true : await until(`/Sign in|Choose a project/.test(document.querySelector("form .notice")?.textContent ?? "")`, 5);
  step("Earth Engine account", typeof account?.configured === "boolean" && typeof account.signed_in === "boolean" && !!told,
    `${account?.configured ? "sign-in client built in" : "no sign-in client in this build"}, ${account?.signed_in ? "signed in" : "not signed in"}`);
  const id = await page(`window.__TAURI_INTERNALS__.invoke("start_job", { request: ${JSON.stringify(request)} })`);
  const listed = await until(`[...document.querySelectorAll(".runs b")].some((b) => b.textContent === "app_check")`, 10);
  step("a started run appears by itself", !!listed, `id ${id}`);

  await page(`[...document.querySelectorAll(".runs button")].find((b) => b.textContent.includes("app_check")).click()`);
  const saved = () => page(`Number(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") ?? -1)`);
  await until(`Number(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")) > 0`, 60);
  const before = await saved();
  await shot("running");
  const moved = await until(`Number(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")) > ${before}`, 30);
  step("progress moves on the run page", before > 0 && !!moved, `${before} days saved, then ${await saved()}`);

  await click("Cancel run");
  const cancelled = await until(`/^Cancelled/.test(document.querySelector(".state")?.textContent ?? "")`, 30);
  await shot("cancelled");
  const part = await saved();
  step("Cancel stops the run and keeps what is saved", !!cancelled && part > 0 && (await page(`!![...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Resume run")`)), `${part} days kept`);

  await click("Resume run");
  const done = await until(`document.querySelector(".state")?.textContent === "Done"`, 300);
  await shot("done");
  const total = await page(`Number(document.querySelector('[role="progressbar"]').getAttribute("aria-valuemax"))`);
  step("Resume takes it to Done", !!done && (await saved()) === total, `${total} days`);
  const memory = await page(`window.__TAURI_INTERNALS__.invoke("computer_memory_mb")`);
  const watch = await page(`document.querySelector(".meter .reading")?.textContent ?? ""`);
  const gauge = await page(`document.querySelector("svg.gauge")?.getAttribute("aria-label") ?? ""`);
  step("the time is on a stopwatch and the memory on a gauge", /^\d\dh\d\dmin\d\ds$/.test(watch) && memory > 0 && / of \d/.test(gauge), `${watch}, ${gauge}, this computer ${memory} MB`);

  // the result on the map, opened on its snowiest day
  const shown = (day) => until(`document.querySelector(".map")?.getAttribute("data-shown") === "${day}" && !!document.querySelector(".map canvas")`, 60);
  const type = (selector, value) =>
    page(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(String(value))}); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  // the region read at the threshold the page uses: the one recommended for where it lies, until another is chosen
  const store = join(tmp, "out", "app_check.zarr");
  const threshold = Number(await until(`document.querySelector(".fsc-threshold input")?.value`, 60));
  const region = await invoke("region_series", { path: store, snow: { threshold } });
  const opened = await shown(region.snow_km2.indexOf(Math.max(...region.snow_km2)));
  await page(`document.querySelector(".result").scrollIntoView()`);
  await sleep(1500); // the background tiles, when there is a connection
  await shot("result");
  step("a finished result opens on its snowiest day", !!opened, await page(`document.querySelector(".day-date")?.textContent ?? ""`));

  // until a pixel is chosen, the one with the highest mean of the region is charted
  const { top } = region;
  const brightest = await until(`document.querySelector('.chart:not([aria-busy="true"]) figcaption small')?.textContent.includes("highest mean") && [...document.querySelectorAll(".place input")].map((i) => i.value).join()`, 60);
  step("the pixel with the highest mean is charted first", brightest === `${top[0].toFixed(5)},${top[1].toFixed(5)}`, `${brightest}`);

  await type("#day-slider", 100);
  const other = await shown(100);
  step("the slider draws another day", !!other, await page(`document.querySelector(".day-date")?.textContent ?? ""`));

  // Play: each next day once the one before is drawn
  await page(`document.querySelector('[aria-label="Play the days"]').click()`);
  const played = await until(`Number(document.querySelector(".map")?.getAttribute("data-shown")) >= 103`, 30);
  await page(`document.querySelector('[aria-label="Pause"]')?.click()`);
  step("Play moves the map through the days", !!played, await page(`document.querySelector(".day-date")?.textContent ?? ""`));
  await type("#day-slider", 100);
  await shown(100);

  const info = await page(`window.__TAURI_INTERNALS__.invoke("open_store", { path: ${JSON.stringify(store)} })`);
  const dayOf = (n) => new Date(Date.parse(info.first_day) + n * 86_400_000).toISOString().slice(0, 10);
  const [lon, lat] = [(info.bounds[0] + info.bounds[2]) / 2 + 0.001, (info.bounds[1] + info.bounds[3]) / 2 + 0.001];
  await type(".place label:nth-of-type(1) input", lon);
  await type(".place label:nth-of-type(2) input", lat);
  await click("Show this pixel");
  const charted = await until(`document.querySelectorAll(".chart").length === 3 && document.querySelector(".chart-line:not(.chart-over)")?.getAttribute("d")?.length > 100 && document.querySelectorAll(".chart-bars").length === 2 && !!document.querySelector(".chart-behind") && !document.querySelector(".chart figcaption small").textContent.includes("highest")`, 20);
  // the table behind the chart against what the backend reads for that place
  await page(`document.querySelector(".chart details").open = true`);
  const table = await until(`(() => { const cells = [...document.querySelectorAll(".chart details td")].map((cell) => cell.textContent); return cells.length ? cells : null; })()`, 10);
  const pixel = await page(`window.__TAURI_INTERNALS__.invoke("pixel_at", { path: ${JSON.stringify(store)}, lon: ${lon}, lat: ${lat} })`);
  const same = table?.length === total && pixel.values.every((v, i) => table[i] === (v == null ? "no value" : `${Number.isInteger(v) ? v : v.toFixed(1)}`)); // NDSI, no unit
  await page(`document.querySelector(".chart details").open = false`);
  await page(`document.querySelector(".place").scrollIntoView()`);
  await sleep(300);
  await shot("charts");
  step("a pixel gets its chart, with the backend's values", !!charted && same, `row ${pixel.row}, column ${pixel.col}, ${table?.length} days`);

  // the region read over every saved day, and the map as fractional snow cover and as snow days
  const km2 = `${Math.round(region.snow_km2[100]).toLocaleString("en-GB")} km\u00b2`;
  const tile = await until(`document.querySelector(".stats dd")?.textContent ?? ""`, 60);
  const reading = (what) => until(`document.querySelector(".map")?.getAttribute("data-reading") === "${what}"`, 30);
  await page(`document.querySelector(".explore").scrollIntoView()`);
  await shot("region");
  await click("Show FSC");
  const asFraction = await reading("fsc");
  await page(`document.querySelector(".fsc").scrollIntoView({ block: "center" })`);
  await shot("fsc");
  await click("Snow days");
  const snowDays = await reading("snow-days");
  await page(`document.querySelector(".result").scrollIntoView()`);
  await shot("snow-days");
  await click("One day");
  await click("Show NDSI");
  const back = await reading("ndsi");
  step("the region is read, and the map shows FSC and snow days", region.snow_km2.length === total && tile.includes(km2) && !!asFraction && !!snowDays && !!back, `${km2} under snow on the day shown, from NDSI ${threshold}`);

  // saving in other formats: the commands behind the save buttons
  const [tif, csv, nc, regionCsv] = [join(tmp, "three_days.tif"), join(tmp, "pixel.csv"), join(tmp, "three_days.nc"), join(tmp, "region.csv")];
  const wrote = await page(`window.__TAURI_INTERNALS__.invoke("save_geotiff", { path: ${JSON.stringify(store)}, first: "${dayOf(10)}", last: "${dayOf(12)}", out: ${JSON.stringify(tif)} })`);
  const wroteNc = await page(`window.__TAURI_INTERNALS__.invoke("save_netcdf", { path: ${JSON.stringify(store)}, first: "${dayOf(10)}", last: "${dayOf(12)}", out: ${JSON.stringify(nc)}, snow: { threshold: 0.2, intercept: 0.12, slope: 0.25, rate: 1.73 } })`);
  const wroteRegion = await page(`window.__TAURI_INTERNALS__.invoke("save_region_csv", { path: ${JSON.stringify(store)}, snow: { threshold: 0.2, intercept: 0.25, slope: 0.89 }, columns: [], comma: false, out: ${JSON.stringify(regionCsv)} })`);
  const otherFormats = wroteNc?.days === 3 && existsSync(nc) && readFileSync(nc).subarray(0, 4).toString("latin1") === "CDF\x02"
    && wroteRegion?.days === total && existsSync(regionCsv) && readFileSync(regionCsv, "utf8").startsWith("date,mean_ndsi_snow_cover,");
  await page(`window.__TAURI_INTERNALS__.invoke("save_pixel_csv", { path: ${JSON.stringify(store)}, lon: ${lon}, lat: ${lat}, comma: false, out: ${JSON.stringify(csv)} })`);
  const lines = existsSync(csv) ? readFileSync(csv, "utf8").trim().split("\n") : [];
  const dates = await page(`[...document.querySelectorAll('.save .date-field')].map((field) => field.dataset.value)`);
  await page(`document.querySelector(".scale").scrollIntoView()`);
  await sleep(300);
  await shot("save");
  const written = wrote?.days === 3 && existsSync(tif) && readFileSync(tif).subarray(0, 4).toString("latin1") === "II*\0";
  step("days, a pixel and the region are saved in other formats", written && otherFormats && lines.length === total + 1 && lines[0] === "date,latitude,longitude,ndsi_snow_cover" && dates.join() === `${dayOf(100)},${dayOf(100)}`,
    `GeoTIFF of 3 days in ${wrote?.megabytes} MB, NetCDF in ${wroteNc?.megabytes} MB, ${lines.length - 1} lines; the form offers the day shown`);

  // the region CSV: its columns ticked in the form (the date always, then the first four; the decimal comma is not), its
  // Save button where GeoTIFF and NetCDF have theirs, and the file in the table's order
  const place = () => page(`(() => { const f = document.querySelector("form.save"), b = f.querySelector("button[type=submit]"), [fr, br] = [f.getBoundingClientRect(), b.getBoundingClientRect()]; return [Math.round(fr.right - br.right), Math.round(fr.bottom - br.bottom), f.lastElementChild === b].join(); })()`);
  const format = (text) => page(`[...document.querySelectorAll('.seg[aria-label="Format"] button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
  const asTiff = await place();
  await format("NetCDF");
  await sleep(300);
  const asNc = await place();
  await format("CSV of the region");
  const boxes = await until(`(() => { const f = document.querySelector("form.save fieldset.field"); return f && [...f.querySelectorAll("input[type=checkbox]")].map((b) => (b.checked ? 1 : 0) + (b.disabled ? 2 : 0)).join(""); })()`, 5);
  const asCsv = await place();
  await page(`document.querySelector("form.save").scrollIntoView({ block: "center" })`);
  await shot("csv-columns");
  const columnsCsv = join(tmp, "columns.csv");
  const fsc = { threshold: 0.2, intercept: 0.25, slope: 0.89 };
  const wroteColumns = await invoke("save_region_csv", { path: store, snow: fsc, columns: ["snow_cover_area_km2", "n_missing_initial", "date", "area_under_snow_km2"], comma: false, out: columnsCsv });
  const csvLines = existsSync(columnsCsv) ? readFileSync(columnsCsv, "utf8").trim().split("\n") : [];
  step("the region CSV takes the columns ticked, its Save button where GeoTIFF and NetCDF have theirs",
    boxes === "3111100000000" && asCsv === asTiff && asNc === asTiff && wroteColumns?.days === total && csvLines.length === total + 1 && csvLines[0] === "date,area_under_snow_km2,snow_cover_area_km2,n_missing_initial",
    `boxes ${boxes}, Save ${asCsv} (right, bottom, last) as for GeoTIFF ${asTiff}; ${csvLines[0]}`);

  // fractional snow cover as a Zarr store: from the Fraction panel's button, the values of the
  // NetCDF and GeoTIFF files (percent, as 32-bit floats), checked on a pixel against the equation
  const fscZarr = join(tmp, "app_check_FSC.zarr");
  const button = await page(`document.querySelector(".fsc-zarr")?.textContent ?? ""`);
  const zarr = await invoke("save_fsc_zarr", { path: store, snow: fsc, out: fscZarr, job: null });
  const fscInfo = await invoke("open_store", { path: fscZarr });
  const [ndsiAt, fscAt] = [await invoke("pixel_at", { path: store, lon, lat }), await invoke("pixel_at", { path: fscZarr, lon, lat })];
  const percent = (v) => (v == null ? null : ((n) => (n > 0 && n >= fsc.threshold ? Math.fround(Math.min(1, Math.max(0, fsc.intercept + fsc.slope * n)) * 100) : 0))(Math.fround(v) / 100));
  const fscSame = fscAt.values.length === total && fscAt.values.every((v, i) => (v == null ? null : Math.fround(v)) === percent(ndsiAt.values[i]));
  step("fractional snow cover is saved as a Zarr store", /Save as Zarr/.test(button) && zarr?.days === total && fscInfo.variable === "fractional_snow_cover" && fscInfo.written === total && fscSame,
    `${zarr?.megabytes} MB, ${fscInfo.written} days, pixel ${fscAt.row}, ${fscAt.col} as the equation gives; "${button}"`);
  const { fsc_km2: covered } = await invoke("region_series", { path: store, snow: fsc });
  const fullest = covered.indexOf(Math.max(...covered));
  await openFolder(fscZarr);
  const fscOpened = await shown(fullest);
  await shot("fsc-store");
  step("that store opens on its snowiest day too", !!fscOpened && fullest !== total - 1 && (await invoke("snowiest_day", { path: fscZarr })) === dayOf(fullest), `${dayOf(fullest)}, day ${fullest + 1} of ${total}`);

  // a run kept up to date: on a copy of a fixture cut to its first time steps (the arrays keep
  // their chunks), then grown to all of them as Earth Engine gets new days, then Check now
  const followIn = join(tmp, "follow-input");
  cpSync(join(checks, "fixtures", "synth256"), followIn, { recursive: true });
  const metas = new Map();
  for (const s of readdirSync(followIn).filter((name) => name.endsWith(".zarr"))) {
    for (const a of readdirSync(join(followIn, s))) {
      const file = join(followIn, s, a, "zarr.json");
      const meta = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
      if (meta?.dimension_names?.includes("time")) metas.set(file, meta);
    }
  }
  const cut = (n) => metas.forEach((meta, file) => writeFileSync(file, JSON.stringify({ ...meta, shape: meta.shape.map((size, i) => (n && meta.dimension_names[i] === "time" ? n : size)) }, null, 2)));
  cut(60);
  const runOf = async (id) => (await invoke("list_jobs")).find((r) => r.id === id);
  const settled = async (id, ready) => {
    for (const end = Date.now() + 180_000; Date.now() < end; await sleep(300)) {
      const r = await runOf(id);
      if (ready(r)) return r;
    }
    return runOf(id);
  };
  // a result replaced by another run under its name: its numbers are the new ones, not those kept from before
  const swap = { ...request, from_cached: join(checks, "fixtures", "synth256"), name: "swap", threads: 0 };
  const series = (name) => invoke("region_series", { path: join(tmp, "out", `${name}.zarr`), snow: { threshold } });
  const ended = async (request) => settled(await invoke("start_job", { request }), (r) => r && !["queued", "computing"].includes(r.state));
  const ends = [await ended(swap)];
  const older = await series("swap");
  ends.push(await ended({ ...swap, method: "linear", spatial: "none", overwrite: true }));
  const newer = await series("swap");
  ends.push(await ended({ ...swap, method: "linear", spatial: "none", name: "swap_twin" }));
  const twin = await series("swap_twin");
  step("a result replaced under its name gives its new numbers", ends.every((r) => r.state === "done") && JSON.stringify(newer) === JSON.stringify(twin) && JSON.stringify(newer) !== JSON.stringify(older),
    `${ends.map((r) => r.state).join(", ")}; day 40: ${older.snow_km2[40]} km2 under snow, then ${newer.snow_km2[40]}`);

  // the same place on screen, opened from its folder, while a run of other days replaces what is there
  const spot = join(tmp, "out", "swap.zarr");
  const lastStep = (n) => until(`document.querySelector("#day-slider")?.max === "${n - 1}"`, 20);
  await openFolder(spot);
  const { last_day: goes, written: long } = await invoke("open_store", { path: spot });
  const onScreen = await lastStep(long);
  ends.push(await ended({ ...swap, from_cached: join(checks, "fixtures", "synth_edge"), overwrite: true }));
  const { last_day: comes, written: short } = await invoke("open_store", { path: spot });
  const turned = await lastStep(short);
  const stale = await refusal("render_day", { path: spot, date: goes, snow: null });
  step("a result on screen gives way to the one that replaces it", !!onScreen && !!turned && long !== short && /is not in the result/.test(stale), `${long} days to ${goes}, then ${short} to ${comes}; "${stale}"`);

  // the runs that replaced it leave the list, their result stays: the first run neither shows it as its own nor deletes it
  for (const later of ends.slice(1).filter((r) => r.request.name === "swap")) await invoke("delete_job", { id: later.id, result: false });
  await until(`((left) => left.length === 1 && (left[0].click(), true))([...document.querySelectorAll(".runs button")].filter((b) => b.querySelector("b")?.textContent === "swap"))`, 10); // once the list has let the others go
  const disowned = await until(`/another one has been saved there since/.test(document.querySelector("main")?.textContent ?? "") && !document.querySelector(".map")`, 20);
  await shot("replaced");
  const spared = await refusal("delete_job", { id: ends[0].id, result: true });
  step("a run whose result was replaced neither shows nor deletes the other one", !!disowned && /no longer the result of this run/.test(spared) && existsSync(spot), spared);

  const followStore = join(tmp, "out", "app_follow.zarr"), followFsc = join(tmp, "app_follow_FSC.zarr");
  const fid = await invoke("start_job", { request: { ...request, from_cached: followIn, name: "app_follow", threads: 0, follow: true } });
  const early = await refusal("save_fsc_zarr", { path: followStore, snow: fsc, out: followFsc, job: fid });
  const once = await settled(fid, (r) => r?.state === "done");
  await invoke("save_fsc_zarr", { path: followStore, snow: fsc, out: followFsc, job: fid });
  const recorded = existsSync(join(tmp, "jobs", fid, "fsc.json"));
  await click("Home");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps"`, 5);
  // SnowMapPy started again brings its window to the front: the popup then needs no Windows notification beside it
  spawnSync(program, [], { env, timeout: 20_000 });
  await until(`document.hasFocus()`, 5);
  cut(0);
  await invoke("check_now");
  const grown = await settled(fid, (r) => r?.state === "done" && r.follow?.updates === 1);
  const added = (Date.parse(grown.last_day) - Date.parse(once.last_day)) / 86_400_000;
  const [followAfter, fscAfter] = [await invoke("open_store", { path: followStore }), await invoke("open_store", { path: followFsc })];
  step("a run kept up to date grows when its source does, after Check now, with its store of fractional snow cover",
    once.state === "done" && /adding days/.test(early) && recorded && added > 0 && grown.follow.last?.days === added && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(grown.follow.last?.at) && grown.follow.unseen === 1
      && followAfter.last_day === grown.last_day && fscAfter.written === followAfter.written && fscAfter.last_day === followAfter.last_day,
    `${once.first_day} to ${once.last_day}, then ${added} days to ${grown.last_day}; FSC to ${fscAfter.last_day}; refused while adding days: "${early}"`);

  // told once, when the update is over: a popup (whenever the window is open), the red dot, the bell, Home and the notifications page
  const popup = await until(`document.querySelector(".popup")?.textContent ?? ""`, 10);
  await shot("follow-popup");
  const dot = await until(`!![...document.querySelectorAll(".runs li")].find((li) => li.textContent.includes("app_follow"))?.querySelector('.dot[aria-label="New days"]')`, 10);
  const bell = `[...document.querySelectorAll(".rail .nav-item")].find((b) => b.textContent.startsWith("Notifications"))`;
  const count = await page(`${bell}.querySelector(".count")?.textContent ?? ""`);
  const card = await until(`[...document.querySelectorAll(".ready-news li")].map((li) => li.textContent).join("|")`, 10);
  await page(`document.querySelector('.popup button[aria-label="Close"]')?.click()`);
  await sleep(3000); // a few looks of the backend at the jobs folder: nothing told again
  const twice = await page(`!!document.querySelector(".popup")`);
  const notified = JSON.parse(readFileSync(join(tmp, "jobs", "notified"), "utf8"));
  await page(`${bell}.click()`);
  const onPage = await until(`document.querySelector("h1")?.firstChild?.textContent === "Notifications" && [...document.querySelectorAll(".news li")].map((li) => li.textContent).join("|")`, 10);
  await shot("notifications");
  const news = `${added} new days in app_follow`;
  step("its new days are told once: a popup, the red dot, the bell's count, Home and the notifications page",
    popup.includes(news) && !twice && notified[fid] === 1 && !!dot && count === ", 1 unread" && card.includes("app_follow") && card.includes(`${added} new days`) && !!onPage && onPage.includes(news),
    `popup "${popup}", bell "${count}", Home "${card}", page "${onPage}"`);

  await page(`document.querySelector(".news li button").click()`);
  const seen = await until(`document.querySelector("h1")?.firstChild?.textContent === "app_follow" && !document.querySelector('.runs .dot[aria-label="New days"]') && !${bell}.querySelector(".count")`, 10);
  await shot("kept-run");
  step("opening the run marks its new days seen", !!seen && readFileSync(join(tmp, "jobs", fid, "seen"), "utf8").trim() === "1", "no dot, no count");

  // on the page of a run, all is read again once an update has ended, also a chosen day it held all along
  cut(60);
  const watched = await settled(await invoke("start_job", { request: { ...request, from_cached: followIn, name: "app_watched", threads: 0, follow: true } }), (r) => r?.state === "done");
  await until(`((run) => run && (run.click(), true))([...document.querySelectorAll(".runs button")].find((b) => b.textContent.includes("app_watched")))`, 10);
  await until(`!!document.querySelector(".explore:not([data-reading])")`, 20);
  await type("#day-slider", 10);
  const onMap = await shown(10);
  cut(0);
  await invoke("check_now");
  const longer = await settled(watched.id, (r) => r?.state === "done" && r.follow?.updates === 1);
  const over = statSync(join(tmp, "jobs", watched.id, "status.json")).mtimeMs;
  await sleep(2000);
  const readAgain = ["open_store", "render_day", "pixel_at", "region_series"].filter((command) => asked.some(([name, at]) => name === command && at >= over));
  step("on the page of a run whose update has ended, the day, the pixel and the region are read again", !!onMap && longer.written > watched.written && readAgain.length === 4,
    `${watched.written} days, then ${longer.written}: ${readAgain.join(", ")}`);
  await invoke("set_follow", { id: watched.id, on: false });

  // the assistant screen: the server it names is real, and the entry is the one to paste
  await click("Connect an AI assistant");
  const server = await page(`window.__TAURI_INTERNALS__.invoke("assistant_server", { folders: [] })`);
  const hello = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "app_check", version: "0" } } };
  const answer = server.found ? spawnSync(server.path, ["--allow-dir", tmp, "--jobs", join(tmp, "jobs")], { input: JSON.stringify(hello) + "\n", encoding: "utf8", timeout: 20_000 }).stdout : "";
  const named = /"name":"snowmappy"/.test(answer ?? "");
  // no folder chosen yet: the entry is there at once, and the server falls back to its own folder
  const waits = await until(`document.querySelector(".entry")?.textContent.includes("snowmappy-mcp")`, 5);
  await shot("assistant");
  step("the assistant screen names a server that answers", server.found && named && !!waits, server.path);

  // Settings: the privacy policy opens in a drawer, and its links are pages the backend opens
  await click("Settings");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "Settings"`, 5);
  await click("Privacy policy");
  const policy = await until(`(() => { const d = document.querySelector("dialog.legal[open]"); return d && d.querySelector("h2")?.textContent === "Privacy policy" && d.textContent.includes("Limited Use") ? d.querySelectorAll(".legal-text .link").length : 0; })()`, 5);
  await shot("privacy");
  const refused = await page(`window.__TAURI_INTERNALS__.invoke("open_link", { url: "https://example.com/" }).then(() => false, () => true)`);
  await page(`document.querySelector("dialog.legal[open]")?.close()`);
  step("the privacy policy opens from Settings, and only known pages open", policy > 0 && refused, `${policy} links in it; an unknown address is refused`);

  // a run is changed by running it again from its settings, and deleted without its result unless asked
  await page(`[...document.querySelectorAll(".runs button")].find((b) => b.textContent.includes("app_check")).click()`);
  await until(`document.querySelector("h1")?.firstChild?.textContent === "app_check"`, 5);
  await click("Edit and run again");
  const again = await until(`document.querySelector("h1")?.firstChild?.textContent === "New run" && [...document.querySelectorAll("input")].some((i) => i.value === "app_check_2")`, 5);
  step("Edit and run again opens New run with the run's settings", !!again, "named app_check_2");
  await page(`[...document.querySelectorAll(".runs button")].find((b) => b.textContent.includes("app_check")).click()`);
  await until(`document.querySelector("h1")?.firstChild?.textContent === "app_check"`, 5);
  await click("Delete");
  await until(`!!document.querySelector("dialog.confirm[open]")`, 5);
  await shot("delete");
  await page(`document.querySelector("dialog.confirm[open] .btn.danger").click()`);
  const gone = await until(`![...document.querySelectorAll(".runs b")].some((b) => b.textContent === "app_check") && document.querySelector("h1")?.firstChild?.textContent === "Your snow maps"`, 10);
  step("Delete takes the run off the list and keeps its result", !!gone && existsSync(store) && !existsSync(join(tmp, "jobs", id)), "the .zarr is still there");

  // closing the window while a run is kept up to date: SnowMapPy stays by the clock, and says so once
  await page(`document.querySelector('.titlebar button[aria-label="Close"]').click()`);
  let [closed, noticed] = [false, false];
  for (const end = Date.now() + 20_000; Date.now() < end && !(closed && noticed); await sleep(300)) [closed, noticed] = [!(await pages()).length, existsSync(join(tmp, "jobs", "tray-noticed"))];
  await sleep(2000);
  step("closing the window keeps SnowMapPy by the clock while a run is kept up to date", closed && noticed && app.exitCode === null,
    `${closed ? "no" : "still a"} window, the program ${app.exitCode === null ? "still runs" : `ended with ${app.exitCode}`}, its first notice ${noticed ? "" : "not "}recorded`);

  // a second start with the same jobs folder brings that window back and ends; so does a start with Windows
  const second = spawn(program, [], { env, stdio: "ignore" });
  const secondEnd = await new Promise((ended) => (second.on("exit", ended), setTimeout(() => ended("still running"), 20_000)));
  if (secondEnd === "still running") spawnSync("taskkill", ["/pid", String(second.pid), "/t", "/f"]);
  await connect();
  const home = await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps"`, 15);
  const background = spawnSync(program, ["--background"], { env, timeout: 20_000 }).status;
  await sleep(1500);
  const windows = (await pages()).length;
  await shot("second-start");
  step("a second start shows the first window and ends; one started with Windows ends too", secondEnd === 0 && !!home && background === 0 && windows === 1 && app.exitCode === null,
    `the second ended with ${secondEnd}, the one in the background with ${background}; ${windows} window`);

  // what this copy would write to start with Windows; the real value is left as it was
  const value = await invoke("autostart");
  step("autostart gives this copy's Run value, and the real one is untouched", value?.toLowerCase() === `"${program}" --background`.toLowerCase() && runValue() === runBefore, value);

  // the window closed again, SnowMapPy stays; once its run is no longer kept up to date, it quits
  await page(`document.querySelector('.titlebar button[aria-label="Close"]').click()`);
  for (const end = Date.now() + 10_000; Date.now() < end && (await pages()).length; await sleep(300));
  await sleep(2000);
  const stayed = app.exitCode === null;
  const off = spawnSync(program, ["cancel", fid], { env, encoding: "utf8", timeout: 20_000 });
  for (const end = Date.now() + 10_000; Date.now() < end && app.exitCode === null; await sleep(300));
  step("SnowMapPy quits once no run is kept up to date and its window is closed", stayed && off.status === 0 && app.exitCode === 0,
    `${stayed ? "stayed by the clock" : "had already ended"}, then ended with ${app.exitCode} once the run's updates were off`);

  // the window closed while a file is saved: SnowMapPy waits for the file, then quits
  const [closing, plain] = [join(tmp, "closing.nc"), join(tmp, "plain.nc")];
  spawnSync(program, ["netcdf", store, "0", String(total - 1), plain], { env, timeout: 120_000 });
  // another copy holds the data of this one's window (the copies of an administrator share one browser: nothing to wait for)
  const holds = !spawnSync(join(process.env.SystemRoot, "System32/whoami.exe"), ["/groups"], { encoding: "latin1" }).stdout.includes("S-1-16-12288");
  if (holds) {
    holder = spawn(program, [], { env: { ...env, SNOWMAPPY_JOBS: join(tmp, "holder"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port + 2}` }, stdio: "ignore" });
    for (const end = Date.now() + 30_000; Date.now() < end && !(await pages(port + 2)).length; await sleep(300));
  }
  reopened = spawn(program, [], { env, stdio: "ignore" });
  await sleep(holds ? 3000 : 0);
  const patient = !(await pages()).length && reopened.exitCode === null;
  if (holds) spawnSync("taskkill", ["/pid", String(holder.pid), "/t", "/f"]);
  const freed = Date.now();
  await connect();
  step("a start while another browser holds the window's data waits for it, then opens", patient || !holds, holds ? `opened ${((Date.now() - freed) / 1000).toFixed(1)} s after it had ended` : "not tried as administrator");
  await until(`document.querySelector("h1")?.firstChild?.textContent === "Your snow maps"`, 15);
  const early2 = await page(`window.__TAURI_INTERNALS__.invoke("save_netcdf", { path: ${JSON.stringify(store)}, first: "${dayOf(0)}", last: "${dayOf(total - 1)}", out: ${JSON.stringify(closing)}, snow: null }).then(() => (window.savedFirst = true)), document.querySelector('.titlebar button[aria-label="Close"]').click(), !!window.savedFirst`);
  for (const end = Date.now() + 60_000; Date.now() < end && reopened.exitCode === null; await sleep(100));
  const whole = existsSync(closing) && readFileSync(closing).equals(readFileSync(plain));
  step("the window closed while a file is saved: the file is whole, then SnowMapPy quits", !early2 && whole && reopened.exitCode === 0, `ended with ${reopened.exitCode}`);

  // a start that cannot make the folder of its runs says so in a message, instead of ending without a word
  const barred = spawn(program, [], { env: { ...env, SNOWMAPPY_JOBS: join(plain, "jobs") }, stdio: "ignore" });
  let message = "";
  for (const end = Date.now() + 20_000; Date.now() < end && !message; )
    message = spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${barred.pid}).MainWindowTitle`], { encoding: "utf8" }).stdout.trim();
  spawnSync("taskkill", ["/pid", String(barred.pid), "/t", "/f"]);
  step("a start that cannot make the folder of its runs says so", message === "SnowMapPy", `a message named "${message}"`);

  step("no error in the window's console", errors.length === 0, errors.slice(0, 2).join("; "));
} catch (e) {
  step("the check itself", false, String(e));
} finally {
  socket?.close();
  // the app and the browser processes it started: those hold the profile folder
  for (const started of [app, reopened, holder]) if (started) spawnSync("taskkill", ["/pid", String(started.pid), "/t", "/f"]);
  await sleep(500);
  if (!process.argv.includes("--keep")) try { await rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); } catch { console.log(`left behind: ${tmp}`); }
}
process.exit(results.length === 38 && results.every(Boolean) ? 0 : 1);
