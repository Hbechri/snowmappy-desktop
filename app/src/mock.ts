// Development only: a stand-in for the backend, so the screens can be opened in a browser
// (`npm run dev`) without the app. Nothing here computes anything; a started run just counts.
import type { Account, Backend, Follow, Inputs, Notice, Request, Result, Run, UpdateLine } from "./api";
import { daysBetween } from "./format";

/** Stand-in winter: 0 in summer, 1 in mid-winter, for a series that starts in September. */
const season = (i: number) => Math.max(0, Math.sin(((i % 365) - 60) / 58)) ** 2;
const plus = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const catchment: Inputs = { source: "earth_engine", region: "catchment", first_day: "2019-09-01", last_day: "2020-08-31", days: 366 };
const plateau: Inputs = { source: "earth_engine", region: "plateau", first_day: "2015-09-01", last_day: "2020-08-31", days: 1827 };
const request = (name: string, input: Inputs, more: Partial<Request> = {}): Run["request"] => ({
  shapefile: `D:\\snow\\regions\\${name}.shp`, start: input.first_day, end: input.last_day, out_dir: "D:\\snow\\results", name, method: "nearest",
  spatial: "elevation_mean", dtype: "float16", threads: 0, overwrite: false, input, ...more,
});

// Runs kept up to date, one in each state. The newest MODIS day in Earth Engine is 2 days ago,
// so a run up to date ends 3 days before it.
const latest = ago(2).slice(0, 10);
function kept(id: string, name: string, start: string, last: string, follow: Partial<Follow> = {}, more: Partial<Run> = {}): Run {
  const out = Math.round((Date.parse(last) - Date.parse(start)) / 86_400_000) - 2;
  const input: Inputs = { source: "earth_engine", region: name, first_day: start, last_day: plus(start, 40), days: 41 };
  return {
    id, state: "done", request: request(name, input, { end: undefined, follow: true, until: follow.until }), output: `D:\\snow\\results\\${name}.zarr`,
    elapsed_s: 41.7, ram_mb: 0, peak_ram_mb: 420, days_in: out + 5, days_out: out, ingested: out + 5, computed: out, written: out, first_day: plus(start, 3), last_day: last,
    follow: { active: true, on: true, finished: false, updates: 0, unseen: 0, checked: { at: ago(0.2), latest }, ...follow }, ...more,
  };
}
/** `n` updates of two days or one, a day apart, the newest ending on `last` and made `age` days ago; oldest first, as in the file. */
function history(last: string, n: number, age = 0.3): UpdateLine[] {
  let end = last;
  return Array.from({ length: n }, (_, k) => {
    const days = k % 2 ? 1 : 2;
    const line = { at: ago(k + age), first: plus(end, 1 - days), last: end, days };
    end = plus(end, -days);
    return line;
  }).reverse();
}

let runs: Run[] = [
  kept("20261210-081502-118", "upper_valley", "2024-09-01", plus(latest, -5), { fsc_error: "E:\\snow\\fsc\\upper_valley_FSC_morocco_linear_0.2.zarr: not reachable" }),
  kept("20261209-160233-410", "river_daily", "2023-09-01", plus(latest, -4), {}, { state: "computing", ram_mb: 260, elapsed_s: 12.4 }),
  kept("20261208-093011-002", "north_face", "2025-09-01", plus(latest, -9), {}, { state: "failed", error: "The result is no longer at D:\\snow\\results\\north_face.zarr: move it back, then resume this run." }),
  kept("20261207-120000-551", "glacier_side", "2025-10-01", plus(latest, -6), { checked: { at: ago(0.6), latest: ago(2.6).slice(0, 10), error: { kind: "signin", message: "The Google sign-in has ended: a sign-in for testing lasts 7 days.", at: ago(0.1) } } }),
  kept("20261206-074500-733", "high_slopes", "2025-11-01", plus(latest, -8), { checked: { at: ago(3.2), latest: ago(5).slice(0, 10), error: { kind: "offline", message: "No connection to Earth Engine.", at: ago(0.1) } } }),
  kept("20261205-101010-101", "ridge_watch", "2025-09-01", plus(latest, -20), { on: false }),
  kept("20261204-090000-909", "plateau_2025_26", "2025-09-01", "2026-06-30", { until: "2026-06-30", finished: true, checked: { at: ago(160), latest: "2026-07-05" } }),
  { id: "20261203-141502-118", state: "cancelled", request: request("plateau_5_years", plateau, { method: "linear" }), output: "D:\\snow\\results\\plateau_5_years.zarr",
    elapsed_s: 212.4, ram_mb: 0, peak_ram_mb: 1480, days_in: 1827, days_out: 1822, ingested: 760, computed: 704, written: 704 },
  { id: "20261202-093011-402", state: "done", request: request("catchment_2019", catchment), output: "D:\\snow\\results\\catchment_2019.zarr",
    elapsed_s: 38.2, ram_mb: 0, peak_ram_mb: 310, days_in: 366, days_out: 361, ingested: 366, computed: 361, written: 361, first_day: "2019-09-04", last_day: "2020-08-29" },
  { id: "20261201-171233-077", state: "failed", request: request("river_test", catchment, { dtype: "uint8" }), output: "D:\\snow\\results\\river_test.zarr",
    error: "uint8 output holds whole numbers from 0 to 100 only, and this result has other values: use float16",
    elapsed_s: 2.1, peak_ram_mb: 96, days_in: 366, days_out: 361, ingested: 64, computed: 32, written: 0 },
];
// the run adding days: 3 more to come, the last 8 recomputed
Object.assign(runs[1], { days_out: runs[1].days_out! + 3, computed: runs[1].days_out! - 8, written: runs[1].days_out! - 8 });
// each run's updates.jsonl, and how many of its lines were seen
const lines = new Map<string, UpdateLine[]>([
  [runs[0].id, history(runs[0].last_day!, 5)],
  [runs[1].id, history(runs[1].last_day!, 3)],
  [runs[4].id, history(runs[4].last_day!, 2, 3.3)],
  [runs[5].id, history(runs[5].last_day!, 1, 18)],
]);
const seen = new Map<string, number>([[runs[0].id, 3], [runs[1].id, 3], [runs[4].id, 2], [runs[5].id, 1]]);
/** The follow summary of each run, from its lines, as `status()` gives it. */
const summed = () => {
  for (const r of runs.filter((r) => r.follow)) {
    const mine = lines.get(r.id) ?? [];
    Object.assign(r.follow!, { updates: mine.length, unseen: mine.length - (seen.get(r.id) ?? 0), last: mine.at(-1), active: r.follow!.on && !r.follow!.finished });
  }
  return structuredClone(runs);
};
const listeners = new Set<(runs: Run[]) => void>();
const tell = () => listeners.forEach((changed) => changed(summed()));
const noticed = new Set<(notice: Notice) => void>();

/** A run kept up to date gets `days` new days, and says so. */
function grow(run: Run, days: number) {
  const last = plus(run.last_day!, days);
  lines.set(run.id, [...(lines.get(run.id) ?? []), { at: new Date().toISOString(), first: plus(run.last_day!, 1), last, days }]);
  Object.assign(run, { last_day: last, days_out: run.days_out! + days, computed: run.computed! + days, written: run.written! + days });
  tell();
  noticed.forEach((shown) => shown({ runs: [{ id: run.id, name: run.request.name, days, last }] }));
}
// a few seconds after the start, new days arrive
const first = runs[0].id;
setTimeout(() => {
  const run = runs.find((r) => r.id === first);
  if (run) grow(run, 2);
}, 4000);
// ?first shows the app as on its first start, before any run
if (new URLSearchParams(location.search).has("first")) (runs = []), lines.clear();

function advance(id: string) {
  const timer = setInterval(() => {
    const run = runs.find((r) => r.id === id);
    if (!run || run.state !== "computing") return clearInterval(timer);
    const total = run.days_out!;
    run.elapsed_s = +(run.elapsed_s! + 0.5).toFixed(1);
    run.ingested = Math.min(run.days_in!, run.ingested! + 40);
    run.computed = Math.min(total, run.computed! + 16);
    run.written = run.computed === total ? total : Math.floor(run.computed / 32) * 32;
    run.ram_mb = 240 + Math.round(40 * Math.sin(run.elapsed_s));
    run.peak_ram_mb = Math.max(run.peak_ram_mb!, run.ram_mb);
    const first = run.first_day ?? plus(run.request.input.first_day, 3);
    if (run.written === total) Object.assign(run, { state: "done", first_day: first, last_day: plus(first, total - 1) });
    tell();
  }, 500);
}

// the colours of snow cover 0 to 100 %, as the engine's results.rs gives them
const SCALE = ["#e4e6f7", "#b4bbee", "#7384e2", "#2f40d5", "#141b6e"];
let picks = 0;
const ended = new URLSearchParams(location.search).has("ended"); // ?ended: Google has ended the sign-in
let account: Account = { configured: true, signed_in: false, email: ended ? "someone@example.com" : null, project: ended ? "my-snow-project" : null, own_client: false, client_project: null };
const written = (path: string) => runs.find((r) => r.output === path)?.written ?? 361;
const firstDay = (path: string) => {
  const run = runs.find((r) => r.output === path);
  return run?.first_day ?? plus(run?.request.input.first_day ?? "2019-09-01", 3);
};
export const mock: Backend = {
  pickFolder: async () => "D:\\snow\\results",
  pickResult: async () => "D:\\snow\\results\\catchment_2019.zarr",
  pickShapefile: async () => ["D:\\snow\\regions\\catchment.shp", "D:\\snow\\regions\\utm_zone.shp"][picks++ % 2],
  readRegion: async (path) => {
    if (path.includes("utm")) throw "the .prj file of the region is damaged: in QGIS, set the CRS of the layer and export it again";
    if (path.includes("points")) throw "the shapefile holds points, not an area: choose the outline of the region (a polygon shapefile)";
    await wait(600);
    const ring = [[-8.62, 31.1], [-8.2, 31.62], [-7.6, 31.5], [-7.31, 31.05], [-7.9, 30.88], [-8.62, 31.1]];
    const second = [[-7.25, 31.0], [-7.0, 31.2], [-6.9, 30.95], [-7.25, 31.0]];
    return {
      name: "catchment", features: 2, bounds: [-8.62, 30.88, -6.9, 31.62],
      geometry: { type: "FeatureCollection", features: [ring, second].map((r, i) => ({ type: "Feature", properties: { first: i === 0 }, geometry: { type: "Polygon", coordinates: [r] } })) },
    };
  },
  account: async () => account,
  signIn: async () => {
    await wait(1500);
    return (account = { ...account, signed_in: true, email: "someone@example.com" });
  },
  cancelSignIn: async () => {},
  signOut: async () => (account = { ...account, signed_in: false, email: null, project: null }),
  setProject: async (project) => {
    await wait(900);
    if (project.includes("unregistered")) throw "this Cloud project is not registered for Earth Engine: register it at https://console.cloud.google.com/earth-engine/configuration (free for non-commercial use), then start again";
    return (account = { ...account, project });
  },
  useClient: async (own) => (account = { ...account, signed_in: false, email: null, project: null, own_client: own, client_project: own ? "personal-mode-app-471" : null }),
  startRun: async (req) => {
    const owner = runs.find((r) => r.follow && r.request.name === req.name && r.request.out_dir === req.out_dir);
    if (owner) throw `This result is kept up to date by the run ${owner.request.name} (${owner.id}): choose another name or folder.`;
    if (runs.some((r) => r.request.name === req.name && r.request.out_dir === req.out_dir && !req.overwrite))
      throw `${req.out_dir}\\${req.name}.zarr exists: choose another name, or set overwrite to replace it (what is there now is then lost)`;
    const id = new Date().toISOString().replace(/[-:TZ]/g, "").replace(/^(\d{8})(\d{6})\.(\d{3})$/, "$1-$2-$3");
    runs = [{ id, state: "computing", request: { ...req, input: catchment }, output: `${req.out_dir}\\${req.name}.zarr`,
      elapsed_s: 0, ram_mb: 60, peak_ram_mb: 60, days_in: 366, days_out: 361, ingested: 0, computed: 0, written: 0,
      follow: req.follow ? { active: true, on: true, until: req.until, finished: false, updates: 0, unseen: 0 } : undefined }, ...runs];
    tell();
    advance(id);
    return id;
  },
  cancelRun: async (id) => {
    runs = runs.map((r) => (r.id === id ? { ...r, state: "cancelled", ram_mb: 0 } : r));
    tell();
  },
  resumeRun: async (id) => {
    runs = runs.map((r) => (r.id === id ? { ...r, state: "computing", error: undefined } : r));
    tell();
    advance(id);
  },
  deleteRun: async (id) => {
    runs = runs.filter((r) => r.id !== id);
    tell();
  },
  listRuns: async () => summed(),
  onRuns: async (changed) => {
    const listener = (now: Run[]) => changed(now); // its own identity: the same function may listen twice
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  showInFolder: async () => {},
  openResult: async (path) => {
    const run = runs.find((r) => r.output === path);
    const [days, written] = [run?.days_out ?? 361, run ? (run.written ?? 0) : 361];
    const first = firstDay(path);
    const cloud = (i: number) => Math.round(90_000 * (0.5 + 0.45 * Math.sin(i / 3.1) * Math.cos(i / 17)));
    return {
      variable: "NDSI_Snow_Cover", dtype: "float16", rows: 512, cols: 730, bounds: [-8.9, 30.7, -7.0, 31.9], map_bounds: [-8.9, 30.7, -7.0, 31.9],
      days, written, first_day: first, last_day: plus(first, days - 1),
      scale: SCALE, pixels_in_region: 180_000,
      missing_initial: Array.from({ length: written }, (_, i) => cloud(i)),
      filled_spatial: Array.from({ length: written }, (_, i) => Math.round(cloud(i) * 0.2 * season(i))),
      filled_temporal: Array.from({ length: written }, (_, i) => Math.round(cloud(i) * (0.95 - 0.2 * season(i)))),
    } satisfies Result;
  },
  regionSeries: async (path, snow) => {
    const days = written(path);
    await wait(900);
    const cover = (i: number) => season(i) * 0.42 * (0.8 + 0.2 * Math.sin(i / 9));
    return {
      mean: Array.from({ length: days }, (_, i) => 60 * season(i)), valued_km2: new Array(days).fill(19_840),
      snow_km2: Array.from({ length: days }, (_, i) => 19_840 * cover(i)), fsc_km2: Array.from({ length: days }, (_, i) => 19_840 * cover(i) * 0.7 * (snow.slope ?? 1)), top: [-7.92, 31.06],
    };
  },
  renderSnowDays: (path) => mock.renderDay(path, plus(firstDay(path), 150)),
  snowiestDay: async () => null,
  renderDay: async (path, date, how) => {
    const canvas = new OffscreenCanvas(365, 220);
    const paint = canvas.getContext("2d")!;
    const snow = paint.createRadialGradient(200, 100, 5, 200, 100, 30 + (how?.slope == null ? 150 : 110) * season(daysBetween(firstDay(path), date)));
    [...SCALE].reverse().forEach((colour, i) => snow.addColorStop(i / 4, colour));
    paint.fillStyle = snow;
    paint.fillRect(20, 10, 320, 200);
    return canvas.convertToBlob();
  },
  pixelAt: async (path, lon, lat) => {
    if (lon < -8.9 || lon > -7 || lat < 30.7 || lat > 31.9) throw "that position is outside the result";
    return { row: 256, col: 365, lat: +lat.toFixed(4), lon: +lon.toFixed(4), values: Array.from({ length: written(path) }, (_, i) => (i % 97 === 5 ? null : Math.round(100 * season(i)))) };
  },
  pickSave: async (_title, name) => `D:\\snow\\for_qgis\\${name}`,
  saveGeotiff: async (_path, first, last, out) => {
    await wait(700);
    const days = daysBetween(first, last) + 1;
    return { file: out, days, megabytes: +(0.9 * days).toFixed(2) };
  },
  saveNetcdf: (path, first, last, out) => mock.saveGeotiff(path, first, last, out),
  saveRegionCsv: async (path, _snow, _columns, _comma, out) => (await wait(400), { file: out, days: written(path) }),
  savePixelCsv: async (path, _lon, _lat, _snow, _comma, out) => ({ file: out, days: written(path) }),
  saveFscZarr: async (path, _snow, out) => (await wait(900), { file: out, days: written(path), megabytes: +(0.05 * written(path)).toFixed(1) }),
  setFollow: async (id, on) => {
    const run = runs.find((r) => r.id === id)!;
    run.follow!.on = on;
    if (!on && run.state === "computing") run.state = "cancelled";
    if (on && run.state === "cancelled") (run.state = "computing"), advance(id);
    tell();
  },
  markSeen: async (id) => {
    for (const [run, mine] of lines) if (!id || run === id) seen.set(run, mine.length);
    tell();
  },
  updates: async () =>
    [...lines]
      .flatMap(([id, mine]) => mine.map((line, k) => ({ ...line, id, name: runs.find((r) => r.id === id)?.request.name ?? id, seen: k < (seen.get(id) ?? 0) })))
      .filter((u) => runs.some((r) => r.id === u.id))
      .sort((a, b) => b.at.localeCompare(a.at)),
  checkNow: async () => {
    await wait(1200);
    for (const r of runs) if (r.follow?.active && r.state === "done" && r.follow.checked?.error?.kind !== "signin") {
      const at = new Date().toISOString();
      // `/?offline`: no check reaches Earth Engine
      r.follow.checked = location.search === "?offline" ? { ...r.follow.checked, error: { kind: "offline", message: "cannot reach Earth Engine: check the connection of this computer", at } } : { at, latest };
    }
    tell();
  },
  onNotice: async (shown) => {
    const listener = (n: Notice) => shown(n);
    noticed.add(listener);
    return () => noticed.delete(listener);
  },
  computerMemory: async () => 16_234,
  versionFound: async () => null,
  lookForVersion: async () => (await wait(800), { version: "9.9.9", date: "2027-01-15", notes: "### Changed\n\n- Maps open faster\n- A second line of notes" }),
  installVersion: async (progress) => {
    for (let percent = 0; percent <= 100; percent += 4) (await wait(80), progress(percent));
    throw "GitHub could not be reached: check the connection, then try again";
  },
  onVersion: async () => () => {},
  openLink: async (url) => void window.open(url, "_blank", "noopener"),
  openNotices: async () => {},
  assistantServer: async (folders) => ({ path: "C:\\Program Files\\SnowMapPy\\snowmappy-mcp.exe", found: true, gone: folders.filter((f) => f.includes("gone")) }),
  jobsFolder: async () => "C:\\Users\\you\\AppData\\Local\\SnowMapPy\\jobs",
};
