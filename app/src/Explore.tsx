import { Bookmark, ChevronRight, LoaderCircle, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { backend, type RegionSeries, type Result, type Snow } from "./api";
import { Chart } from "./Chart";
import { type Equation, PRESETS, curve, formula, fraction, keepEquations, recommend, sameCurve, savedEquations } from "./fsc";
import { count, day, decimal, plusDays } from "./format";
import { MONTHS } from "./Timeline";
import { Info, Num, SPRING, Message, Segmented } from "./ui";

const km2 = (n: number) => `${n < 100 ? Number(n.toPrecision(3)) : count(Math.round(n))} km²`;
const percent = (n: number) => (n > 0 && n < 0.05 ? "<\u202f0.1\u202f%" : `${n && n < 10 ? n.toFixed(1) : Math.round(n)}\u202f%`);
/** The day with the largest of these areas, the first of them when several are as large. */
const peakOf = (areas: number[]) => areas.reduce((best, area, i) => (area > areas[best] ? i : best), 0);
/** A round value just above the largest of a series, for the top of its plot. */
const above = (values: (number | null)[]) => [10, 20, 40, 60, 80].find((top) => values.every((v) => (v ?? 0) <= top)) ?? 100;

/** The series by month of the year and by snow year (from September north of the equator, from March south of it). */
function summarise(s: RegionSeries, first: string, north: boolean) {
  const share = s.snow_km2.map((km, i) => (s.valued_km2[i] > 0 ? (100 * km) / s.valued_km2[i] : null));
  const starts = north ? 8 : 2;
  const months = Array.from({ length: 12 }, () => ({ sum: 0, n: 0 }));
  const years = new Map<number, { sum: number; n: number }>();
  const [t0, peak] = [Date.parse(first), peakOf(s.snow_km2)];
  share.forEach((v, i) => {
    if (v == null) return;
    const date = new Date(t0 + i * 86_400_000);
    const [m, y] = [date.getUTCMonth(), date.getUTCFullYear()];
    months[m] = { sum: months[m].sum + v, n: months[m].n + 1 };
    const year = years.get(m >= starts ? y : y - 1) ?? { sum: 0, n: 0 };
    years.set(m >= starts ? y : y - 1, { sum: year.sum + s.snow_km2[i], n: year.n + 1 });
  });
  return {
    share,
    peak,
    region: s.valued_km2.reduce((most, km) => Math.max(most, km), 0),
    months: Array.from({ length: 12 }, (_, k) => (starts + k) % 12).map((m) => ({ label: MONTHS[m], value: months[m].n ? months[m].sum / months[m].n : null })),
    years: [...years].sort(([a], [b]) => a - b).map(([y, v]) => ({ label: `${y}/${String(y + 1).slice(2)}`, value: v.sum / v.n, part: v.n < 330 })),
  };
}

/**
 * A few values as bars that grow from the baseline. The value of a bar shows when it is pointed at; the largest always
 * shows its own, and a `few` bars all do. An incomplete year, which may lack its summer, is the largest only where no
 * year is complete.
 */
function Bars({ title, few, items, unit }: { title: string; few: boolean; items: { label: string; value: number | null; part?: boolean }[]; unit: (v: number) => string }) {
  const largest = (of: typeof items) => of.reduce((m, item) => Math.max(m, item.value ?? 0), 0);
  const most = largest(items);
  const complete = items.filter((item) => !item.part);
  const ranked = complete.length ? complete : items;
  const best = largest(ranked);
  return (
    <figure className="chart">
      <figcaption>
        <h2>{title}</h2>
      </figcaption>
      <ol className="bars" aria-label={title} data-few={few || undefined}>
        {items.map((item, i) => (
          <li key={item.label} style={{ "--i": i, "--share": most && item.value ? item.value / most : 0 } as CSSProperties} data-part={item.part || undefined} data-most={(best > 0 && item.value === best && ranked.includes(item)) || undefined}>
            <span className="bar-value">{item.value == null ? "no value" : unit(item.value)}</span>
            <span className="bar-track">
              <i />
            </span>
            <span className="bar-label" data-quiet={(items.length > 14 && i % 2 === 1) || undefined}>
              {item.label} {item.part && <small>partial</small>}
            </span>
          </li>
        ))}
      </ol>
      <details>
        <summary>
          <ChevronRight aria-hidden="true" />
          Show the values as a table
        </summary>
        <div className="chart-table">
          <table>
            <tbody>
              {items.map((item) => (
                <tr key={item.label}>
                  <th scope="row">{item.label}</th>
                  <td>{item.value == null ? "no value" : `${unit(item.value)}${item.part ? ", partial year" : ""}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

type View = "days" | "months" | "years";

/**
 * The whole region over the saved days: how much of it is under snow, day by day, in a
 * typical year and year by year. Reading it decodes every saved value, so it waits for a run
 * to finish (`live`) and shows that it is working on a long result. One reading gives both
 * whole pixels and snow fraction (`snow` holds the equation): `asFraction` picks one. `onTop`
 * is told the pixel with the highest mean each time a reading ends, null when it gave none, and
 * the snowiest day, if snow was seen at all.
 */
export function Region(props: { path: string; result: Result; snow: Snow; asFraction: boolean; step: number; onPick: (step: number) => void; onTop: (top: [number, number] | null, snowiest?: number) => void }) {
  const { path, result, snow, step } = props;
  // with the threshold it was read from: another one may be chosen before its own reading ends, or fail
  const [read, setSeries] = useState<(RegionSeries & { threshold: number }) | null>(null);
  const series = read && { ...read, snow_km2: props.asFraction ? read.fsc_km2 : read.snow_km2 };
  const [reading, setReading] = useState(true);
  const [problem, setProblem] = useState("");
  const [view, setView] = useState<View>("days");
  const asked = JSON.stringify(snow);
  useEffect(() => {
    let left = false;
    setReading(true);
    // numbers being typed into an equation ask once, when the typing pauses
    const wait = setTimeout(
      () =>
        backend
          .regionSeries(path, snow)
          .then((found) => !left && (setSeries({ ...found, threshold: snow.threshold }), setProblem(""), props.onTop(found.top, found.snow_km2.some(Boolean) ? peakOf(found.snow_km2) : undefined)), (e) => !left && (setProblem(String(e)), props.onTop(null)))
          .finally(() => !left && setReading(false)),
      series ? 400 : 0,
    );
    return () => {
      left = true;
      clearTimeout(wait);
    };
  }, [path, result.written, asked]);
  const north = result.bounds[1] + result.bounds[3] >= 0;
  const seen = useMemo(() => series && summarise(series, result.first_day, north), [read, props.asFraction, result.first_day, north]);
  const today = Math.min(step, (series?.snow_km2.length ?? 1) - 1);
  const pixels = result.pixels_in_region ?? result.rows * result.cols;

  return (
    <section className="card wide" aria-busy={reading}>
      <header className="card-head">
        <h2 aria-label="The region">
          The region
          <Info about="the region's numbers">
            <p>
              <b>Area under snow</b> adds up the pixels of the region. {props.asFraction ? "Each pixel counts for its snow fraction" : "A pixel counts as snow"}, from NDSI {series?.threshold ?? snow.threshold} up.
            </p>
            <p>Shares are of the area that has a value that day. Ground below 1,000 m always has one: the method writes it as snow-free.</p>
            <p>Areas are those of the grid's cells on a sphere. A snow year runs from {north ? "September to August" : "March to February"}; a year with fewer than 330 saved days is marked partial.</p>
          </Info>
          {reading && <LoaderCircle className="spin" aria-label="Reading every saved day" />}
        </h2>
        <Segmented label="How to look at the region" value={view} onChange={setView}
          options={[{ value: "days", text: "Day by day" }, { value: "months", text: "Typical year" }, { value: "years", text: "Year by year" }]} />
      </header>
      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}
      {series && seen ? (
        <div className="explore" data-reading={reading || undefined}>
          <dl className="stats">
            <div>
              <dt>Under snow on {day(plusDays(result.first_day, today))}</dt>
              <dd>
                <Num value={series.snow_km2[today]} digits={3} format={km2} />
                <small>{seen.share[today] == null ? "no value that day" : `${percent(seen.share[today]!)} of the area with a value, from NDSI ${series.threshold} up`}</small>
              </dd>
            </div>
            <div>
              <dt>Largest extent</dt>
              <dd>
                <Num value={series.snow_km2[seen.peak]} digits={3} format={km2} />
                <small>
                  <button type="button" className="link"
                    onClick={() => (props.onPick(seen.peak), document.querySelector(".map-frame")?.scrollIntoView({ block: "center", behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" }))}>
                    {day(plusDays(result.first_day, seen.peak))}
                  </button>
                </small>
              </dd>
            </div>
            <div>
              <dt>Region with data</dt>
              <dd>
                <Num value={seen.region} digits={3} format={km2} />
                <small>
                  in a region of {count(pixels)} {pixels === 1 ? "pixel" : "pixels"}
                </small>
              </dd>
            </div>
          </dl>
          {view === "days" && (
            <Chart title="Share of the region under snow" first={result.first_day} picked={step} onPick={props.onPick} top={above(seen.share)}
              series={[{ name: "Under snow", color: "var(--indigo)", values: seen.share }]} />
          )}
          {view === "months" && <Bars title="Mean share of the region under snow, by month" few items={seen.months} unit={percent} />}
          {view === "years" && <Bars title="Mean area under snow, by snow year" few={seen.years.length <= 8} items={seen.years} unit={km2} />}
        </div>
      ) : (
        !problem && <div className="skeleton" role="status" aria-label="Reading every saved day" />
      )}
    </section>
  );
}

const [W, H, L, T, B] = [320, 196, 50, 10, 42];
const px = (ndsi: number) => L + ndsi * (W - L - 10);
const py = (fsc: number) => T + (1 - fsc) * (H - T - B);

/** An equation as it is written: the exponential's power raised. */
export function Formula({ equation: e }: { equation: Equation }) {
  const sign = (n: number) => `${n < 0 ? "−" : "+"} ${Math.abs(n)}`;
  return (
    <span className="formula" aria-label={formula(e)}>
      FSC = {e.intercept < 0 ? "−" : ""}
      {Math.abs(e.intercept)} {sign(e.slope)} ×{" "}
      {e.rate == null ? (
        "NDSI"
      ) : (
        <>
          e<sup>{e.rate}·NDSI</sup>
        </>
      )}
    </span>
  );
}

/** The equation as a curve: NDSI across, snow fraction up; 0 below the threshold, kept in 0 to 100 %. */
function Curve({ equation, threshold, at }: { equation: Equation; threshold: number; at: number | null }) {
  // the same number of points whatever the equation, so that one curve can turn into the next
  const d = Array.from({ length: 101 }, (_, k) => k / 100)
    .map((ndsi, k) => `${k ? "L" : "M"}${px(ndsi).toFixed(1)} ${py(ndsi > 0 && ndsi >= threshold ? curve(equation, ndsi) : 0).toFixed(1)}`)
    .join("");
  return (
    <svg className="curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${formula(equation)}, from NDSI ${threshold} up`}>
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line className="chart-grid" x1={L} x2={W - 10} y1={py(v)} y2={py(v)} />
          <text className="chart-label" x={L - 12} y={py(v)} dy="0.32em" textAnchor="end">
            {`${v * 100}\u202f%`}
          </text>
          <text className="chart-label" x={px(v)} y={H - B + 20} textAnchor="middle">
            {v}
          </text>
        </g>
      ))}
      <text className="chart-label axis-name" x={px(0.5)} y={H - 6} textAnchor="middle">
        NDSI
      </text>
      <motion.line className="curve-threshold" y1={T} y2={H - B} initial={false} animate={{ x1: px(threshold), x2: px(threshold) }} transition={{ type: "spring", ...SPRING }} />
      <motion.path className="chart-line" stroke="var(--indigo)" initial={false} animate={{ d }} transition={{ type: "spring", ...SPRING }} />
      {at != null && <motion.circle className="curve-dot" r={5} initial={false} animate={{ cx: px(at / 100), cy: py(fraction(equation, threshold, at) ?? 0) }} transition={{ type: "spring", ...SPRING }} />}
    </svg>
  );
}

const typed = (e: Equation) => ({ intercept: String(e.intercept), slope: String(e.slope), rate: e.rate == null ? "1" : String(e.rate) });
const WHERE = { worldwide: "Worldwide", morocco: "Morocco only" };
const CUSTOM = "Custom equation";
const Recommended = () => <span className="tag" data-recommended="">Recommended</span>;
/** For `aria-invalid`: whether a field does not hold a number. */
const wrong = (text: string) => !Number.isFinite(decimal(text)) || undefined;

/**
 * Fractional snow cover: the published equations, the saved ones and a custom one, and the NDSI
 * threshold. Whether the map, the charts and the saved files show it is switched above the map;
 * choosing an equation switches it on. Typing numbers applies them at once; saving keeps them under a name on this computer. `inMorocco` is the share of the
 * region in Morocco, from which a threshold and an equation are recommended. `save` goes under
 * the threshold, `children` under the panel.
 */
export function Fraction(props: { equation: Equation; threshold: number; at: number | null; inMorocco: number | null; onEquation: (e: Equation) => void; onThreshold: (ndsi: number) => void; save: ReactNode; children: ReactNode }) {
  const { equation, threshold, inMorocco } = props;
  const [own, setOwn] = useState(savedEquations);
  const [draft, setDraft] = useState(() => typed(equation));
  const [exponential, setExponential] = useState(equation.rate != null);
  const [name, setName] = useState("");
  const [typedThreshold, setTypedThreshold] = useState<string | null>(null);
  const advice = inMorocco == null ? null : recommend(inMorocco > 0.5);
  const custom = equation.name === CUSTOM;

  // the custom equation starts from the numbers of the one chosen before
  const openCustom = () => {
    setDraft(typed(equation));
    setExponential(equation.rate != null);
    props.onEquation({ ...equation, name: CUSTOM });
  };
  const apply = (next: typeof draft, curved: boolean) => {
    const [intercept, slope, rate] = [next.intercept, next.slope, next.rate].map(decimal);
    if (Number.isFinite(intercept) && Number.isFinite(slope) && (!curved || Number.isFinite(rate))) props.onEquation({ name: CUSTOM, intercept, slope, rate: curved ? rate : undefined });
  };
  const type = (field: keyof typeof draft, text: string) => {
    const next = { ...draft, [field]: text };
    setDraft(next);
    apply(next, exponential);
  };
  const shape = (curved: boolean) => {
    setExponential(curved);
    apply(draft, curved);
  };
  const applied = sameCurve({ name: "", intercept: decimal(draft.intercept), slope: decimal(draft.slope), rate: exponential ? decimal(draft.rate) : undefined }, equation);
  const keep = (kept: Equation[]) => (setOwn(kept), keepEquations(kept));
  const save = () => {
    const mine = { name: name.trim(), intercept: equation.intercept, slope: equation.slope, rate: equation.rate };
    keep([...own.filter((e) => e.name !== mine.name), mine]);
    props.onEquation(mine);
    setName("");
  };
  const taken = [...PRESETS.map((e) => e.name), CUSTOM].includes(name.trim());
  const fits = (text: string) => decimal(text) >= 0 && decimal(text) <= 1;
  const setThreshold = (text: string) => {
    setTypedThreshold(text);
    if (fits(text)) props.onThreshold(decimal(text));
  };
  const thresholdWrong = typedThreshold != null && !fits(typedThreshold);

  return (
    <section className="card wide">
      <header className="card-head">
        <h2 aria-label="Fractional snow cover">
          Fractional snow cover
          <Info about="fractional snow cover">
            <p>
              <b>Fractional snow cover (FSC)</b> is the share of a pixel's ground under snow, estimated from the pixel's NDSI with a straight line or an exponential, and kept between 0 and 100 %.
            </p>
            <p>The Morocco equations were fitted on Terra over the Moroccan Atlas; this result is Terra first, Aqua only where Terra had no view.</p>
            <p>The stored NDSI values are never changed: FSC is computed when it is shown or saved. Choosing an equation shows FSC on the map; Show NDSI, above the map, goes back.</p>
          </Info>
        </h2>
      </header>

      <div className="fsc">
        <fieldset className="tiles">
          <legend className="sr">Equation</legend>
          {[...PRESETS, ...own].map((e) => (
            <div key={e.name} className="tile-row">
              <label className="tile">
                <input type="radio" name="equation" checked={e.name === equation.name && sameCurve(e, equation)} onChange={() => props.onEquation(e)} />
                <span className="tile-title">
                  <b>{e.name}</b>
                  {e.where && <span className="tag">{WHERE[e.where]}</span>}
                  {advice && sameCurve(e, advice.equation) && <Recommended />}
                </span>
                <small>
                  <Formula equation={e} />
                </small>
              </label>
              {own.includes(e) && (
                <button type="button" className="btn round quiet" aria-label={`Delete ${e.name}`} onClick={() => keep(own.filter((o) => o !== e))}>
                  <Trash2 aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          <div className="tile fsc-custom" data-open={custom || undefined}>
            <label>
              <input type="radio" name="equation" checked={custom} onChange={openCustom} />
              <b>{CUSTOM}</b>
              <small>{custom ? <Formula equation={equation} /> : "Your own numbers, for a straight line or an exponential"}</small>
            </label>
            {custom && (
              <div className="fsc-custom-body">
                <Segmented label="Shape of the equation" value={exponential ? "exp" : "line"} onChange={(v) => shape(v === "exp")}
                  options={[{ value: "line", text: "a + b × NDSI" }, { value: "exp", text: <span className="formula">a + b × e<sup>c·NDSI</sup></span> }]} />
                <div className="fsc-fields" data-three={exponential || undefined}>
                  <label className="field">
                    <span className="field-label">Intercept a</span>
                    <input type="text" inputMode="decimal" value={draft.intercept} aria-invalid={wrong(draft.intercept)} onChange={(e) => type("intercept", e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">Slope b</span>
                    <input type="text" inputMode="decimal" value={draft.slope} aria-invalid={wrong(draft.slope)} onChange={(e) => type("slope", e.target.value)} />
                  </label>
                  {exponential && (
                    <label className="field">
                      <span className="field-label">Rate c</span>
                      <input type="text" inputMode="decimal" value={draft.rate} aria-invalid={wrong(draft.rate)} onChange={(e) => type("rate", e.target.value)} />
                    </label>
                  )}
                </div>
                {!applied && <p className="problem" role="alert">Give {exponential ? "three" : "two"} numbers, such as 0.89.</p>}
                <form className="fsc-save" onSubmit={(e) => (e.preventDefault(), save())}>
                  <input type="text" value={name} placeholder="Name, to keep it in the list" aria-label="Name of the equation" onChange={(e) => setName(e.target.value)} />
                  <button type="submit" className="btn" disabled={!applied || !name.trim() || taken}>
                    <Bookmark aria-hidden="true" />
                    Save
                  </button>
                </form>
              </div>
            )}
          </div>
        </fieldset>

        <div className="fsc-side">
          <Curve equation={equation} threshold={threshold} at={props.at} />
          <div className="fsc-threshold">
            <div className="field">
              <span className="field-label">
                <label htmlFor="ndsi-threshold">NDSI threshold</label>
                <Info about="the NDSI threshold">
                  <p>A pixel counts as snow from this NDSI up, from 0 to 1. Below it, it has no snow: in areas, in snow days, and in FSC.</p>
                  <p>
                    <b>0.4</b> is the usual worldwide value. <b>0.2</b> suits Morocco, where it separates snow from bare ground better.
                  </p>
                </Info>
              </span>
              <input id="ndsi-threshold" type="text" inputMode="decimal" value={typedThreshold ?? threshold} aria-invalid={thresholdWrong || undefined}
                onChange={(e) => setThreshold(e.target.value)} onBlur={() => !thresholdWrong && setTypedThreshold(null)} />
            </div>
            {advice &&
              (advice.threshold === threshold && !thresholdWrong ? (
                <Recommended />
              ) : (
                <button type="button" className="tag" data-recommended="" aria-label={`Use the recommended threshold, ${advice.threshold}`} onClick={() => (setTypedThreshold(null), props.onThreshold(advice.threshold))}>
                  Recommended: {advice.threshold}
                </button>
              ))}
            {thresholdWrong && <p className="problem" role="alert">A number from 0 to 1.</p>}
          </div>
          {props.save}
        </div>
      </div>
      {props.children}
    </section>
  );
}
