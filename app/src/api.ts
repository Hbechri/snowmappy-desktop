// Everything the window asks of the backend (app/src-tauri/src/main.rs). The window keeps no
// state of its own about runs: it shows what the backend reports from the jobs folder.

export type Method = "nearest" | "linear" | "cubic";
export type Spatial = "elevation_mean" | "neighbor_based" | "none";
export type State = "queued" | "computing" | "done" | "failed" | "cancelled" | "interrupted";

/**
 * The inputs of a run, as checked when it started. Days are ISO dates, the last one included.
 * From Earth Engine: the region's name; from a folder of saved inputs: the grid and sensors.
 */
export type Inputs = { source?: "earth_engine"; region?: string; first_day: string; last_day: string; days: number; rows?: number; cols?: number; aqua?: boolean };

/** Who is signed in to Earth Engine on this computer, and the Cloud project requests go to; once the sign-in has ended by itself, who it was. */
export type Account = {
  configured: boolean;
  signed_in: boolean;
  email: string | null;
  project: string | null;
  /** The person signs in with a sign-in file of their own, made in the project `client_project`. */
  own_client: boolean;
  client_project: string | null;
};

import type { FeatureCollection } from "geojson";

/** A region file: its name, its shapes, their extent (west, south, east, north) and their outline (`first` marks the shape that sets the region). */
export type Region = { name: string; features: number; bounds: [number, number, number, number]; geometry: FeatureCollection };

export type Request = {
  /** The region (a .shp in WGS 84) and the dates, YYYY-MM-DD, the end left out. */
  shapefile?: string;
  start?: string;
  end?: string;
  /** Or a folder of saved inputs (tests and the Python package). */
  from_cached?: string;
  out_dir: string;
  name: string;
  method: Method;
  spatial: Spatial;
  dtype: "float16" | "uint8";
  threads: number;
  overwrite: boolean;
  /** Kept up to date: no end, the result grows as Earth Engine adds days, up to `until` (the last day added, included) when given. */
  follow?: boolean;
  until?: string;
};

/** An update that added days to a run: when (UTC), its first and last new day, and how many. */
export type UpdateLine = { at: string; first: string; last: string; days: number };
/**
 * A run kept up to date. `active`: updates on and the stop date not reached; `on`: updates not
 * switched off; `finished`: the stop date reached. `checked`: the last successful check (`at`, and
 * the newest day Earth Engine had, `latest`) and a failed one since: why, and when (UTC).
 * `unseen`: updates not seen yet.
 */
export type Follow = {
  active: boolean;
  on: boolean;
  until?: string;
  finished: boolean;
  checked?: { at?: string; latest?: string; error?: { kind: "offline" | "signin" | "other"; message: string; at: string } };
  updates: number;
  unseen: number;
  last?: UpdateLine;
  fsc_error?: string;
};

export type Run = {
  id: string;
  state: State;
  request: Request & { input: Inputs };
  output?: string;
  error?: string;
  /** Time spent computing so far, over every start of the run. */
  elapsed_s?: number;
  /** Days computed per second since the run was last started, while it computes. */
  days_per_s?: number;
  ram_mb?: number;
  peak_ram_mb?: number;
  days_in?: number;
  days_out?: number;
  ingested?: number;
  computed?: number;
  written?: number;
  /** The first and last day of the last complete result. */
  first_day?: string;
  last_day?: string;
  /** The id its own result has, known from the start: another one at its place is another run's. */
  result_id?: string;
  follow?: Follow;
};

/** An update of a run kept up to date, as the notifications list it. */
export type Update = UpdateLine & { id: string; name: string; seen: boolean };
/** New days to tell about: one notice for every run that got some. */
export type Notice = { runs: { id: string; name: string; days: number; last: string }[] };

/**
 * What a result holds. Days are ISO dates; the counters have one number per day saved so far.
 * `bounds` and `map_bounds` are west, south, east, north in degrees: the outer edges of the
 * pixels, and the part of them a map can show.
 */
export type Result = {
  /** Its own id: another result saved in the same place since has another. */
  id?: string | null;
  variable: string;
  dtype: string;
  rows: number;
  cols: number;
  bounds: [number, number, number, number];
  map_bounds: [number, number, number, number];
  days: number;
  written: number;
  first_day: string;
  last_day: string;
  /** Colours of snow cover 0, 25, 50, 75 and 100 %. */
  scale: string[];
  pixels_in_region: number | null;
  missing_initial: number[] | null;
  filled_spatial: number[] | null;
  filled_temporal: number[] | null;
};

/** A pixel and its value on every day saved so far; null where it has none. */
export type Pixel = { row: number; col: number; lat: number; lon: number; values: (number | null)[] };

/**
 * How snow is read from a stored value. A pixel is under snow from `threshold` up (NDSI on 0
 * to 1) and above 0. As whole pixels it counts whole; with `intercept` and `slope`, for the
 * fraction `intercept + slope x NDSI` of it, or with `rate` `intercept + slope x e^(rate x
 * NDSI)`, kept in 0 to 1.
 */
export type Snow = { threshold: number; intercept?: number; slope?: number; rate?: number };

/**
 * The region on every day saved so far: mean value, area that holds a value, area under snow
 * as whole pixels and as snow fraction (km2); and the pixel with the highest mean value,
 * longitude and latitude.
 */
export type RegionSeries = { mean: (number | null)[]; valued_km2: number[]; snow_km2: number[]; fsc_km2: number[]; top: [number, number] | null };

/** The columns a region CSV can hold after its date, written in this order. */
export type Column =
  | "mean_ndsi_snow_cover" | "area_with_value_km2" | "area_under_snow_km2" | "share_under_snow_percent" | "fsc_area_km2" | "mean_fsc_percent"
  | "snow_cover_area_km2" | "n_pixels_roi" | "n_missing_initial" | "n_filled_spatial" | "n_filled_temporal";

/** A file written for another program: where it is, the days in it, and its size when that is worth saying. */
export type Saved = { file: string; days: number; megabytes?: number };

/** A newer version of SnowMapPy, the day it came out, and its notes in the small Markdown of the legal texts. */
export type NewVersion = { version: string; date: string | null; notes: string | null };
/** Where every version can be downloaded by hand (also in PAGES, main.rs). */
export const RELEASES = "https://github.com/Hbechri/snowmappy-desktop/releases/latest";

export interface Backend {
  /** A folder chosen in the system's dialog, or null if it was closed. */
  pickFolder(title: string): Promise<string | null>;
  /** A result chosen in the system's dialog: the .zarr itself, or the one result in the folder chosen. Null if it was closed. */
  pickResult(): Promise<string | null>;
  /** A .shp file chosen in the system's dialog, or null if it was closed. */
  pickShapefile(): Promise<string | null>;
  readRegion(path: string): Promise<Region>;
  account(): Promise<Account>;
  /** Opens Google's sign-in page in the browser and waits for it; `cancelSignIn` stops waiting. */
  signIn(): Promise<Account>;
  cancelSignIn(): Promise<void>;
  signOut(): Promise<Account>;
  /** Keeps the project once Earth Engine has answered under it. */
  setProject(project: string): Promise<Account>;
  /** With `own`, asks for the person's own sign-in file and signs in with it from now on; without, with SnowMapPy's again. Ends the sign-in held. */
  useClient(own: boolean): Promise<Account>;
  startRun(request: Request): Promise<string>;
  cancelRun(id: string): Promise<unknown>;
  resumeRun(id: string): Promise<unknown>;
  listRuns(): Promise<Run[]>;
  /** Remove a run that is not running from the list; with `result`, its result goes to the Recycle Bin first. */
  deleteRun(id: string, result: boolean): Promise<void>;
  /** Call `changed` whenever a run changes, whoever started it. Returns how to stop listening. */
  onRuns(changed: (runs: Run[]) => void): Promise<() => void>;
  showInFolder(path: string): Promise<void>;
  openResult(path: string): Promise<Result>;
  /**
   * The day `date` (ISO) of a result as a PNG that fits `map_bounds`; with `snow`, as snow fraction. Days are asked
   * for by date: a result that has taken this one's place since refuses those it does not hold.
   */
  renderDay(path: string, date: string, snow?: Snow): Promise<Blob>;
  /** The day with the largest area under snow, or null when no snow was seen. Reads every saved day. */
  snowiestDay(path: string): Promise<string | null>;
  /** Reads every saved day: slow on a long result, and kept by the backend until the result changes. */
  regionSeries(path: string, snow: Snow): Promise<RegionSeries>;
  /** The share of its days each pixel spent under snow, as a PNG like `renderDay`. */
  renderSnowDays(path: string, snow: Snow): Promise<Blob>;
  pixelAt(path: string, lon: number, lat: number): Promise<Pixel>;
  /** Where to save a file, chosen in the system's dialog, or null if it was closed. */
  pickSave(title: string, name: string, kind: string, extension: string): Promise<string | null>;
  /** The days from `first` to `last` (ISO dates, both included) of a result as one GeoTIFF with a band per day. */
  saveGeotiff(path: string, first: string, last: string, out: string, snow?: Snow): Promise<Saved>;
  /** The same days as one NetCDF file. */
  saveNetcdf(path: string, first: string, last: string, out: string, snow?: Snow): Promise<Saved>;
  /** The region day by day as a CSV file: the date, then the columns asked for; with `comma`, for a spreadsheet that uses decimal commas. */
  saveRegionCsv(path: string, snow: Snow, columns: Column[], comma: boolean, out: string): Promise<Saved>;
  /** One pixel day by day as a CSV file; with `snow`, its snow fraction too. */
  savePixelCsv(path: string, lon: number, lat: number, snow: Snow | undefined, comma: boolean, out: string): Promise<Saved>;
  /** Fractional snow cover as a Zarr store at `out`; with the run `job` kept up to date, it grows with the run. */
  saveFscZarr(path: string, snow: Snow, out: string, job?: string): Promise<Saved>;
  /** Switch a run's updates on or off. */
  setFollow(id: string, on: boolean): Promise<void>;
  /** The updates of a run, or of every run, have been seen. */
  markSeen(id?: string): Promise<void>;
  /** Every update of every run kept up to date, newest first. */
  updates(): Promise<Update[]>;
  /** Look for new days now instead of at the next check. */
  checkNow(): Promise<void>;
  /** Call `shown` when runs got new days. Returns how to stop listening. */
  onNotice(shown: (notice: Notice) => void): Promise<() => void>;
  /** The memory of this computer in MB, or null where it is not known. */
  computerMemory(): Promise<number | null>;
  /** Open a web page in the system browser: the backend opens only the pages it knows. */
  openLink(url: string): Promise<void>;
  /** Open the licences of the open-source software inside the app. */
  openNotices(): Promise<void>;
  /** The program an AI assistant starts to use SnowMapPy (the MCP server), whether it is installed, and which of the folders do not exist (any more). */
  assistantServer(folders: string[]): Promise<{ path: string; found: boolean; gone: string[] }>;
  /** Where runs are recorded. */
  jobsFolder(): Promise<string>;
  /** The newer version found last, or null. */
  versionFound(): Promise<NewVersion | null>;
  /** Ask GitHub now: null when this version is the newest. */
  lookForVersion(): Promise<NewVersion | null>;
  /** Download the version found, install it and open SnowMapPy again; `progress` gets percents. Comes back only when it failed. */
  installVersion(progress: (percent: number) => void): Promise<void>;
  /** Call `found` when a newer version is found. Returns how to stop listening. */
  onVersion(found: (version: NewVersion) => void): Promise<() => void>;
}

async function tauri(): Promise<Backend> {
  const { Channel, invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  return {
    pickFolder: (title) => invoke("pick_folder", { title }),
    pickResult: () => invoke("pick_result"),
    pickShapefile: () => invoke("pick_shapefile"),
    readRegion: (path) => invoke("read_region", { path }),
    account: () => invoke("ee_account"),
    signIn: () => invoke("ee_sign_in"),
    cancelSignIn: () => invoke("ee_cancel_sign_in"),
    signOut: () => invoke("ee_sign_out"),
    setProject: (project) => invoke("ee_set_project", { project }),
    useClient: (own) => invoke("ee_use_client", { own }),
    startRun: (request) => invoke("start_job", { request }),
    cancelRun: (id) => invoke("cancel_job", { id }),
    resumeRun: (id) => invoke("resume_job", { id }),
    listRuns: () => invoke("list_jobs"),
    deleteRun: (id, result) => invoke("delete_job", { id, result }),
    onRuns: (changed) => listen<Run[]>("jobs", (event) => changed(event.payload)),
    showInFolder: (path) => invoke("show_in_folder", { path }),
    openResult: (path) => invoke("open_store", { path }),
    renderDay: async (path, date, snow) => new Blob([await invoke<ArrayBuffer>("render_day", { path, date, snow })], { type: "image/png" }),
    snowiestDay: (path) => invoke("snowiest_day", { path }),
    regionSeries: (path, snow) => invoke("region_series", { path, snow }),
    renderSnowDays: async (path, snow) => new Blob([await invoke<ArrayBuffer>("render_snow_days", { path, snow })], { type: "image/png" }),
    pixelAt: (path, lon, lat) => invoke("pixel_at", { path, lon, lat }),
    assistantServer: (folders) => invoke("assistant_server", { folders }),
    jobsFolder: () => invoke("jobs_folder"),
    pickSave: (title, name, kind, extension) => invoke("pick_save", { title, name, kind, extension }),
    saveGeotiff: (path, first, last, out, snow) => invoke("save_geotiff", { path, first, last, out, snow }),
    saveNetcdf: (path, first, last, out, snow) => invoke("save_netcdf", { path, first, last, out, snow }),
    saveRegionCsv: (path, snow, columns, comma, out) => invoke("save_region_csv", { path, snow, columns, comma, out }),
    savePixelCsv: (path, lon, lat, snow, comma, out) => invoke("save_pixel_csv", { path, lon, lat, snow: snow ?? null, comma, out }),
    saveFscZarr: (path, snow, out, job) => invoke("save_fsc_zarr", { path, snow, out, job: job ?? null }),
    setFollow: (id, on) => invoke("set_follow", { id, on }),
    markSeen: (id) => invoke("mark_seen", { id: id ?? null }),
    updates: () => invoke("list_updates"),
    checkNow: () => invoke("check_now"),
    onNotice: (shown) => listen<Notice>("notice", (event) => shown(event.payload)),
    computerMemory: () => invoke("computer_memory_mb"),
    openLink: (url) => invoke("open_link", { url }),
    openNotices: () => invoke("open_notices"),
    versionFound: () => invoke("version_found"),
    lookForVersion: () => invoke("look_for_version"),
    installVersion: (progress) => invoke("install_version", { progress: new Channel(progress) }),
    onVersion: (found) => listen<NewVersion>("version", (event) => found(event.payload)),
  };
}

// Outside the app (the screens opened in a browser during development) a stand-in answers.
// It is left out of the built app.
export const backend: Backend =
  import.meta.env.DEV && !("__TAURI_INTERNALS__" in window) ? (await import("./mock")).mock : await tauri();
