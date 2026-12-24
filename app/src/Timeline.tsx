import type { Run } from "./api";
import { count, daysOut, resultDays } from "./format";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pct = (fraction: number) => `${Math.min(100, Math.max(0, fraction * 100))}%`;
/** How far a layer of the track reaches; the stylesheet moves it there. */
const at = (fraction: number) => ({ "--at": pct(fraction) }) as React.CSSProperties;

/** Month starts between two ISO dates, as positions along the series (0 to 1). */
export function monthStarts(first: string, last: string) {
  const [t0, t1] = [Date.parse(first), Date.parse(last) + 86_400_000];
  const start = new Date(t0);
  const marks = [];
  for (let m = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)); m.getTime() < t1; m.setUTCMonth(m.getUTCMonth() + 1)) {
    marks.push({ at: (m.getTime() - t0) / (t1 - t0), month: m.getUTCMonth(), year: m.getUTCFullYear() });
  }
  return marks;
}

/**
 * The marks to name, at most `most` of them so that they never touch: every month, else every
 * second, every quarter, every half year, or the years alone.
 */
export function monthLabels(marks: ReturnType<typeof monthStarts>, most = 14) {
  const every = [1, 2, 3, 6].find((k) => Math.ceil(marks.length / k) <= Math.max(1, most)) ?? 12;
  return marks.filter((m) => m.month % every === 0).map((m) => ({ at: m.at, text: m.month === 0 || every === 12 ? String(m.year) : MONTHS[m.month] }));
}

/**
 * The run drawn as the time series it fills: the days of the series from left to right, and
 * how far reading, computing and saving have got along them.
 */
export function Timeline({ run }: { run: Run }) {
  const [first_day, last_day] = resultDays(run);
  const total = daysOut(run);
  const saved = run.written ?? 0;
  const part = (n: number | undefined, of: number | undefined) => (n && of ? n / of : 0);
  const marks = monthStarts(first_day, last_day);
  return (
    <div className="timeline">
      <div
        className="timeline-track"
        data-state={run.state}
        role="progressbar"
        aria-label="Days saved"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={saved}
        aria-valuetext={`${count(saved)} of ${count(total)} days saved`}
      >
        <div className="timeline-read" style={at(part(run.ingested, run.days_in))} />
        <div className="timeline-computed" style={at(part(run.computed, run.days_out))} />
        <div className="timeline-saved" style={at(part(run.written, run.days_out))} />
        {marks.map((m) => (
          <i key={m.at} className="timeline-tick" style={{ left: pct(m.at) }} />
        ))}
      </div>
      <div className="timeline-months" aria-hidden="true">
        <span style={{ left: 0 }}>{`${MONTHS[new Date(first_day).getUTCMonth()]} ${first_day.slice(0, 4)}`}</span>
        {monthLabels(marks, 8)
          .filter((m) => m.at > 0.11 && m.at < 0.94)
          .map((m) => (
            <span key={m.at} style={{ left: pct(m.at) }}>
              {m.text}
            </span>
          ))}
      </div>
      <ul className="key">
        {[["Saved to disk", "#fff"], ["Computed", "#aab4f3"], [run.request.input.source === "earth_engine" ? "Downloaded" : "Read from the inputs", "#6474e8"]].map(([name, colour]) => (
          <li key={name} style={{ "--swatch": colour } as React.CSSProperties}>
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}
