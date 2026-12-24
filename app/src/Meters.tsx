import { motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { count } from "./format";
import { SPRING } from "./ui";

// The two meters of the run page share one shape, so that they sit side by side as a pair: a
// dial of the same height, then the reading in the same type. Their sizes are in CSS pixels
// (the SVGs are drawn at 1:1), so labels keep the size of the text around them.

const two = (n: number) => String(n).padStart(2, "0");
/** The height of both dials. */
const DIAL = 116;

/**
 * Time taken, as a stopwatch: a long hand for the seconds, a short one for the minutes, and the
 * time in hours, minutes and seconds under it. While `running`, it keeps counting between the
 * backend's reports.
 */
export function Stopwatch({ seconds, running }: { seconds: number; running: boolean }) {
  const [since, setSince] = useState(() => performance.now());
  const [now, setNow] = useState(since);
  useEffect(() => setSince(performance.now()), [seconds]);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(tick);
  }, [running]);
  const shown = Math.floor(seconds + (running ? Math.max(0, now - since) / 1000 : 0));
  const [h, m, s] = [Math.floor(shown / 3600), Math.floor((shown % 3600) / 60), shown % 60];
  const [cx, cy, r] = [60, 66, 46];
  return (
    <>
      <svg className="dial stopwatch" data-running={running || undefined} width={120} height={DIAL} viewBox={`0 0 120 ${DIAL}`} aria-hidden="true">
        <rect className="stopwatch-crown" x={53} y={4} width={14} height={8} rx={2} />
        <rect className="stopwatch-stem" x={57} y={11} width={6} height={9} />
        <rect className="stopwatch-button" x={92} y={22} width={10} height={6} rx={2} transform="rotate(45 97 25)" />
        <circle className="stopwatch-face" cx={cx} cy={cy} r={r} />
        {Array.from({ length: 60 }, (_, k) => (
          <line key={k} className={k % 5 ? "stopwatch-tick" : "stopwatch-tick major"} x1={cx} y1={cy - r + 5} x2={cx} y2={cy - r + (k % 5 ? 8 : 11)} transform={`rotate(${k * 6} ${cx} ${cy})`} />
        ))}
        <line className="stopwatch-minutes" x1={cx} y1={cy} x2={cx} y2={cy - 24} style={{ transform: `rotate(${(shown / 60) * 6}deg)` }} />
        <line className="stopwatch-seconds" x1={cx} y1={cy + 8} x2={cx} y2={cy - r + 9} style={{ transform: `rotate(${shown * 6}deg)` }} />
        <circle className="stopwatch-hub" cx={cx} cy={cy} r={3.5} />
      </svg>
      <p className="reading" aria-label={`${h} hours ${m} minutes ${s} seconds`}>
        <b>{two(h)}</b>
        <small>h</small>
        <b>{two(m)}</b>
        <small>min</small>
        <b>{two(s)}</b>
        <small>s</small>
      </p>
    </>
  );
}

export const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10_240 ? 0 : 1)} GB` : `${count(Math.round(mb))} MB`);

const [CX, CY, R] = [108, 102, 72];
const MARKS: Record<number, string> = { 100: "100 MB", 1024: "1 GB", 10_240: "10 GB", 102_400: "100 GB" };
/** The dial starts here: below it, memory reads as nothing. */
const LEAST = 16;
/** The point of the dial at a share (0 to 1) of its sweep, from the left end over the top to the right one. */
const on = (share: number, r = R) => {
  const angle = Math.PI * (1 - Math.min(1, Math.max(0, share)));
  return [CX + r * Math.cos(angle), CY - r * Math.sin(angle), Math.cos(angle)] as const;
};
const arc = (from: number, to: number) => {
  const [[x0, y0], [x1, y1]] = [on(from), on(to)];
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/**
 * Memory as a speedometer from blue to lilac. The dial is logarithmic, from 16 MB to the
 * computer's memory (or a little above the most used, where that is not known), with marks at
 * 100 MB, 1 GB and 10 GB: a run's few hundred megabytes and a computer's tens of gigabytes both
 * read on it. The needle shows `value`, a mark shows `peak` while a run computes.
 */
export function Gauge({ value, peak, total }: { value: number; peak?: number; total: number | null }) {
  const id = useId();
  const top = total ?? Math.max(1024, 2 ** Math.ceil(Math.log2(Math.max(value, peak ?? 0, 1) * 4)));
  const share = (mb: number) => (mb <= LEAST ? 0 : Math.min(1, Math.log(mb / LEAST) / Math.log(top / LEAST)));
  const marks = Object.keys(MARKS).map(Number).filter((mb) => share(mb) < 0.94);
  return (
    <>
      <svg className="dial gauge" width={216} height={DIAL} viewBox={`0 0 216 ${DIAL}`} role="img"
        aria-label={`${size(value)} of ${size(top)}${peak != null ? `, at most ${size(peak)}` : ""}`}>
        <defs>
          <linearGradient id={`${id}-dial`} x1={CX - R} x2={CX + R} y1={0} y2={0} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--indigo)" />
            <stop offset="1" stopColor="var(--lilac)" />
          </linearGradient>
        </defs>
        <path className="gauge-track" d={arc(0, 1)} stroke={`url(#${id}-dial)`} />
        <motion.path className="gauge-fill" d={arc(0, 1)} stroke={`url(#${id}-dial)`} initial={{ pathLength: 0, pathSpacing: 1 }} animate={{ pathLength: Math.max(0.001, share(value)) }} transition={{ type: "spring", ...SPRING }} />
        {marks.map((mb) => {
          const [[x0, y0], [x1, y1], [lx, ly, cos]] = [on(share(mb), R - 6), on(share(mb), R + 6), on(share(mb), R + 12)];
          return (
            <g key={mb}>
              <line className="gauge-mark" x1={x0} y1={y0} x2={x1} y2={y1} />
              <text className="chart-label" x={lx} y={ly} dy={ly < CY - R + 20 ? "-0.2em" : "0.32em"} textAnchor={cos < -0.25 ? "end" : cos > 0.25 ? "start" : "middle"}>
                {MARKS[mb]}
              </text>
            </g>
          );
        })}
        {peak != null && peak > value && (
          <motion.circle className="gauge-peak" r={3} initial={false} animate={{ cx: on(share(peak))[0], cy: on(share(peak))[1] }} transition={{ type: "spring", ...SPRING }} />
        )}
        <path className="gauge-needle" d={`M${CX - 4} ${CY}L${CX} ${CY - R + 18}L${CX + 4} ${CY}Z`} style={{ transform: `rotate(${-90 + 180 * share(value)}deg)` }} />
        <circle className="gauge-hub" cx={CX} cy={CY} r={7} />
        <circle className="gauge-hub-dot" cx={CX} cy={CY} r={2.5} />
      </svg>
      <p className="reading">
        <b>{size(value).split(" ")[0]}</b>
        <small>{size(value).split(" ")[1]}</small>
      </p>
    </>
  );
}
