import { ChevronLeft, ChevronRight, Download, FolderOpen, History, LoaderCircle, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { type ImageSource, Map as MapLibre, Marker, NavigationControl } from "maplibre-gl";
import { background, paper } from "./basemap";
import { backend, type Column, type Pixel, type Result, type Saved, type Snow } from "./api";
import { DateField } from "./Calendar";
import { Chart, commas } from "./Chart";
import { Fraction, Region } from "./Explore";
import { type Equation, formula, fraction, recommend, slug, snowOf } from "./fsc";
import { shareInMorocco } from "./morocco";
import { count, day, daysBetween, decimal, degrees, plusDays } from "./format";
import { size } from "./Meters";
import { Info, Long, Num, Opening, Message, Segmented, ShowInFolder } from "./ui";

const share = (counts: number[] | null, of: number | null) => (counts && of ? counts.map((c) => (100 * c) / of) : null);

const total = (counts: number[]) => counts.reduce((sum, c) => sum + c, 0);
const percent = (part: number, of: number) => `${of ? ((100 * part) / of).toFixed(part && part < of / 100 ? 1 : 0) : 0}\u202f%`;

/** The gaps over the whole result, as shares of all its pixel-days: how much had no clear view, and what filled it. */
function Totals(props: { missing: number[]; spatial: number[]; temporal: number[]; days: number; region: number }) {
  const all = props.days * props.region;
  return (
    <dl className="totals">
      <div>
        <dt>Without a clear view</dt>
        <dd>{percent(total(props.missing), all)}</dd>
      </div>
      <div>
        <dt>Filled by spatial correction</dt>
        <dd>{percent(total(props.spatial), all)}</dd>
      </div>
      <div>
        <dt>Filled by temporal correction</dt>
        <dd>{percent(total(props.temporal), all)}</dd>
      </div>
    </dl>
  );
}

/** What a save wrote, and a way to it; or why it failed. */
function SavedLine({ saved }: { saved: Saved | { problem: string } }) {
  if ("problem" in saved)
    return (
      <p className="problem" role="alert">
        <Message>{saved.problem}</Message>
      </p>
    );
  return (
    <div className="saved" role="status">
      Saved {count(saved.days)} {saved.days === 1 ? "day" : "days"}
      {saved.megabytes != null && `, ${saved.megabytes || "less than 0.01"} MB`}:{" "}
      <span className="path">
        <Long>{saved.file}</Long>
      </span>
      <ShowInFolder path={saved.file} />
    </div>
  );
}

/** Words for a screen reader, said once: they stay as they were first given. */
const Said = ({ text }: { text: string }) => useState(text)[0];

/** What is being saved from a result, or what its last save gave. */
type Save = { of: "days" | "pixel" | "fsc"; busy?: boolean; gave?: Saved | { problem: string } };
/** The save of each result, by its run and its path (a later run may write there): it goes on, and its end is told, while other pages are looked at. */
const saves = new Map<string, Save>();
const watchers = new Set<() => void>();
const watch = (changed: () => void) => {
  watchers.add(changed);
  return () => void watchers.delete(changed);
};
const told = (result: string, save?: Save) => {
  if (save) saves.set(result, save);
  else saves.delete(result);
  watchers.forEach((changed) => changed());
};

/** One day of the result over the background map. A click picks the pixel under it. */
function DayMap(props: { path: string; result: Result; step: number; snow?: Snow; snowDays: boolean; pixel: Pixel | null; onPick: (lon: number, lat: number) => void; onProblem: (text: string) => void; onShown: (step: number) => void; children: ReactNode }) {
  const { path, result, step, pixel, snowDays } = props;
  const snow = JSON.stringify(props.snow);
  const holder = useRef<HTMLDivElement>(null);
  const pick = useRef(props.onPick);
  pick.current = props.onPick;
  const [map, setMap] = useState<MapLibre | null>(null);
  const [offline, setOffline] = useState(false);
  const [west, south, east, north] = result.map_bounds;

  useEffect(() => {
    let made: MapLibre | undefined;
    let closed = false;
    background().then((style) => {
      if (closed) return;
      setOffline(!style);
      made = new MapLibre({
        container: holder.current!, style: style ?? paper, bounds: [west, south, east, north], fitBoundsOptions: { padding: 28 },
        dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true },
        cooperativeGestures: true, // the page scrolls past the map; Ctrl and the wheel zoom it
      });
      made.addControl(new NavigationControl({ showCompass: false }), "top-right");
      made.on("click", (e) => pick.current(e.lngLat.lng, e.lngLat.lat));
      // the day does not wait for the tiles of the background, which are slow to come on some lines
      made.once("style.load", () => closed || setMap(made!));
      // the credits, there once the tiles are, start folded behind their (i), over the scale otherwise
      made.once("load", () => holder.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
    });
    return () => {
      closed = true;
      made?.remove();
      setMap(null);
    };
  }, [path, west, south, east, north]);

  // the picture of the day, or of the snow days, drawn again when the result was opened again (an update may
  // have computed that day anew); an answer for a day the slider has already left is dropped
  useEffect(() => {
    if (!map) return;
    let left = false;
    (snowDays ? backend.renderSnowDays(path, props.snow!) : backend.renderDay(path, plusDays(result.first_day, step), props.snow)).then((png) => {
      if (left) return;
      props.onProblem("");
      const url = URL.createObjectURL(png);
      const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [[west, north], [east, north], [east, south], [west, south]];
      const source = map.getSource<ImageSource>("day");
      if (source) source.updateImage({ url, coordinates });
      else {
        map.addSource("day", { type: "image", url, coordinates });
        // over the roads of the background and under its place names, in the pixels of the grid
        const layers = map.getStyle().layers;
        const names = layers[layers.findLastIndex((layer) => layer.type !== "symbol") + 1]?.id;
        map.addLayer({ id: "day", type: "raster", source: "day", paint: { "raster-resampling": "nearest", "raster-fade-duration": 0, "raster-opacity": 0.9 } }, names);
      }
      // on screen with the first frame drawn once it is loaded; "idle" would wait for the background's tiles as well
      const drawn = () => {
        if (!map.isSourceLoaded("day")) return;
        map.off("render", drawn);
        URL.revokeObjectURL(url);
        if (left) return;
        holder.current?.setAttribute("data-shown", String(step));
        holder.current?.setAttribute("data-reading", snowDays ? "snow-days" : props.snow ? "fsc" : "ndsi");
        props.onShown(step);
      };
      map.on("render", drawn);
    }, (e) => left || props.onProblem(String(e)));
    return () => {
      left = true;
    };
  }, [map, path, result, step, snow, snowDays]);

  useEffect(() => {
    if (!map || !pixel) return;
    const mark = document.createElement("i");
    mark.className = "map-pixel";
    const marker = new Marker({ element: mark }).setLngLat([pixel.lon, pixel.lat]).addTo(map);
    return () => void marker.remove();
  }, [map, pixel]);

  return (
    <>
      <div className="map-frame">
        <div className="map" ref={holder} role="application" aria-label="Map of the day shown. Click a place to read its pixel; the same can be done with the longitude and latitude fields below." />
        {props.children}
      </div>
      {offline && <p className="note">The background map needs an internet connection (it comes from openfreemap.org). The result itself is shown without it.</p>}
    </>
  );
}

type Format = "geotiff" | "netcdf" | "csv";
const FORMATS: { value: Format; text: string }[] = [
  { value: "geotiff", text: "GeoTIFF" },
  { value: "netcdf", text: "NetCDF" },
  { value: "csv", text: "CSV of the region" },
];

/** The columns of a region CSV after its date, in the file's order, each with what it holds. */
const COLUMNS: { value: Column; text: string; counter?: boolean }[] = [
  { value: "mean_ndsi_snow_cover", text: "Mean NDSI snow cover of the pixels with a value, 0 to 100" },
  { value: "area_with_value_km2", text: "Area of the pixels with a value, km²" },
  { value: "area_under_snow_km2", text: "Area of the pixels from the NDSI threshold up, whole pixels, km²" },
  { value: "share_under_snow_percent", text: "That area as a share of the area with a value, %" },
  { value: "fsc_area_km2", text: "Each pixel's area times its snow fraction, summed, km²" },
  { value: "mean_fsc_percent", text: "Mean snow fraction of the pixels with a value, %" },
  { value: "snow_cover_area_km2", text: "Snow cover area at a nominal 0.25 km² for each pixel with a snow fraction above 0. For a true area, take the area columns" },
  { value: "n_pixels_roi", text: "Pixels in the region", counter: true },
  { value: "n_missing_initial", text: "Pixels without a clear view, before gap filling", counter: true },
  { value: "n_filled_spatial", text: "Pixels filled by the spatial correction", counter: true },
  { value: "n_filled_temporal", text: "Pixels filled by the temporal correction", counter: true },
];
/** The columns ticked, kept on this computer between saves: at first those of earlier versions. */
const ticked = {
  get: (): Column[] => {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem("snowmappy.columns") ?? "null");
      if (Array.isArray(kept)) return COLUMNS.map((c) => c.value).filter((c) => kept.includes(c));
    } catch {}
    return COLUMNS.slice(0, 4).map((c) => c.value);
  },
  set: (columns: Column[]) => localStorage.setItem("snowmappy.columns", JSON.stringify(columns)),
};

/**
 * A result on the map: the day chosen with the slider, the series of a pixel, and how many
 * gaps were filled day by day. `written` is the number of days a run has saved so far: while
 * it grows, the view follows the latest day until another day is chosen. `shapefile` is the
 * region the run was made for, when it is known: where it lies sets what is recommended.
 * `job` is that run, `follow` whether it is kept up to date, `adding` whether it is adding days,
 * `made` the id of the result it made: another one found in its place is not shown as its own.
 * A store of fractional snow cover, saved from a result, is shown as it is: percent, day by day.
 * A finished result opens on its snowiest day; `onOther` asks for another folder when this one holds no result.
 */
export default function ResultView({ path, written, live, shapefile, job, made, follow, adding, onOther }: { path: string; written?: number; live?: boolean; shapefile?: string; job?: string; made?: string; follow?: boolean; adding?: boolean; onOther?: () => void }) {
  const [result, setResult] = useState<Result | null>(null);
  const [problem, setProblem] = useState("");
  const [chosen, setChosen] = useState<number | null>(null);
  // once the person has chosen a day, the page does not move to another by itself
  const moved = useRef(false);
  const go = (to: number | null) => ((moved.current = true), setChosen(to));
  const [pixel, setPixel] = useState<Pixel | null>(null);
  const [finding, setFinding] = useState(true); // the region is being read for the pixel to show first
  const [place, setPlace] = useState({ lon: "", lat: "" });
  // the days to save: the day shown, until other dates are given
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const own = `${job} ${path}`;
  const kept = useSyncExternalStore(watch, () => saves.get(own));
  const saving = kept?.busy ? kept.of : null;
  const savedLine = (of: Save["of"]) => kept?.of === of && kept.gave && <SavedLine saved={kept.gave} />;
  const [format, setFormat] = useState<Format>("geotiff");
  const [columns, setColumns] = useState(ticked.get);
  const [comma, setComma] = useState(commas.get);
  const [wrong, setWrong] = useState(""); // why the place asked for has no pixel

  useEffect(() => {
    let left = false;
    backend.openResult(path).then((found) => !left && (setResult(found), setProblem("")), (e) => !left && setProblem(String(e)));
    return () => {
      left = true;
    };
  }, [path, written]);
  useEffect(() => {
    setChosen(null);
    moved.current = false;
    setPixel(null);
    setWrong("");
    setFinding(true);
    setPlace({ lon: "", lat: "" });
    setRange(null);
  }, [path]);

  // of two places asked for one after the other, the last one counts
  const asked = useRef(0);
  // a longitude or latitude being typed is not written over
  const typing = useRef(false);
  const pick = (lon: number, lat: number) => {
    const n = ++asked.current;
    const now = (tell: () => void) => n === asked.current && tell();
    return backend.pixelAt(path, lon, lat).then(
      (found) => now(() => (setPixel(found), typing.current || setPlace({ lon: found.lon.toFixed(5), lat: found.lat.toFixed(5) }), setWrong(""))),
      (e) => now(() => (setWrong(String(e)), setFinding(false))),
    );
  };
  const type = (part: Partial<typeof place>) => ((typing.current = true), setPlace({ ...place, ...part }));
  // until a pixel is chosen, the one with the highest mean value is shown
  const chosenPixel = useRef(false);
  const choose = (lon: number, lat: number) => ((chosenPixel.current = true), (typing.current = false), pick(lon, lat));
  useEffect(() => {
    chosenPixel.current = typing.current = false;
    asked.current++;
  }, [path]);
  // a pixel being watched during a run gains the days saved since, and those an update computed again
  const [lon, lat] = [pixel?.lon, pixel?.lat];
  useEffect(() => void (lon != null && lat != null && pick(lon, lat)), [result]);

  // how snow is read: the stored NDSI, or a fraction of each pixel from an equation; until one
  // is chosen, the threshold and equation recommended for where the region lies
  const [inMorocco, setInMorocco] = useState<number | null>(null);
  const bounds = result?.bounds.join();
  useEffect(() => {
    if (!result) return;
    let left = false;
    const fromExtent = () => !left && setInMorocco(shareInMorocco(result.bounds));
    if (shapefile) backend.readRegion(shapefile).then((r) => !left && setInMorocco(shareInMorocco(r.bounds, r.geometry)), fromExtent);
    else fromExtent();
    return () => {
      left = true;
    };
  }, [shapefile, bounds]);
  const advice = recommend((inMorocco ?? 0) > 0.5);
  const [ownEquation, setEquation] = useState<Equation | null>(null);
  const [ownThreshold, setThreshold] = useState<number | null>(null);
  const [equation, threshold] = [ownEquation ?? advice.equation, ownThreshold ?? advice.threshold];
  const [asFraction, setAsFraction] = useState(false);
  const [layer, setLayer] = useState<"day" | "snow-days">("day");
  // the Fraction panel's reading, whatever the map shows: the map as FSC or as snow days (which read
  // the threshold only), the region and the files that hold FSC use it, so the backend reads the region once
  const panel = snowOf(equation, threshold);

  // a store of fractional snow cover holds percent already: there is no NDSI in it to read, and no region panel,
  // which finds the day the others open on
  const isFraction = result?.variable === "fractional_snow_cover";
  const firstDay = result?.first_day;
  useEffect(() => {
    if (!isFraction) return;
    let left = false;
    backend.snowiestDay(path).then((date) => date && !left && !moved.current && setChosen(daysBetween(firstDay!, date)), () => {});
    return () => {
      left = true;
    };
  }, [path, isFraction, firstDay]);

  // playing: the next day once the picture of this one is on the map, up to the latest
  const latest = (result?.written ?? 1) - 1;
  const step = Math.min(chosen ?? latest, latest);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [shown, setShown] = useState(-1);
  useEffect(() => {
    if (!playing || shown !== step) return;
    const timer = setTimeout(() => setChosen(step + 1 >= latest ? null : step + 1), 350 / speed);
    return () => clearTimeout(timer);
  }, [playing, shown, step, latest, speed]);
  useEffect(() => void (chosen == null && setPlaying(false)), [chosen]);

  if (!result)
    return problem ? (
      <>
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
        {onOther && (
          <p>
            <button type="button" className="btn" onClick={onOther}>
              <FolderOpen aria-hidden="true" />
              Choose another folder
            </button>
          </p>
        )}
      </>
    ) : (
      <Opening />
    );
  if (made && result.id && result.id !== made)
    return (
      <p className="notice">
        <History aria-hidden="true" />
        <span>This run's result is no longer in its folder: another one has been saved there since. Open a result, on the left, shows it.</span>
      </p>
    );
  if (result.written === 0) return <p className="note">No day is saved yet. The map appears with the first saved days.</p>;

  const today = plusDays(result.first_day, step);
  const region = result.pixels_in_region;
  const [filledSpatial, filledTemporal, missing] = [share(result.filled_spatial, region), share(result.filled_temporal, region), share(result.missing_initial, region)];
  const read = (stored: number | null) => (asFraction ? ((f) => (f == null ? null : 100 * f))(fraction(equation, threshold, stored)) : stored);
  // until the pixel to show first is found, one of zeros keeps the place of its chart
  const charted: Pixel | null = pixel ?? (finding && !live && !isFraction ? { row: 0, col: 0, lon: result.bounds[0], lat: result.bounds[1], values: new Array(result.written).fill(0) } : null);
  const value = charted ? read(charted.values[step] ?? null) : null;
  const inPercent = isFraction || asFraction;
  const what = inPercent ? "Fractional snow cover" : "NDSI snow cover";
  const unit = inPercent ? "\u202f%" : "";
  const title = layer === "snow-days" ? "Snow days" : live ? `${what} so far` : `${what}, day by day`;

  const lastSaved = plusDays(result.first_day, latest);
  const { from, to } = range ?? { from: today, to: today };
  const [first, last] = [daysBetween(result.first_day, from), daysBetween(result.first_day, to)];
  const rangeFits = first >= 0 && first <= last && last <= latest; // false too for a date half typed
  // a NetCDF file holds every value as it is, 4 bytes each: worth saying before it is saved once it is large
  const megabytes = (4 * result.rows * result.cols * (last - first + 1)) / 1e6;
  const name = (path.split(/[\\/]/).filter(Boolean).pop() ?? "result").replace(/\.zarr$/, "");
  const save = async (of: Save["of"], pick: () => Promise<string | null>, write: (out: string) => Promise<Saved>) => {
    if (saving) return;
    told(own);
    try {
      const out = await pick();
      if (!out) return;
      told(own, { of, busy: true });
      told(own, { of, gave: await write(out) });
    } catch (e) {
      told(own, { of, gave: { problem: String(e) } });
    }
  };
  const saveFile = (of: "days" | "pixel", title: string, file: string, kind: string, write: (out: string) => Promise<Saved>) =>
    save(of, () => backend.pickSave(title, file, kind, file.split(".").pop()!), write);
  const reading = `${slug(equation)}_${threshold}`;
  const stem = asFraction ? `${name}_FSC_${reading}` : name;
  const days = `${from}${to === from ? "" : `_${to}`}`;
  const saveDays = () =>
    format === "geotiff"
      ? saveFile("days", "Save as GeoTIFF", `${stem}_${days}.tif`, "GeoTIFF", (out) => backend.saveGeotiff(path, from, to, out, asFraction ? panel : undefined))
      : format === "netcdf"
        ? saveFile("days", "Save as NetCDF", `${stem}_${days}.nc`, "NetCDF", (out) => backend.saveNetcdf(path, from, to, out, asFraction ? panel : undefined))
        : saveFile("days", "Save the region as CSV", `${name}_region_${reading}.csv`, "CSV", (out) => backend.saveRegionCsv(path, panel, chosenColumns, commas.get(), out));
  const savePixel = (p: Pixel) =>
    saveFile("pixel", "Save this pixel as CSV", `${stem}_pixel_${p.lat.toFixed(4)}_${p.lon.toFixed(4)}.csv`, "CSV", (out) => backend.savePixelCsv(path, p.lon, p.lat, asFraction ? panel : undefined, commas.get(), out));
  // a Zarr store is a folder: the folder it goes in is chosen, its name made from the reading
  const saveZarr = () =>
    save("fsc", () => backend.pickFolder("Where to save fractional snow cover as Zarr"), (folder) =>
      backend.saveFscZarr(path, panel, `${folder.replace(/[\\/]$/, "")}\\${name}_FSC_${reading}.zarr`, job));
  const counters = result.missing_initial != null && result.pixels_in_region != null;
  const tick = (column: Column, on: boolean) => {
    const next = COLUMNS.map((c) => c.value).filter((c) => (c === column ? on : columns.includes(c)));
    setColumns(next);
    ticked.set(next);
  };
  const chosenColumns = columns.filter((c) => counters || !COLUMNS.find((k) => k.value === c)!.counter);

  return (
    <div className="result">
      <section className="card wide">
        <header className="card-head">
          <h2 aria-label={title}>
            {title}
            <Info about="the map">
              {layer === "snow-days" ? (
                <p>
                  <b>Snow days</b>: the share of the days with a value on which each pixel was under snow, counted from NDSI {threshold} up.
                </p>
              ) : isFraction ? (
                <p>
                  <b>Fractional snow cover</b>: the share of each pixel under snow, as it was saved in this folder. The region's numbers and other equations are on the page of the result it was made from.
                </p>
              ) : asFraction ? (
                <p>
                  <b>Fractional snow cover</b>: the share of each pixel under snow, from its NDSI and the equation chosen below.
                </p>
              ) : (
                <p>
                  <b>NDSI snow cover</b>: the MODIS snow index of each pixel, 0 to 100, with the cloud gaps filled. The darker the blue, the more snow.
                </p>
              )}
              {layer === "day" && !isFraction && <p>Show FSC reads every pixel through the equation chosen under Fractional snow cover; the stored values stay NDSI.</p>}
              <p>Below 1,000 m every pixel is written as 0, snow-free, whatever the satellites saw: the published method was made for mountains. A 0 there does not mean that no snow was seen.</p>
              <p>The background map shows through where a pixel has no value. Click a place to read its pixel. Ctrl and the wheel zoom{layer === "day" && "; the arrow keys on the slider step a day"}.</p>
            </Info>
          </h2>
          <div className="head-tools">
            {layer === "day" && !isFraction && (
              <Segmented label="How snow is read on the map, the charts and saved files" value={asFraction ? "fsc" : "ndsi"} onChange={(v) => setAsFraction(v === "fsc")}
                options={[{ value: "ndsi", text: "Show NDSI" }, { value: "fsc", text: "Show FSC" }]} />
            )}
            {!live && !isFraction && <Segmented label="What the map shows" value={layer} onChange={(next) => (setPlaying(false), setLayer(next))} options={[{ value: "day", text: "One day" }, { value: "snow-days", text: "Snow days" }]} />}
          </div>
        </header>
        <DayMap path={path} result={result} step={step} snow={asFraction || layer === "snow-days" ? panel : undefined} snowDays={layer === "snow-days"} pixel={pixel} onPick={choose} onProblem={setProblem} onShown={setShown}>
          <output className="day-date" htmlFor="day-slider" aria-live="off">
            {layer === "snow-days" ? `${day(result.first_day)} to ${day(lastSaved)}` : day(today)}
          </output>
          <div className="scale">
            <span>{layer === "day" && !inPercent ? "NDSI 0" : "0\u202f%"}</span>
            <i style={{ background: `linear-gradient(to right, ${result.scale.join(", ")})` }} />
            <span>{layer === "day" && !inPercent ? "100" : "100\u202f%"}</span>
          </div>
        </DayMap>
        {layer === "day" && (
          <div className="day">
            <div className="day-step">
              <button type="button" className="btn round quiet" aria-label="The day before" disabled={step < 1} onClick={() => (setPlaying(false), go(step - 1))}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" className="btn primary round" aria-label={playing ? "Pause" : "Play the days"} disabled={latest < 1}
                onClick={() => (playing ? setPlaying(false) : (go(step >= latest ? 0 : step), setPlaying(true)))}>
                {playing ? <Pause key="pause" aria-hidden="true" /> : <Play key="play" aria-hidden="true" />}
              </button>
              <button type="button" className="btn round quiet" aria-label="The day after" disabled={step >= latest} onClick={() => (setPlaying(false), go(step + 1 >= latest ? null : step + 1))}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
            <input id="day-slider" type="range" min={0} max={latest} value={step} aria-label="Day shown on the map" aria-valuetext={day(today)}
              style={{ "--at": `${latest ? (100 * step) / latest : 100}%` } as React.CSSProperties}
              onChange={(e) => (setPlaying(false), go(Number(e.target.value) === latest ? null : Number(e.target.value)))} />
            <p className="day-ends">
              <span>{day(result.first_day)}</span>
              <span>
                {day(plusDays(result.first_day, latest))}
                {result.written < result.days && `, ${count(result.written)} of ${count(result.days)} days saved`}
              </span>
            </p>
            <Segmented label="Playing speed" value={speed} onChange={setSpeed} options={[0.5, 1, 2, 4].map((times) => ({ value: times, text: `${times}×` }))} />
          </div>
        )}
      </section>
      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}

      <section className={filledSpatial && filledTemporal && missing ? "card" : "card wide"}>
        {charted ? (
          <Chart waiting={!pixel}
            title={`${what} at one pixel`} note={`${degrees(charted.lat, "N", "S")}, ${degrees(charted.lon, "E", "W")}${chosenPixel.current ? "" : ", the highest mean of the region"}, on ${day(today)}`}
            now={value == null ? "no value" : <Num value={value} digits={Number.isInteger(value) ? 0 : 1} format={(n) => `${n}${unit}`} />}
            first={result.first_day} unit={unit} series={[{ name: what, color: "var(--indigo)", values: asFraction ? charted.values.map(read) : charted.values }]} picked={step} onPick={go}
          />
        ) : (
          <div className="chart">
            <h2>{what} at one pixel</h2>
            <p className="note">Click the map to follow one pixel.</p>
          </div>
        )}
        <form className="place"
          onSubmit={(e) => {
            e.preventDefault();
            const [lon, lat] = [decimal(place.lon), decimal(place.lat)];
            if (Number.isFinite(lon) && Number.isFinite(lat)) choose(lon, lat);
            else setWrong("Type the longitude and the latitude in decimal degrees, west and south with a minus sign, like -7.95 and 31.07");
          }}>
          <label className="field">
            <span className="field-label">Longitude</span>
            <input type="text" inputMode="decimal" value={place.lon} onChange={(e) => type({ lon: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Latitude</span>
            <input type="text" inputMode="decimal" value={place.lat} onChange={(e) => type({ lat: e.target.value })} />
          </label>
          <div className="actions">
            <button type="submit" className="btn">
              Show this pixel
            </button>
            {charted && (
              <button type="button" className="btn" disabled={!pixel} aria-disabled={saving !== null || undefined} onClick={() => savePixel(charted)}>
                {saving === "pixel" ? <LoaderCircle className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                {saving === "pixel" ? "Saving" : "Save as CSV"}
              </button>
            )}
          </div>
          <p className="sr" role="status">
            {chosenPixel.current && pixel && (
              <Said key={`${pixel.row} ${pixel.col}`} text={`${what} ${value == null ? "no value" : `${+value.toFixed(1)}${unit}`} on ${day(today)} at ${degrees(pixel.lat, "N", "S")}, ${degrees(pixel.lon, "E", "W")}`} />
            )}
          </p>
          {wrong && (
            <p className="problem" role="alert">
              <Message>{wrong}</Message>
            </p>
          )}
          {pixel?.values.every((v) => v == null) && <p className="note">This pixel has no value on any saved day: it lies outside your region, is water, or had no clear view on any day.</p>}
          {savedLine("pixel")}
        </form>
      </section>

      {filledSpatial && filledTemporal && missing && (
        <section className="card gaps">
          <Chart
            title="Gaps filled each day" first={result.first_day} stacked bars picked={step} onPick={go}
            info={
              <>
                <p>
                  The share of the region's pixels that had no clear view on a day (cloud, night, water, missing data), as a pale bar, and how they were filled: by the <b>spatial correction</b> on
                  the same day, or by the <b>temporal correction</b> from the days around it.
                </p>
                <p>The regional snowline fills only on days with more than 10 pixels at the full value of 100 and less than 60 % of the ground above 1,000 m hidden. On other days it fills nothing, so a low share, even 0 %, is normal.</p>
                <p>The three totals below are for all saved days together: each is a share of all the region's pixels on all those days.</p>
                <p>Zoom with the buttons, or Ctrl and the wheel; drag a zoomed chart sideways. Click a day to show it on the map and in the table.</p>
              </>
            }
            series={[
              { name: "Spatial correction", color: "var(--teal-deep)", values: filledSpatial },
              { name: "Temporal correction", color: "var(--periwinkle)", values: filledTemporal },
            ]}
            over={{ name: "Without a clear view", color: "var(--ink)", values: missing }}
          />
          <Totals missing={result.missing_initial!} spatial={result.filled_spatial!} temporal={result.filled_temporal!} days={missing.length} region={region!} />
        </section>
      )}

      {!live && !isFraction && (
        <Region path={path} result={result} snow={panel} asFraction={asFraction} step={step} onPick={(to) => (setLayer("day"), go(to))}
          onTop={(top, peak) => {
            if (!top) return setFinding(false);
            if (!chosenPixel.current) pick(...top);
            // once, when the region is first read: its last day may lie in summer. A run kept up to date stays on its newest day
            if (!follow && !moved.current && peak != null) setChosen(peak);
            moved.current = true;
          }} />
      )}
      {!isFraction && (
        <Fraction equation={equation} threshold={threshold} at={pixel?.values[step] ?? null} inMorocco={inMorocco}
          onEquation={(e) => (setEquation(e), setAsFraction(true))} onThreshold={setThreshold}
          save={
            <div className="fsc-zarr">
              <small>{adding ? "Once the run has added its days." : follow ? "It grows with the run." : "A copy of the days saved now."}</small>
              <button type="button" className="btn" disabled={adding} aria-disabled={saving !== null || undefined} onClick={saveZarr}>
                {saving === "fsc" ? <LoaderCircle className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                {saving === "fsc" ? "Saving" : "Save as Zarr"}
              </button>
            </div>
          }>
          {savedLine("fsc")}
        </Fraction>
      )}

      <section className="card wide" id="other-formats" tabIndex={-1} aria-labelledby="formats">
        <header className="card-head">
          <h2 id="formats" aria-label="Save in other formats">
            Save in other formats
            <Info about="the formats">
              <p>
                <b>GeoTIFF</b>: for QGIS, ArcGIS and other map programs, a band for each day.
              </p>
              <p>
                <b>NetCDF</b>: for Python, R, Panoply and CDO, the days on a time axis with CF names and units.
              </p>
              {!isFraction && (
                <p>
                  <b>CSV of the region</b>: a line per day with the columns ticked, for a spreadsheet. Its name says the equation and the NDSI threshold. If your spreadsheet shows everything in one column, tick Decimal comma (copied tables then have it too), or import the file: in Excel, Data, From Text/CSV.
                </p>
              )}
              <p>{isFraction ? "Both hold fractional snow cover in percent, as it was saved in this folder." : asFraction ? "GeoTIFF and NetCDF hold fractional snow cover in percent, from the equation and the NDSI threshold chosen above." : "GeoTIFF and NetCDF hold the stored NDSI values. Show FSC, above the map, saves fractional snow cover instead."}</p>
            </Info>
          </h2>
          <Segmented label="Format" value={format} onChange={setFormat} options={FORMATS.filter((f) => !isFraction || f.value !== "csv")} />
        </header>
        <form className="save" onSubmit={(e) => (e.preventDefault(), saveDays())}>
          {format === "csv" ? (
            <fieldset className="field">
              <legend className="field-label">Columns</legend>
              <div className="checks">
                <label className="check" data-disabled="">
                  <input type="checkbox" checked disabled />
                  <span>
                    The day, always first
                    <code>date</code>
                  </span>
                </label>
                {COLUMNS.map((c) => (
                  <label key={c.value} className="check" data-disabled={(c.counter && !counters) || undefined}>
                    <input type="checkbox" checked={chosenColumns.includes(c.value)} disabled={c.counter && !counters} onChange={(e) => tick(c.value, e.target.checked)} />
                    <span>
                      {c.text}
                      <code>{c.value}</code>
                    </span>
                  </label>
                ))}
              </div>
              <label className="check">
                <input type="checkbox" checked={comma} onChange={(e) => (setComma(e.target.checked), commas.set(e.target.checked))} />
                <span>Decimal comma, for a spreadsheet set to French, German or Spanish</span>
              </label>
              {!counters && <p className="note">This result holds no pixel counts, so the last four columns cannot be saved from it.</p>}
              <p className="note">
                Every saved day, {day(result.first_day)} to {day(lastSaved)}. Snow counts from NDSI {threshold} up; the snow fraction comes from {equation.name}, {formula(equation)}.
              </p>
            </fieldset>
          ) : (
            <>
              <DateField label="From" min={result.first_day} max={lastSaved} value={from} range={[from, to]} onChange={(d) => setRange({ from: d, to: d > to ? d : to })} />
              <DateField label="To" min={from} max={lastSaved} value={to} range={[from, to]} onChange={(d) => setRange({ from, to: d })} />
              <button type="button" className="btn" disabled={from === result.first_day && to === lastSaved} onClick={() => setRange({ from: result.first_day, to: lastSaved })}>
                All days
              </button>
            </>
          )}
          <button type="submit" className="btn primary" disabled={format === "csv" ? !chosenColumns.length : !rangeFits} aria-disabled={saving !== null || undefined}>
            {saving === "days" ? <LoaderCircle className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            {saving === "days" ? "Saving" : `Save ${asFraction && format !== "csv" ? "FSC " : ""}as ${FORMATS.find((f) => f.value === format)!.text.replace(" of the region", "")}`}
          </button>
        </form>
        {format === "netcdf" && rangeFits && megabytes >= 100 && <p className="note">The file takes about {size(megabytes)}.</p>}
        {savedLine("days")}
      </section>
    </div>
  );
}
