import { Check, Eraser, KeyRound, Play, TriangleAlert, X } from "lucide-react";
import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import type { Geometry } from "geojson";
import { backend, type Account, type Method, type Region, type Run, type Spatial } from "./api";
import { AFTER_TERRA, TERRA_LAST, count, day, daysBetween, degrees, plusDays } from "./format";
import { DateField } from "./Calendar";
import { Info, Long, Message, defaults } from "./ui";

/** MODIS Terra starts on 2000-02-24; a run needs 6 days at least (3 before and 2 after each day). */
const FIRST = "2000-02-24";
const today = () => new Date().toISOString().slice(0, 10);
const RegionMap = lazy(() => import("./RegionMap"));
const between = (from: number, to: number, positive: string, negative: string) => `${degrees(from, positive, negative, 2)} to ${degrees(to, positive, negative, 2)}`;

/** The area of a ring on a sphere of the Earth's mean radius, in km² (the spherical excess of its edges). */
const ringKm2 = (ring: number[][]) => {
  const rad = Math.PI / 180;
  let sum = 0;
  for (let i = 1; i < ring.length; i++) sum += (ring[i][0] - ring[i - 1][0]) * rad * (2 + Math.sin(ring[i - 1][1] * rad) + Math.sin(ring[i][1] * rad));
  return Math.abs((sum * 6371 * 6371) / 2);
};
const areaKm2 = (g: Geometry): number =>
  g.type === "Polygon" ? ringKm2(g.coordinates[0]) - g.coordinates.slice(1).reduce((holes, r) => holes + ringKm2(r), 0)
    : g.type === "MultiPolygon" ? g.coordinates.reduce((sum, p) => sum + areaKm2({ type: "Polygon", coordinates: p }), 0) : 0;
/** A name for a run made from another, that no run has: "valley" gives "valley_2", "valley_2" "valley_3"; a year stays ("valley_2019_2"). */
const nextName = (name: string, taken: string[]) => {
  const [, stem, n] = /^(.*?)(?:_(\d{1,2}))?$/.exec(name)!;
  let next = n ? Number(n) + 1 : 2;
  while (taken.includes(`${stem}_${next}`.toLowerCase())) next++;
  return `${stem}_${next}`;
};
/** SRTM, the elevation of every run, covers the land between these latitudes. */
const [SOUTH, NORTH] = [-56, 60];
/** Why a region cannot be computed at all, if so: no elevation anywhere, or a box of more pixels than a run takes (see the engine's `grid`). */
const refusal = ([west, south, east, north]: Region["bounds"]) =>
  south > NORTH || north < SOUTH
    ? "There is no elevation for this region: SnowMapPy uses SRTM, which covers the land from 56° S to 60° N. Choose a region inside these latitudes."
    : ((east - west) * (north - south)) / 0.004633127165279166 ** 2 > 25e6
      ? "This region is too large for one run. A run takes a box of up to about 23° by 23°, some 2,500 km: split the region into smaller ones."
      : "";

type Option<T> = { value: T; title: string; text: string; disabled?: boolean; recommended?: boolean };

function Choice<T extends string>(props: { legend: string; name: string; value: T; onChange: (value: T) => void; options: Option<T>[] }) {
  return (
    <fieldset className="choice">
      <legend>
        {props.legend}
        <Info about={props.legend.toLowerCase()}>
          {props.options.map((o) => (
            <p key={o.value}>
              <b>{o.title}</b>: {o.text}
            </p>
          ))}
        </Info>
      </legend>
      <div className="tiles">
        {props.options.map((o) => (
          <label key={o.value} className="tile" data-disabled={o.disabled || undefined}>
            <input type="radio" name={props.name} checked={props.value === o.value} disabled={o.disabled} onChange={() => props.onChange(o.value)} />
            <b>{o.title}</b>
            {o.recommended && <span className="tag" data-recommended="">Recommended</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A file or folder chosen in the system's dialog, shown with the button that chooses it. */
function Picked(props: { label: string; value: string; empty: string; button: string; onPick: () => void; children?: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <div className="folder">
        <output className="path">
          <Long>{props.value || props.empty}</Long>
        </output>
        <button type="button" className="btn" onClick={props.onPick}>
          {props.value ? `Change ${props.button}` : `Choose ${props.button}`}
        </button>
      </div>
      {props.children}
    </div>
  );
}

/** A step of the form: a panel with its name. */
function Step(props: { title: string; info?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <h2 aria-label={props.title}>
        {props.title}
        {props.info && <Info about={props.title.toLowerCase()}>{props.info}</Info>}
      </h2>
      <div>{props.children}</div>
    </section>
  );
}

const METHODS: Option<Method>[] = [
  { value: "nearest", title: "Nearest neighbour", recommended: true, text: "A gap takes the value of the last clear day before it in the 6-day window, or of the first one after it. Values stay whole numbers." },
  { value: "linear", title: "Linear interpolation", text: "A gap takes the value on the straight line between the last clear day before it and the first one after it in the 6-day window. With clear days on one side only, it takes the value of the nearest of them." },
  { value: "cubic", title: "Cubic spline", text: "A gap takes the value on a smooth cubic curve when its 6-day window holds at least four clear days. With fewer, it is filled as in linear interpolation." },
];
const SPATIALS: Option<Spatial>[] = [
  { value: "elevation_mean", title: "Regional snowline", recommended: true, text: "A cloudy pixel becomes full snow when it lies above the day's snowline: the mean elevation of that day's pixels at the full value of 100. It works only on days with more than 10 such pixels and with less than 60 % of the ground above 1,000 m hidden." },
  { value: "neighbor_based", title: "Local snowline", text: "A cloudy pixel at 1,000 m or higher becomes full snow when it lies above the mean elevation of the pixels at the full value of 100 within two pixels of it (a 5 × 5 window)." },
  { value: "none", title: "None", text: "Only the step over time fills gaps." },
];

/** The form of a run. With `from`, it starts from the settings of that run, to change and run again; `runs` are those whose names are taken. */
export function NewRun({ account, runs, onStarted, onAccount, onClear, from: earlier }: { account: Account | null; runs: Run[]; onStarted: (id: string) => void; onAccount: () => void; onClear: () => void; from?: Run }) {
  const before = earlier?.request;
  const [shapefile, setShapefile] = useState(before?.shapefile ?? "");
  const [region, setRegion] = useState<Region | null>(null);
  const [from, setFrom] = useState(before?.start ?? "");
  const [to, setTo] = useState(before?.end ?? "");
  // kept up to date: no end, and a stop date (the last day added) if one is wanted
  const [follow, setFollow] = useState(!!before?.follow);
  const [until, setUntil] = useState(before?.until ?? "");
  const [outDir, setOutDir] = useState(() => before?.out_dir ?? defaults.get().outDir ?? "");
  const [name, setName] = useState(() => (before ? nextName(before.name, runs.map((r) => r.request.name.toLowerCase())) : ""));
  const [method, setMethod] = useState<Method>(before?.method ?? "nearest");
  const [spatial, setSpatial] = useState<Spatial>(before?.spatial ?? "elevation_mean");
  const [whole, setWhole] = useState(before?.dtype === "uint8");
  const [gentle, setGentle] = useState(() => (before ? before.threads > 0 : !!defaults.get().gentle));
  // the file being looked at in the drawer, before it becomes the region
  const [looking, setLooking] = useState<{ path: string; region?: Region; problem?: string } | null>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [problem, setProblem] = useState("");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    // the earlier run's region file, read again: if it moved, the region is chosen anew
    if (before?.shapefile) backend.readRegion(before.shapefile).then(setRegion, () => setShapefile(""));
  }, []);
  // "Replace the existing result" was said of one name in one folder
  useEffect(() => {
    setOverwrite(false);
    setProblem("");
  }, [name, outDir]);

  const pickRegion = async () => {
    const picked = await backend.pickShapefile();
    if (!picked) return;
    setLooking({ path: picked });
    if (!drawer.current?.open) drawer.current?.showModal();
    try {
      const r = await backend.readRegion(picked);
      setLooking((now) => (now?.path === picked ? { path: picked, region: r, problem: refusal(r.bounds) } : now));
    } catch (e) {
      setLooking((now) => (now?.path === picked ? { path: picked, problem: String(e) } : now));
    }
  };
  const useRegion = () => {
    if (!looking?.region || looking.problem) return;
    setShapefile(looking.path);
    setRegion(looking.region);
    if (!name || name === region?.name) setName(looking.region.name);
    drawer.current?.close();
  };
  const first = looking?.region?.geometry.features.find((f) => f.properties?.first);
  const pickOut = async () => {
    const folder = await backend.pickFolder("Where to save the result");
    if (folder) setOutDir(folder);
  };

  // the end date is left out, as in the Python package
  const span = from && to ? daysBetween(from, to) : 0;
  // a run kept up to date starts far enough back for Earth Engine to have the days its first day needs
  const latestFrom = plusDays(today(), -10);
  const datesProblem =
    !from || (!follow && !to)
      ? ""
      : from < FIRST
        ? `MODIS starts on ${day(FIRST)}.`
        : follow
          ? from > latestFrom
            ? `A run kept up to date starts at least 10 days back, so that Earth Engine already has its first days: in From, choose ${day(latestFrom)} or an earlier day.`
            : until && until < plusDays(from, 3)
              ? `Stop after must be at least 3 days after From: choose ${day(plusDays(from, 3))} or later.`
              : ""
          : to > today()
            ? "The end is in the future."
            : span < 6
              ? "The end must be 6 days after the start at least: each day of the result needs 3 days before it and 2 after."
              : "";
  // the newest days may not be there yet: the result then ends with those that are
  const recent = !follow && to > plusDays(today(), -10);
  const ready = !!(account?.signed_in && account.project);
  const missing = !account?.signed_in
    ? "Sign in to Earth Engine first"
    : !account.project
      ? "Choose a Cloud project first"
      : !region
        ? "Choose the region"
        : !from || (!follow && !to) || datesProblem
          ? "Choose the dates"
          : !outDir
            ? "Choose where to save the result"
            : !name.trim()
              ? "Give the result a name"
              : "";

  const start = async () => {
    setStarting(true);
    setProblem("");
    try {
      const cores = navigator.hardwareConcurrency || 2;
      onStarted(
        await backend.startRun({
          shapefile, start: from, ...(follow ? { follow: true, until: until || undefined } : { end: to }), out_dir: outDir, name: name.trim(), method, spatial,
          dtype: whole && method === "nearest" ? "uint8" : "float16",
          threads: gentle ? Math.max(1, Math.floor(cores / 2)) : 0,
          overwrite,
        }),
      );
    } catch (e) {
      setProblem(String(e));
    } finally {
      setStarting(false);
    }
  };

  return (
    <form
      className="page new"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing && !starting) start();
      }}
    >
      <header className="page-head">
        <div>
          <h1 aria-label="New run">
            New run
            <Info about="a run">
              <p>A run downloads daily MODIS snow cover (Terra and Aqua) from Earth Engine for your region, fills its cloud gaps, and saves one result folder (.zarr).</p>
            </Info>
          </h1>
          {before && (
            <p>
              From the settings of <Long>{before.name}</Long>. Change what you need; the earlier run and its result stay as they are, unless you replace the result.
            </p>
          )}
        </div>
        {(before || shapefile || from || to || name) && (
          <div className="actions">
            <button type="button" className="btn quiet" onClick={onClear}>
              <Eraser aria-hidden="true" />
              Clear the form
            </button>
          </div>
        )}
      </header>

      {account && !ready && (
        <p className="notice">
          <KeyRound aria-hidden="true" />
          <span>{account.signed_in ? "Runs are made under a Cloud project registered for Earth Engine. Choose yours to start." : account.email ? "Your Google sign-in has ended. Sign in again to start a run." : "Runs download MODIS from Earth Engine with your Google account. Sign in to start."}</span>
          <button type="button" className="btn" onClick={onAccount}>
            {account.signed_in ? "Choose a project" : "Sign in"}
          </button>
        </p>
      )}

      <div className="new-form">
        <Step title="Region" info={
          <>
            <p>A shapefile (.shp) in any coordinate system. When the file holds several shapes, the first one sets the region.</p>
            <p>SnowMapPy uses SRTM elevation, which covers the land from 56° S to 60° N: pixels beyond that stay empty.</p>
          </>
        }>
          <Picked label="Shapefile" value={shapefile} empty="No file chosen" button="file" onPick={pickRegion}>
            {region && (
              <p className="found">
                {region.name}: {region.features === 1 ? "1 shape" : `the first of ${count(region.features)} shapes`}, {between(region.bounds[1], region.bounds[3], "N", "S")},{" "}
                {between(region.bounds[0], region.bounds[2], "E", "W")}.
              </p>
            )}
          </Picked>
        </Step>

        <Step title="Dates" info={
          <>
            <p>Each day needs 3 days before it and 2 after, so the result is 5 days shorter than the dates. The last date itself is not downloaded. Days past the latest image in Earth Engine are left out.</p>
            <p><b>Keep up to date</b>: the run has no end and adds new days as Earth Engine gets them. It starts at least 10 days back, so that its first days are already there.</p>
          </>
        }>
          <label className="switch">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            <span>
              <b>Keep up to date</b>
            </span>
          </label>
          <div className="dates">
            <DateField label="From" value={from} min={FIRST} max={follow ? latestFrom : today()} onChange={setFrom} range={[from, follow ? "" : to]} />
            {!follow && <DateField label="To (not included)" value={to} min={from ? plusDays(from, 6) : FIRST} max={today()} onChange={setTo} range={[from, to]} />}
          </div>
          {datesProblem ? (
            <p className="problem" role="alert">
              {datesProblem}
            </p>
          ) : follow ? (
            <p className="note">
              The result runs to 3 days before the newest MODIS day in Earth Engine, which is most often 4 to 6 days old and at times weeks, then grows as days arrive. SnowMapPy then starts with Windows and checks for new days every 6 hours.
            </p>
          ) : (
            span >= 6 && (
              <p className="found">
                {count(span)} days. The result covers {day(plusDays(from, 3))} to {day(plusDays(to, -3))}
                {recent && ", or fewer days: the newest MODIS day in Earth Engine is most often 4 to 6 days old"}.
              </p>
            )
          )}
          {from && !datesProblem && (follow || to > plusDays(TERRA_LAST, 1)) && <p className="note">{AFTER_TERRA}</p>}
        </Step>

        <Step title="Result">
          <Picked label="Save in" value={outDir} empty="No folder chosen" button="folder" onPick={pickOut} />
          <label className="field">
            <span className="field-label">Name</span>
            <span className="named">
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} autoComplete="off" />
              <span>.zarr</span>
            </span>
          </label>
        </Step>

        <Step title="Method" info={
          <>
            <p>The choices already made are the published method. For a first run, leave them.</p>
            <p>Below 1,000 m every pixel is written as 0, snow-free: the method was made for mountains.</p>
          </>
        }>
          <div>
            <Choice legend="Temporal correction" name="method" value={method} onChange={setMethod} options={METHODS} />
            <Choice legend="Spatial correction" name="spatial" value={spatial} onChange={setSpatial} options={SPATIALS} />
          </div>
        </Step>

        <Step title="Options" info={
          <>
            <p><b>Store whole numbers</b>: 10 to 16 % smaller on disk, same values (uint8 instead of float16). Only with nearest neighbour: the other methods give fractions.</p>
            <p><b>Leave half of the processor free</b>: the run takes longer and the computer stays responsive for other work.</p>
          </>
        }>
          <div className="switches">
            <label className="switch" data-disabled={method !== "nearest" || undefined}>
              <input type="checkbox" checked={whole && method === "nearest"} disabled={method !== "nearest"} onChange={(e) => setWhole(e.target.checked)} />
              <span>
                <b>Store whole numbers</b>
              </span>
            </label>
            <label className="switch">
              <input type="checkbox" checked={gentle} onChange={(e) => setGentle(e.target.checked)} />
              <span>
                <b>Leave half of the processor free</b>
              </span>
            </label>
          </div>
          {follow && (
            <div className="field">
              <div className="until">
                <DateField label="Stop after" value={until} min={from ? plusDays(from, 3) : FIRST} max={`${+today().slice(0, 4) + 10}-12-31`} onChange={setUntil} range={[from, until]} />
                {until && (
                  <button type="button" className="btn round quiet" aria-label="No stop date" onClick={() => setUntil("")}>
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>
              <small>The last day added to the result. Left empty, the run keeps updating.</small>
            </div>
          )}
        </Step>
      </div>

      <aside className="field-card summary" aria-label="This run">
        <h2>
          <Long>{name.trim() || "Your run"}</Long>
        </h2>
        <dl>
          <div>
            <dt>Region</dt>
            <dd data-empty={!region || undefined}>{region ? region.name : "Not chosen yet"}</dd>
          </div>
          <div>
            <dt>Days in the result</dt>
            {follow ? (
              <dd data-empty={!from || !!datesProblem || undefined}>{from && !datesProblem ? `From ${day(plusDays(from, 3))}, growing` : "Not chosen yet"}</dd>
            ) : (
              <dd data-empty={span < 6 || !!datesProblem || undefined}>
                {span >= 6 && !datesProblem ? `${recent ? "Up to " : ""}${count(span - 5)} ${span === 6 ? "day" : "days"}: ${day(plusDays(from, 3))} to ${day(plusDays(to, -3))}` : "Not chosen yet"}
              </dd>
            )}
          </div>
          <div>
            <dt>Gaps filled by</dt>
            <dd>
              {METHODS.find((m) => m.value === method)!.title}
              {spatial !== "none" && `, ${SPATIALS.find((s) => s.value === spatial)!.title.toLowerCase()}`}
            </dd>
          </div>
          <div>
            <dt>Saved as</dt>
            <dd data-empty={!outDir || !name.trim() || undefined}>
              <Long>{outDir && name.trim() ? `${outDir}\\${name.trim()}.zarr` : "Not chosen yet"}</Long>
            </dd>
          </div>
        </dl>
        {problem && (
          <div className="problem" role="alert">
            <p>{problem.includes(" exists") ? "A result with this name is already in that folder. Choose another name, or replace it: the result there now is deleted for good once the new run has saved its first days." : <Message>{problem}</Message>}</p>
            {problem.includes(" exists") && (
              <label className="inline-check">
                <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Replace the existing result
              </label>
            )}
          </div>
        )}
        <button type="submit" className="btn primary wide" aria-disabled={!!missing || starting || undefined} aria-describedby="run-missing">
          <Play aria-hidden="true" />
          Start run
        </button>
        {missing && <p id="run-missing">{missing}</p>}
      </aside>

      <dialog ref={drawer} className="drawer" aria-labelledby="drawer-title">
        {looking && (
          <>
            <header className="drawer-head">
              <div>
                <h2 id="drawer-title">
                  <Long>{looking.region?.name ?? looking.path.split(/[\\/]/).pop() ?? ""}</Long>
                </h2>
                <p className="path">
                  <Long>{looking.path}</Long>
                </p>
              </div>
              <button type="button" className="btn round quiet" aria-label="Close" onClick={() => drawer.current?.close()}>
                <X aria-hidden="true" />
              </button>
            </header>
            {looking.problem ? (
              <div className="drawer-problem" role="alert">
                <TriangleAlert aria-hidden="true" />
                <p>
                  <b>This file cannot be the region</b>
                  <Message>{looking.problem}</Message>
                </p>
              </div>
            ) : (
              <div className="map-frame drawer-map" aria-busy={!looking.region}>
                {looking.region ? (
                  <Suspense fallback={<div className="skeleton" />}>
                    <RegionMap region={looking.region} />
                  </Suspense>
                ) : (
                  <div className="skeleton" role="status" aria-label="Reading the shapefile" />
                )}
              </div>
            )}
            {looking.region && (
              <dl className="drawer-facts">
                <div>
                  <dt>Area</dt>
                  <dd>{first ? `${count(Math.round(areaKm2(first.geometry)))} km\u00b2` : "?"}</dd>
                </div>
                <div>
                  <dt>Shapes</dt>
                  <dd>{looking.region.features === 1 ? "1" : `${count(looking.region.features)}, the first sets the region`}</dd>
                </div>
                <div>
                  <dt>Latitude</dt>
                  <dd>{between(looking.region.bounds[1], looking.region.bounds[3], "N", "S")}</dd>
                </div>
                <div>
                  <dt>Longitude</dt>
                  <dd>{between(looking.region.bounds[0], looking.region.bounds[2], "E", "W")}</dd>
                </div>
              </dl>
            )}
            {looking.region && !looking.problem && looking.region.features > 1 && <p className="note">Only the first shape is used. To have them all, merge them into one first: in QGIS, Vector, Geoprocessing Tools, Dissolve.</p>}
            {looking.region && !looking.problem && (looking.region.bounds[3] > NORTH || looking.region.bounds[1] < SOUTH) && (
              <p className="notice">
                <TriangleAlert aria-hidden="true" />
                <span>Part of this region has no elevation: SRTM covers the land from 56° S to 60° N. Pixels beyond that stay empty.</span>
              </p>
            )}
            <footer className="drawer-foot">
              <button type="button" className="btn" onClick={pickRegion}>
                Choose another file
              </button>
              <button type="button" className="btn primary" disabled={!looking.region || !!looking.problem} onClick={useRegion}>
                <Check aria-hidden="true" />
                Use this region
              </button>
            </footer>
          </>
        )}
      </dialog>
    </form>
  );
}
