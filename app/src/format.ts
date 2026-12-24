import type { Run, State } from "./api";

/** What each state is called on screen. */
export const STATE: Record<State, string> = {
  queued: "Starting, or waiting for another run to finish",
  computing: "Running",
  done: "Done",
  failed: "Stopped by an error",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};

export const canResume = (run: Run) => ["cancelled", "failed", "interrupted"].includes(run.state);
/** Days in the result: each day needs 3 days before it and 2 after. */
export const daysOut = (run: Run) => run.days_out ?? Math.max(0, run.request.input.days - 5);
export const isLive = (run: Run) => run.state === "queued" || run.state === "computing";
/** A run kept up to date that has finished once: it shows as done whatever its updates are doing. */
export const kept = (run: Run) => !!run.follow && !!run.last_day;

const utc = (iso: string) => new Date(iso + "T00:00:00Z");

/** A date as the window writes it: every month in three letters, where British English has "Sept". */
const dated = (at: Date, parts: Intl.DateTimeFormatOptions) => at.toLocaleString("en-GB", parts).replace("Sept", "Sep");

/** "1 Sep 2019" from an ISO date. */
export const day = (iso: string) => dated(utc(iso), { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
/** "15 Dec 2026, 06:14" in local time, from an ISO time. */
export const moment = (iso: string) => dated(new Date(iso), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The first and last day of a run's result: those of its last complete result, else from its inputs. */
export const resultDays = (run: Run): [string, string] =>
  run.first_day && run.last_day ? [run.first_day, run.last_day] : [plusDays(run.request.input.first_day, 3), plusDays(run.request.input.last_day, -2)];

type FollowLine = { kind: "off" | "finished" | "adding" | "signin" | "problem" | "stale" | "stopped" | "ok"; text: string; tone: State; problem?: string };

/**
 * Where a kept run stands, the first that holds of these, with the colour of a state and the
 * sentence of a problem. An interrupted or cancelled update of a run that is on is resumed at a check.
 */
export function followLine(run: Run): FollowLine | null {
  const f = run.follow;
  if (!f || !kept(run)) return null;
  const { at, error } = f.checked ?? {};
  if (!f.on) return { kind: "off", text: "Updates off", tone: "cancelled" };
  if (f.finished) return { kind: "finished", text: `Finished, to ${day(run.last_day!)}`, tone: "done" };
  if (isLive(run)) return { kind: "adding", text: "Adding days", tone: "computing" };
  if (error?.kind === "signin") return { kind: "signin", text: "Sign in to update", tone: "interrupted", problem: error.message };
  if (run.state === "failed" || error?.kind === "other") return { kind: "problem", text: "Update problem", tone: "failed", problem: run.state === "failed" ? run.error : error?.message };
  // no successful check for a day, or none at all while checks fail
  if (at ? Date.now() - Date.parse(at) > 86_400_000 : error)
    return { kind: "stale", text: at ? `Not checked since ${dated(new Date(at), { day: "numeric", month: "short", year: at.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric" })}` : "Not checked yet", tone: "interrupted", problem: error?.message };
  if (canResume(run)) return { kind: "stopped", text: "Update interrupted", tone: "interrupted", problem: "It goes on at the next check, within 30 minutes." };
  return { kind: "ok", text: "Up to date", tone: "done" };
}

/** "31.0625° N" from a latitude (`"N", "S"`), "7.5000° W" from a longitude (`"E", "W"`). */
export const degrees = (value: number, positive: string, negative: string, digits = 4) => `${Math.abs(value).toFixed(digits)}° ${value < 0 ? negative : positive}`;

/** A message of the runner, whose dates are ISO for every client, with its dates as the window writes them; not those in the paths it names. */
export const withDays = (text: string) => text.replace(/(?:[A-Za-z]:|\\)[\\/][^:]*|\b\d{4}-\d{2}-\d{2}\b/g, (found) => (/^\d/.test(found) ? day(found) : found));

/** Whole days from one ISO date to another. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Terra's last day of data. After it Aqua, the other satellite, goes on alone. */
export const TERRA_LAST = "2026-12-01";
export const AFTER_TERRA = "The Terra satellite stopped on 1 December 2026: later days come from Aqua alone, with more gaps to fill.";

/** The ISO date `n` days after `iso`. */
export const plusDays = (iso: string, n: number) => new Date(utc(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** When a run was started, in local time, from its id (`YYYYMMDD-HHMMSS-mmm`, UTC). */
export function started(id: string): string {
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(id);
  if (!m) return "";
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return dated(new Date(Date.UTC(y, mo - 1, d, h, mi, s)), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** "38 s", "3 min 32 s", "1 h 12 min". */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** An estimate, no finer than it can be: "about 35 s", "about 2 min", "about 1 h 10 min". */
export function roughly(seconds: number): string {
  if (seconds < 60) return `about ${Math.max(5, Math.round(seconds / 5) * 5)} s`;
  if (seconds < 3570) return `about ${Math.round(seconds / 60)} min`;
  const tens = Math.round(seconds / 600);
  return `about ${Math.floor(tens / 6)} h ${(tens % 6) * 10} min`;
}

export const count = (n: number) => n.toLocaleString("en-GB");

/** The number in a text typed by a person, with a decimal point or a decimal comma; NaN when it is empty or anything else. */
export const decimal = (text: string) => (text.trim() ? Number(text.trim().replace(",", ".")) : NaN);

/** A message of the engine as the window shows it: its dates in words, a capital first, a full stop last. */
export const sentence = (text: string) => {
  const said = withDays(text);
  return said && said.charAt(0).toUpperCase() + said.slice(1) + (/[.!?]$/.test(said) ? "" : ".");
};
