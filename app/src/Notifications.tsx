import { Bell, CheckCheck, ChevronRight, KeyRound, LoaderCircle, Plus, RefreshCw, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { backend, type Notice, type Run, type Update } from "./api";
import { count, day, followLine, moment } from "./format";
import { Long, Message } from "./ui";

/** Every update of every run kept up to date, newest first, read again when a run gains one or has them seen. */
export function useUpdates(runs: Run[] | null) {
  const [found, setFound] = useState<Update[]>([]);
  const key = runs?.map((r) => `${r.id} ${r.follow?.updates} ${r.follow?.unseen}`).join() ?? "";
  useEffect(() => {
    let left = false;
    backend.updates().then((u) => !left && setFound(u), () => {});
    return () => void (left = true);
  }, [key]);
  return found;
}

/** What needs the person: a sign-in for the runs waiting for one, runs that could not be updated, FSC stores that could not grow. */
function troubles(runs: Run[]) {
  const signin = runs.filter((r) => followLine(r)?.kind === "signin");
  const failing = runs.filter((r) => followLine(r)?.kind === "problem");
  const fsc = runs.filter((r) => r.follow?.fsc_error);
  return { signin, failing, fsc, count: (signin.length ? 1 : 0) + failing.length + fsc.length };
}

/** The count beside the bell: updates not seen yet, and problems. */
export const unread = (runs: Run[]) => runs.reduce((n, r) => n + (r.follow?.unseen ?? 0), 0) + troubles(runs).count;

export const newDays = (n: number) => `${count(n)} new ${n === 1 ? "day" : "days"}`;
const local = (at: Date) => at.toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
/** "Today", "Yesterday" or the date an update arrived, in local time. */
function arrived(at: string) {
  const [then, now] = [local(new Date(at)), new Date()];
  return then === local(now) ? "Today" : then === local(new Date(now.getTime() - 86_400_000)) ? "Yesterday" : day(then);
}

/**
 * What happened to the runs kept up to date: first what needs the person, then the new days,
 * newest first, by the day they arrived. Each opens its run, which marks it seen.
 */
export function Notifications({ runs, onRun, onAccount, onNew }: { runs: Run[]; onRun: (id: string) => void; onAccount: () => void; onNew: () => void }) {
  const updates = useUpdates(runs);
  const { signin, failing, fsc } = troubles(runs);
  const followed = runs.some((r) => r.follow?.active);
  const [problem, setProblem] = useState("");
  // Check now turns until a run's check has moved on, or for 20 s
  const checks = runs.map((r) => `${r.state} ${r.follow?.checked?.at} ${r.follow?.checked?.error?.at}`).join();
  const [asked, setAsked] = useState<string | null>(null);
  const checking = asked === checks;
  // the last look at Earth Engine, so that a check that found nothing is seen to have looked
  const last = runs.flatMap((r) => (r.follow?.checked?.at ? [r.follow.checked] : [])).sort((a, b) => a.at!.localeCompare(b.at!)).at(-1);
  // and one that could not reach it since: the other failures have a notice of their own
  const failed = runs.flatMap((r) => (r.follow?.checked?.error?.kind === "offline" ? [r.follow.checked.error] : [])).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const missed = failed && failed.at > (last?.at ?? "") ? failed : null;
  useEffect(() => {
    if (!checking) return;
    const timer = setTimeout(() => setAsked(null), 20_000);
    return () => clearTimeout(timer);
  }, [checking]);
  const check = () => {
    if (checking) return;
    setAsked(checks);
    backend.checkNow().then(() => setProblem(""), (e) => (setAsked(null), setProblem(String(e))));
  };
  const groups: [string, Update[]][] = [];
  for (const u of updates) {
    const when = arrived(u.at);
    if (groups.at(-1)?.[0] === when) groups.at(-1)![1].push(u);
    else groups.push([when, [u]]);
  }

  return (
    <article className="page narrow">
      <header className="page-head">
        <h1>Notifications</h1>
        <div className="actions">
          <button type="button" className="btn" disabled={!followed} aria-disabled={checking || undefined} onClick={check}>
            {checking ? <LoaderCircle className="spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {checking ? "Checking" : "Check now"}
          </button>
          <button type="button" className="btn" aria-disabled={!updates.some((u) => !u.seen) || undefined} onClick={() => backend.markSeen().catch((e) => setProblem(String(e)))}>
            <CheckCheck aria-hidden="true" />
            Mark all as read
          </button>
        </div>
      </header>

      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}
      {(last || missed) && (
        <p className="note" role="status">
          {last && `Last check: ${moment(last.at!)}. `}
          {last?.latest && `The newest day in Earth Engine is ${day(last.latest)}. `}
          {missed && (
            <>
              The check of {moment(missed.at)} failed: <Message>{missed.message}</Message>
            </>
          )}
        </p>
      )}
      {signin.length > 0 && (
        <p className="notice">
          <KeyRound aria-hidden="true" />
          <span>
            The Google sign-in has ended. Sign in again to keep {count(signin.length)} {signin.length === 1 ? "run" : "runs"} up to date.
          </span>
          <button type="button" className="btn" onClick={onAccount}>
            Sign in
          </button>
        </p>
      )}
      {failing.map((r) => (
        <p key={r.id} className="notice" data-tone="bad">
          <TriangleAlert aria-hidden="true" />
          <span>
            <b>
              <Long>{r.request.name}</Long>
            </b>{" "}
            could not be updated. <Message>{followLine(r)?.problem ?? ""}</Message>
          </span>
          <button type="button" className="btn" onClick={() => onRun(r.id)}>
            Open the run
          </button>
        </p>
      ))}
      {fsc.map((r) => (
        <p key={`fsc ${r.id}`} className="notice" data-tone="bad">
          <TriangleAlert aria-hidden="true" />
          <span>
            The fractional snow cover saved from{" "}
            <b>
              <Long>{r.request.name}</Long>
            </b>{" "}
            did not grow. <Message>{r.follow?.fsc_error ?? ""}</Message>
          </span>
          <button type="button" className="btn" onClick={() => onRun(r.id)}>
            Open the run
          </button>
        </p>
      ))}

      {groups.length ? (
        <section className="card">
          <h2>New days</h2>
          {groups.map(([when, list]) => (
            <section key={when} className="news" aria-label={when}>
              <h3>{when}</h3>
              <ul>
                {list.map((u) => (
                  <li key={`${u.id} ${u.at}`}>
                    <button type="button" className="row" onClick={() => onRun(u.id)}>
                      {u.seen ? <i className="dot" data-seen="" aria-hidden="true" /> : <i className="dot" role="img" aria-label="Not seen yet" />}
                      <span>
                        <b>
                          {newDays(u.days)} in {u.name}
                        </b>
                        <small>{u.first === u.last ? day(u.last) : `${day(u.first)} to ${day(u.last)}`}</small>
                      </span>
                      <small>{new Date(u.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</small>
                      <ChevronRight className="row-go" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      ) : (
        <section className="card empty">
          <span className="empty-mark">
            <Bell aria-hidden="true" />
          </span>
          <h2>{followed ? "No new days yet" : "No notifications yet"}</h2>
          <p>
            {followed
              ? "Runs kept up to date are checked every 6 hours, and the days they gain are listed here. Earth Engine adds MODIS days a few days late; Check now looks at once."
              : "The new days of runs kept up to date are listed here, with anything that holds them up. Turn on Keep up to date in the dates of a new run: SnowMapPy then checks Earth Engine every 6 hours."}
          </p>
          {!followed && (
            <button type="button" className="btn primary" onClick={onNew}>
              <Plus aria-hidden="true" />
              New run
            </button>
          )}
        </section>
      )}
    </article>
  );
}

/**
 * New days, said once at the bottom right. It goes after 8 s of the window being looked at (not
 * while the pointer or the keyboard is on it), with Escape or its close button, and never takes the
 * focus; closed with the focus in it, it gives the focus to the page.
 */
export function Popup({ notice, onOpen, onClose }: { notice: (Notice & { at: number }) | null; onOpen: (notice: Notice) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const close = () => {
    if (box.current?.contains(document.activeElement)) document.querySelector("main")?.focus();
    onClose();
  };
  useEffect(() => {
    if (!notice) return;
    let left = 8000;
    const tick = setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus() && !box.current?.matches(":hover, :focus-within")) left -= 250;
      if (left <= 0) onClose();
    }, 250);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => (clearInterval(tick), window.removeEventListener("keydown", key));
  }, [notice]);
  const one = notice?.runs.length === 1 ? notice.runs[0] : null;

  return (
    <div className="popups" role="status">
      <AnimatePresence>
        {notice && (
          <motion.div key={notice.at} ref={box} className="popup"
            initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}>
            <Bell aria-hidden="true" />
            <p>
              <b>
                <Long>{one ? `${newDays(one.days)} in ${one.name}` : `New days in ${notice.runs.length} runs`}</Long>
              </b>
              <small>{one ? `To ${day(one.last)}` : notice.runs.map((r) => r.name).join(", ")}</small>
            </p>
            <button type="button" className="btn" onClick={() => onOpen(notice)}>
              Open
            </button>
            <button type="button" className="btn round quiet" aria-label="Close" onClick={close}>
              <X aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
