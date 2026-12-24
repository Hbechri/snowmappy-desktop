import { Check, ChevronRight, Copy, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { motion, useSpring } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { day, plusDays } from "./format";
import { MONTHS, monthLabels, monthStarts } from "./Timeline";
import { Info, SPRING } from "./ui";

/** One value per day, in the unit of the chart; null where there is none. */
export type Series = { name: string; color: string; values: (number | null)[] };

const [HEIGHT, LEFT, RIGHT, TOP, BOTTOM] = [200, 40, 12, 12, 26];
const FOLLOW = { stiffness: 300, damping: 30 }; // the crosshair behind the pointer
const FEWEST = 7; // days shown at the closest zoom

/** Whether tables are written with decimal commas, for a spreadsheet that reads numbers so: off until it is ticked beside the columns of a CSV, and kept on this computer. */
export const commas = {
  get: () => localStorage.getItem("snowmappy.comma") === "true",
  set: (on: boolean) => localStorage.setItem("snowmappy.comma", String(on)),
};

/**
 * Daily values over the days of a result, in percent unless `unit` says otherwise (NDSI has none): one line, several series stacked (as areas, or
 * as a bar a day with `bars`), and one more drawn over them (`over`: a line, or with `bars` a
 * pale bar behind each day's). Pointing at the plot reads a day; clicking it picks that day,
 * which the table below marks; the table copies itself for a spreadsheet. The plot zooms in on its days (its buttons, Ctrl and the wheel,
 * a touchpad pinch) and a zoomed plot is dragged sideways. It draws itself from left to right
 * when it first appears, and the crosshair follows the pointer on a spring (both after
 * the "Area Chart" of Bklit UI). While its values are read (`waiting`) it only keeps its place.
 */
export function Chart(props: { title: string; note?: string; info?: ReactNode; now?: ReactNode; top?: number; first: string; series: Series[]; unit?: string; stacked?: boolean; bars?: boolean; over?: Series; picked?: number; onPick?: (step: number) => void; waiting?: boolean }) {
  const { first, series } = props;
  const all = props.over ? [...series, props.over] : series;
  const holder = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const drawn = useRef(false);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const id = useId();
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [shown, setShown] = useState<[number, number] | null>(null); // the days in view, when zoomed
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const unit = props.unit ?? "\u202f%";
  const value = (v: number | null) => (v == null ? "no value" : `${Number.isInteger(v) ? v : v.toFixed(1)}${unit}`);
  const at = useSpring(0, FOLLOW);
  useEffect(() => {
    const seen = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    seen.observe(holder.current!);
    return () => seen.disconnect();
  }, []);

  const n = Math.max(0, ...all.map((s) => s.values.length));
  const plot = Math.max(1, width - LEFT - RIGHT);
  const [a, b] = shown ?? [0, n];
  const edge = (i: number) => LEFT + ((i - a) / (b - a)) * plot;
  const x = (i: number) => edge(i + 0.5);
  const top = props.top ?? 100; // the value at the top of the plot
  const y = (v: number) => TOP + (1 - Math.min(top, Math.max(0, v)) / top) * (HEIGHT - TOP - BOTTOM);
  const date = (i: number) => day(plusDays(first, i));
  const [lo, hi] = [Math.max(0, Math.floor(a) - 1), Math.min(n, Math.ceil(b) + 1)]; // the days drawn
  const f = (v: number) => v.toFixed(1);

  // the days in view after zooming by `by` around day `on` (more than 1 shows more days)
  const zoom = (by: number, on = (a + b) / 2) => {
    const span = Math.min(n, Math.max(Math.min(FEWEST, n), (b - a) * by));
    if (span >= n) return setShown(null);
    const from = Math.min(n - span, Math.max(0, on - ((on - a) * span) / (b - a)));
    setShown([from, from + span]);
  };
  const dayAt = (clientX: number) => a + ((clientX - holder.current!.getBoundingClientRect().left - LEFT) / plot) * (b - a);
  // Ctrl and the wheel (a touchpad pinch sends the same) zoom; the page cannot take it, so the listener is not passive
  const wheel = useRef((_: WheelEvent) => {});
  wheel.current = (e) => {
    if (!e.ctrlKey || !n) return;
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.004), dayAt(e.clientX));
  };
  useEffect(() => {
    const listen = (e: WheelEvent) => wheel.current(e);
    holder.current!.addEventListener("wheel", listen, { passive: false });
    return () => holder.current?.removeEventListener("wheel", listen);
  }, []);
  useEffect(() => void (shown && shown[1] > n && setShown(null)), [n]);

  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current && shown) {
      const moved = ((e.clientX - drag.current.x) / plot) * (b - a);
      if (Math.abs(e.clientX - drag.current.x) > 3) drag.current.moved = true;
      const from = Math.min(n - (b - a), Math.max(0, drag.current.from - moved));
      setShown([from, from + (b - a)]);
    }
    const i = Math.floor(dayAt(e.clientX));
    const next = i >= lo && i < hi && i >= 0 && i < n ? i : null;
    if (next != null) hover == null ? at.jump(x(next)) : at.set(x(next));
    setHover(next);
  };

  // a line breaks where a day has no value; `wash` closes each piece down to the axis
  const line = (values: (number | null)[], wash = false) => {
    let [path, from] = ["", -1];
    const close = () => {
      if (wash && from >= 0) path += `V${f(y(0))}H${f(x(from))}Z`;
      from = -1;
    };
    for (let i = lo; i < hi; i++) {
      const v = values[i];
      if (v == null) {
        close();
        continue;
      }
      path += `${from < 0 ? "M" : "L"}${f(x(i))} ${f(y(v))}`;
      if (from < 0) from = i;
    }
    close();
    return path;
  };
  // a value between two days without one makes no line: it is drawn as a point
  const lone = (values: (number | null)[]) => Array.from({ length: hi - lo }, (_, k) => lo + k).filter((i) => values[i] != null && values[i - 1] == null && values[i + 1] == null);
  // each series sits on the ones before it: as day-wide steps there and back, or as a bar a day
  const gap = plot / (b - a) > 5 ? 1 : 0;
  const bar = (i: number, from: number, to: number) => (to > from ? `M${f(edge(i) + gap)} ${f(y(from))}V${f(y(to))}H${f(edge(i + 1) - gap)}V${f(y(from))}Z` : "");
  const floor = new Array<number>(n).fill(0);
  const areas = series.map((s) => {
    const base = [...floor];
    s.values.forEach((v, i) => (floor[i] += v ?? 0));
    if (props.bars) {
      let path = "";
      for (let i = lo; i < hi; i++) path += bar(i, base[i], floor[i]);
      return path;
    }
    let path = "";
    for (let i = lo; i < hi; i++) path += `${i > lo ? "L" : "M"}${f(edge(i))} ${f(y(floor[i]))}H${f(edge(i + 1))}`;
    for (let i = hi - 1; i >= lo; i--) path += `L${f(edge(i + 1))} ${f(y(base[i]))}H${f(edge(i))}`;
    return `${path}Z`;
  });
  const behind = props.bars && props.over ? Array.from({ length: hi - lo }, (_, k) => bar(lo + k, 0, props.over!.values[lo + k] ?? 0)).join("") : "";
  // the pale bars hardly differ from the card: a line along their tops carries their heights
  const tops = behind && Array.from({ length: hi - lo }, (_, k) => lo + k).filter((i) => props.over!.values[i]).map((i) => `M${f(edge(i))} ${f(y(props.over!.values[i]!))}H${f(edge(i + 1))}`).join("");

  // the dates to name: days when few are in view, else months, quarters or years
  const span = b - a;
  const labels = !n
    ? []
    : span <= 62
      ? Array.from({ length: hi - lo }, (_, k) => lo + k)
          .filter((i) => i % Math.max(1, Math.ceil(span / 8)) === 0)
          .map((i) => ({ x: x(i), text: `${+plusDays(first, i).slice(8)} ${MONTHS[+plusDays(first, i).slice(5, 7) - 1]}` }))
      : monthLabels(monthStarts(plusDays(first, lo), plusDays(first, hi - 1)), Math.floor(plot / 48)).map((m) => ({ x: edge(lo + m.at * (hi - lo)), text: m.text }));
  // the lines a dot can sit on: the stacked areas are read from the tooltip instead
  const dotted = props.stacked ? (props.over && !props.bars ? [props.over] : []) : series;
  const inView = (i: number | undefined) => i != null && i < n && i + 0.5 >= a && i + 0.5 <= b;
  // the picked day's own value, where a single line can carry its dot
  const held = dotted.length === 1 && props.picked != null ? dotted[0].values[props.picked] : null;

  // the table as tab-separated text, which a spreadsheet pastes into columns
  const tsv = () =>
    [["Day", ...all.map((s) => (unit ? `${s.name} (${unit.trim()})` : s.name))], ...Array.from({ length: n }, (_, i) => [plusDays(first, i), ...all.map((s) => String(s.values[i] ?? "").replace(".", commas.get() ? "," : "."))])]
      .map((row) => row.join("\t"))
      .join("\n");

  // the picked day's line of the table, brought into its view
  useEffect(() => {
    const box = rows.current;
    const row = box?.querySelector<HTMLElement>("[data-picked]");
    if (box && row) box.scrollTo({ top: row.offsetTop - box.clientHeight / 2, behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
  }, [props.picked, table]);

  return (
    <figure className="chart" aria-busy={props.waiting}>
      <figcaption>
        <div>
          <h2 aria-label={props.title}>
            {props.title}
            {props.info && <Info about={props.title.toLowerCase()}>{props.info}</Info>}
          </h2>
          {props.note && <small>{props.note}</small>}
        </div>
        {props.now && <span className="now">{props.now}</span>}
      </figcaption>
      {(all.length > 1 || n > FEWEST) && (
        <div className="chart-bar">
          {all.length > 1 && (
            <ul className="key">
              {all.map((s) => (
                <li key={s.name} style={{ "--swatch": s.color } as React.CSSProperties} data-behind={(props.bars && s === props.over) || undefined}>
                  {s.name}
                </li>
              ))}
            </ul>
          )}
          {n > FEWEST && (
            <div className="chart-zoom" role="group" aria-label={`Zoom: ${props.title}`}>
              <button type="button" className="btn round quiet" aria-label="Zoom in" disabled={b - a <= FEWEST} onClick={() => zoom(0.5, inView(props.picked) ? props.picked! + 0.5 : undefined)}>
                <ZoomIn aria-hidden="true" />
              </button>
              <button type="button" className="btn round quiet" aria-label="Zoom out" disabled={!shown} onClick={() => zoom(2)}>
                <ZoomOut aria-hidden="true" />
              </button>
              <button type="button" className="btn round quiet" aria-label="Show every day" disabled={!shown} onClick={() => setShown(null)}>
                <Maximize2 aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
      <div className={props.waiting ? "chart-plot skeleton" : "chart-plot"} ref={holder} data-zoomed={shown ? "" : undefined}>
        {!props.waiting && width > 0 && n > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`${props.title}${props.note ? `, ${props.note}` : ""}. ${date(Math.max(0, Math.ceil(a - 0.5)))} to ${date(Math.min(n, Math.floor(b + 0.5)) - 1)}. The values are in the table below.`}
            onPointerMove={point} onPointerLeave={() => setHover(null)}
            onPointerDown={(e) => shown && ((drag.current = { x: e.clientX, from: a, moved: false }), e.currentTarget.setPointerCapture(e.pointerId))}
            onPointerUp={() => setTimeout(() => (drag.current = null))}
            onClick={(e) => {
              const i = hover ?? Math.floor(dayAt(e.clientX)); // the day of the tooltip: the browser cuts a click's place to a whole pixel
              if (!drag.current?.moved && i >= 0 && i < n) props.onPick?.(i);
            }}>
            <defs>
              <clipPath id={`${id}-draw`}>
                <motion.rect x={0} y={0} height={HEIGHT} initial={{ width: LEFT }} animate={{ width: width - RIGHT }}
                  transition={drawn.current ? { duration: 0 } : { duration: 1.1, ease: [0.16, 1, 0.3, 1] }} onAnimationComplete={() => (drawn.current = true)} />
              </clipPath>
              <clipPath id={`${id}-plot`}>
                <rect x={LEFT} y={0} width={plot} height={HEIGHT} />
              </clipPath>
              {series.map((s, k) => (
                <linearGradient key={s.name} id={`${id}-wash-${k}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity="0.26" />
                  <stop offset="1" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {[0, top / 2, top].map((v) => (
              <g key={v}>
                <line className="chart-grid" x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} />
                <text className="chart-label" x={LEFT - 8} y={y(v)} dy="0.32em" textAnchor="end">
                  {`${v}${unit}`}
                </text>
              </g>
            ))}
            <g clipPath={`url(#${id}-plot)`}>
              {labels.map((m) => (
                <text key={`${m.text}${m.x}`} className="chart-label" x={m.x} y={HEIGHT - 6}>
                  {m.text}
                </text>
              ))}
              <g clipPath={`url(#${id}-draw)`}>
                {behind && <path className="chart-behind" d={behind} />}
                {props.stacked
                  ? areas.map((path, k) => <path key={series[k].name} className={props.bars ? "chart-bars" : "chart-area"} d={path} fill={series[k].color} />)
                  : series.map((s, k) => (
                      <g key={s.name}>
                        <path d={line(s.values, true)} fill={`url(#${id}-wash-${k})`} />
                        <path className="chart-line" d={line(s.values)} stroke={s.color} />
                        {lone(s.values).map((i) => (
                          <circle key={i} cx={x(i)} cy={y(s.values[i]!)} r={2.5} fill={s.color} />
                        ))}
                      </g>
                    ))}
                {props.over && !props.bars && <path className="chart-line chart-over" d={line(props.over.values)} stroke={props.over.color} />}
                {tops && <path className="chart-tops" d={tops} />}
              </g>
            </g>
            {/* outside the clip of the plot, which would cut the dot of the last day in half */}
            {inView(props.picked) && (
              <motion.g initial={false} animate={{ x: x(props.picked!) }} transition={{ type: "spring", ...SPRING }}>
                <line className="chart-picked" y1={TOP} y2={HEIGHT - BOTTOM} />
                {held != null && <motion.circle className="chart-picked-knob" r={4} initial={false} animate={{ cy: y(held) }} transition={{ type: "spring", ...SPRING }} />}
              </motion.g>
            )}
            {hover != null && (
              <motion.g className="chart-hover" style={{ x: at }}>
                <line y1={TOP} y2={HEIGHT - BOTTOM} />
                {dotted.map((s) => s.values[hover] != null && <motion.circle key={s.name} r={4.5} stroke={s.color} initial={false} animate={{ cy: y(s.values[hover]!) }} transition={{ type: "spring", ...FOLLOW }} />)}
              </motion.g>
            )}
          </svg>
        )}
        {hover != null && (
          <motion.div className="chart-tip" style={{ x: at }} data-flip={x(hover) > width / 2 || undefined}>
            <div>
              <b>{date(hover)}</b>
              {all.map((s) => (
                <span key={s.name} style={{ "--swatch": s.color } as React.CSSProperties}>
                  <b>{value(s.values[hover] ?? null)}</b> {all.length > 1 && s.name}
                </span>
              ))}
            </div>
          </motion.div>
        )}
      </div>
      <details onToggle={(e) => setTable(e.currentTarget.open)}>
        <summary>
          <ChevronRight aria-hidden="true" />
          Show the values as a table
        </summary>
        {table && (
          <button type="button" className="btn quiet chart-copy" onClick={() => navigator.clipboard.writeText(tsv()).then(() => setCopied(true), () => {})}>
            {copied ? <Check key="done" aria-hidden="true" /> : <Copy key="copy" aria-hidden="true" />}
            {copied ? "Copied" : "Copy the table"}
          </button>
        )}
        {table && (
          <div className="chart-table" ref={rows}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  {all.map((s) => (
                    <th key={s.name} scope="col">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: n }, (_, i) => (
                  <tr key={i} data-picked={i === props.picked || undefined} onClick={() => props.onPick?.(i)}>
                    <th scope="row">{date(i)}</th>
                    {all.map((s) => (
                      <td key={s.name}>{value(s.values[i] ?? null)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </figure>
  );
}
