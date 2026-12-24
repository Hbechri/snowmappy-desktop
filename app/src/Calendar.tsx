import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { day as longDay, plusDays } from "./format";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const parts = (date: string) => [+date.slice(0, 4), +date.slice(5, 7) - 1] as const;
const clamp = (date: string, min: string, max: string) => (date < min ? min : date > max ? max : date);
/** The focus on the chosen one of the years or months when they open; one function for every render, so that it runs once. */
const toChosen = (grid: HTMLElement | null) => {
  const chosen = grid?.querySelector<HTMLElement>('[aria-pressed="true"]');
  chosen?.scrollIntoView({ block: "center" });
  chosen?.focus({ preventScroll: true });
};

type View = "days" | "months" | "years";
type Props = { label: string; value: string; min: string; max: string; onChange: (date: string) => void; range?: [string, string] };

/**
 * A day, chosen on a month that slides as it turns. The title steps out to the months and the
 * years, for runs that start long ago. Arrows move by a day or a week, Page Up and Down by a
 * month, Enter picks, Escape closes. The days of the run between `range` are tinted.
 */
export function DateField({ label, value, min, max, onChange, range }: Props) {
  const id = `--date-${useId().replace(/\W/g, "")}`;
  const pop = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(() => clamp(value || max, min, max));
  const [view, setView] = useState<View>("days");
  const [turn, setTurn] = useState(0); // -1 back, 1 forward: where the next month comes from
  const [year, month] = parts(cursor);

  const moveTo = (date: string, focus = true) => {
    const next = clamp(date, min, max);
    setTurn(next.slice(0, 7) > cursor.slice(0, 7) ? 1 : next.slice(0, 7) < cursor.slice(0, 7) ? -1 : 0);
    setCursor(next);
    if (focus) requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
  };
  const month_ = (by: number) => {
    const [y, m] = parts(cursor);
    const last = new Date(Date.UTC(y, m + by + 1, 0)).getUTCDate();
    moveTo(iso(y, m + by, Math.min(+cursor.slice(8), last)), false);
  };
  const pick = (date: string) => {
    onChange(date);
    pop.current?.hidePopover();
  };
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (by) moveTo(plusDays(cursor, by));
    else if (e.key === "PageUp" || e.key === "PageDown") {
      const [y, m] = parts(cursor);
      moveTo(iso(y, m + (e.key === "PageUp" ? -1 : 1), Math.min(+cursor.slice(8), 28)));
    } else return;
    e.preventDefault();
  };

  // the weeks of the month shown, Monday first, padded with the days around it
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, i) => iso(year, month, 1 - lead + i));
  const [minYear] = parts(min);
  const [maxYear] = parts(max);

  return (
    <div className="field date-field" data-value={value}>
      <span className="field-label">{label}</span>
      <button
        type="button"
        className="date-button"
        aria-label={`${label}: ${value ? longDay(value) : "not chosen"}`}
        popoverTarget={id}
        style={{ anchorName: id } as CSSProperties}
        onClick={() => {
          setView("days");
          setTurn(0);
          setCursor(clamp(value || range?.[0] || max, min, max));
        }}
        data-empty={!value || undefined}
      >
        <CalendarDays aria-hidden="true" />
        {value ? longDay(value) : "Choose a day"}
      </button>
      <div
        id={id}
        ref={pop}
        popover="auto"
        className="calendar"
        role="dialog"
        aria-label={label}
        style={{ positionAnchor: id } as CSSProperties}
        onToggle={(e) => (e as unknown as ToggleEvent).newState === "open" && requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus())}
        // left with the keyboard, it closes; its own button closes it by itself
        onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== e.currentTarget.previousElementSibling && pop.current?.hidePopover()}
      >
        <header className="calendar-head">
          <button type="button" className="btn round quiet" aria-label="Previous month" disabled={view !== "days" || cursor.slice(0, 7) <= min.slice(0, 7)} onClick={() => month_(-1)}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <button type="button" className="calendar-title" data-open={view !== "days" || undefined} aria-label={view === "days" ? `${MONTHS[month]} ${year}: choose another month or year` : "Back to the days"} onClick={() => setView(view === "days" ? "years" : "days")}>
            {view === "days" ? `${MONTHS[month]} ${year}` : view === "months" ? year : `${minYear} to ${maxYear}`}
            <ChevronDown aria-hidden="true" />
          </button>
          <span className="sr" aria-live="polite">
            {MONTHS[month]} {year}
          </span>
          <button type="button" className="btn round quiet" aria-label="Next month" disabled={view !== "days" || cursor.slice(0, 7) >= max.slice(0, 7)} onClick={() => month_(1)}>
            <ChevronRight aria-hidden="true" />
          </button>
        </header>

        {view === "days" && (
          <motion.div key={cursor.slice(0, 7)} className="calendar-days" ref={grid} role="group" aria-label={`${MONTHS[month]} ${year}`} onKeyDown={keys}
            initial={{ opacity: 0, x: turn * 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}>
            {WEEK.map((w) => (
              <span key={w} className="weekday" aria-hidden="true">
                {w}
              </span>
            ))}
            {days.map((d) => {
              const out = d < min || d > max;
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  tabIndex={d === cursor ? 0 : -1}
                  disabled={out}
                  aria-label={longDay(d)}
                  aria-pressed={d === value}
                  data-other={d.slice(5, 7) !== cursor.slice(5, 7) || undefined}
                  data-today={d === new Date().toISOString().slice(0, 10) || undefined}
                  data-between={(range && range[0] && range[1] && d > range[0] && d < range[1]) || undefined}
                  data-end={(range && (d === range[0] || d === range[1]) && d !== value) || undefined}
                  onFocus={() => setCursor(d)}
                  onClick={() => pick(d)}
                >
                  {+d.slice(8)}
                </button>
              );
            })}
          </motion.div>
        )}

        {view === "years" && (
          <motion.div className="calendar-grid years" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            ref={toChosen}>
            {Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i).map((y) => (
              <button key={y} type="button" aria-pressed={y === year} onClick={() => (moveTo(clamp(iso(y, month, 1), min, max), false), setView("months"))}>
                {y}
              </button>
            ))}
          </motion.div>
        )}

        {view === "months" && (
          <motion.div className="calendar-grid" ref={toChosen} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}>
            {MONTHS.map((name, m) => {
              const start = iso(year, m, 1);
              const end = iso(year, m + 1, 0);
              return (
                <button key={name} type="button" aria-pressed={m === month} disabled={end < min || start > max} onClick={() => (moveTo(iso(year, m, Math.min(+cursor.slice(8), 28))), setView("days"))}>
                  {name.slice(0, 3)}
                </button>
              );
            })}
          </motion.div>
        )}
      </div>
    </div>
  );
}
