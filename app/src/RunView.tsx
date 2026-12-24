import { ChevronDown, CopyPlus, FolderOpen, History, KeyRound, RotateCw, Square, Trash2 } from "lucide-react";
import { Suspense, lazy, useEffect, useState } from "react";
import { backend, type Run } from "./api";
import { AFTER_TERRA, TERRA_LAST, canResume, count, day, daysOut, followLine, isLive, moment, plusDays, resultDays, roughly, started, withDays } from "./format";
import { Gauge, size, Stopwatch } from "./Meters";
import { hasOutput, outputOf } from "./RunActions";
import { Timeline } from "./Timeline";
import { Info, Long, Num, Opening, OtherFormats, Message, StateChip } from "./ui";

// the map library is large: it is fetched when a result is first shown
export const ResultView = lazy(() => import("./ResultView"));

export const METHOD = { nearest: "Nearest neighbour", linear: "Linear interpolation", cubic: "Cubic spline" };
export const SPATIAL = { elevation_mean: "Regional snowline", neighbor_based: "Local snowline", none: "None" };

/** Parts joined into one line that starts with a capital: the parts that are not false. */
const joined = (parts: (string | false)[]) => {
  const text = parts.filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** The memory of this computer, asked once. */
let memory: Promise<number | null> | undefined;

/** The page of a run. `later` is the run that has replaced its result since, `signedOut` whether nobody is signed in to Earth Engine. */
export function RunView({ run, later, signedOut, onRun, onReuse, onDelete, onAccount }: { run: Run; later?: Run; signedOut: boolean; onRun: (id: string) => void; onReuse: () => void; onDelete: () => void; onAccount: () => void }) {
  const [problem, setProblem] = useState("");
  const act = (action: Promise<unknown>) => action.then(() => setProblem(""), (e) => setProblem(String(e)));
  const { request, follow } = run;
  const { input } = request;
  const total = daysOut(run);
  const saved = run.written ?? 0;
  const speed = run.state === "computing" ? (run.days_per_s ?? 0) : 0;
  const output = outputOf(run);
  const running = run.state === "computing";
  const live = isLive(run);
  const [first, last] = resultDays(run);
  const [computer, setComputer] = useState<number | null>(null);
  useEffect(() => void (memory ??= backend.computerMemory().catch(() => null)).then(setComputer), []);

  // a run kept up to date that finished once stays done while it adds days: its switch is the control
  const line = followLine(run);
  const kept = !!line;
  const waits = kept && run.follow!.on && canResume(run);
  // its new days are seen while it is on screen
  useEffect(() => void (follow?.unseen && backend.markSeen(run.id).catch(() => {})), [run.id, follow?.unseen]);
  // the switch shows what was asked until the run says so too
  const [want, setWant] = useState<boolean | null>(null);
  useEffect(() => setWant(null), [follow?.on]);
  const keepUp = (on: boolean) => (setWant(on), backend.setFollow(run.id, on).then(() => setProblem(""), (e) => (setWant(null), setProblem(String(e)))));

  // how the run went; a run already finished opens on its map, with this under it (one seen finishing keeps it on top)
  const [mapFirst] = useState(run.state === "done" || kept);
  const meters = (
    <div className="top meters">
      <section className="field-card" data-live={live || undefined}>
        <p className="figure">
          <b>
            <Num value={total ? Math.floor((100 * saved) / total) : 0} format={(n) => `${n}\u202f%`} />
          </b>
          <span>
            <Num value={saved} /> of {count(total)} days saved
          </span>
        </p>
        <Timeline run={run} />
        {canResume(run) && !kept && !later && (
          <div className="next">
            {signedOut && input.source === "earth_engine" ? (
              <button type="button" className="btn primary" onClick={onAccount}>
                <KeyRound aria-hidden="true" />
                Sign in to resume
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => act(backend.resumeRun(run.id))}>
                <RotateCw aria-hidden="true" />
                Resume run
              </button>
            )}
            <Info about="resuming">
              <p>
                {run.state === "failed"
                  ? "Tries again from the last saved day. If the error comes from the settings, start a new run with other settings."
                  : "Continues after the last saved day. The result is the same as an uninterrupted run."}
              </p>
            </Info>
          </div>
        )}
      </section>
      <section className="meter" aria-label="Time taken">
        <h2>Time taken</h2>
        <Stopwatch seconds={run.elapsed_s ?? 0} running={running} />
        <small>{speed > 0 ? joined([`${roughly((total - (run.computed ?? 0)) / speed)} left`]) : `Started ${started(run.id)}`}</small>
      </section>
      <section className="meter" aria-label={running ? "Memory" : "Most memory used"}>
        <h2>{running ? "Memory" : "Most memory used"}</h2>
        <Gauge value={(running ? run.ram_mb : run.peak_ram_mb) ?? 0} peak={running ? run.peak_ram_mb : undefined} total={computer} />
        <small>{joined([running && `at most ${size(run.peak_ram_mb ?? 0)} so far`, computer != null && `of ${size(computer)} on this computer`]) || "While the run computed"}</small>
      </section>
    </div>
  );

  return (
    <article className="page">
      <header className="page-head">
        <div>
          <h1>
            <Long>{request.name}</Long>
          </h1>
          <div className="standing" role="status">
            <StateChip state={line?.tone ?? run.state}>{line?.text}</StateChip>
            {live && !kept && (
              <Info about="a run in progress">
                <p>The run keeps going if you close this window. Cancelling keeps the days already saved, and the run can be resumed later.</p>
              </Info>
            )}
          </div>
        </div>
        {kept &&
          (follow!.finished ? (
            !follow!.on && <span className="finished">Finished, to {day(run.last_day!)}</span>
          ) : (
            <label className="switch">
              <input type="checkbox" checked={want ?? follow!.on} onChange={(e) => keepUp(e.target.checked)} />
              <span>
                <b>Keep up to date</b>
              </span>
            </label>
          ))}
        {(line?.problem || line?.kind === "signin" || waits) && (
          <p className="why" role="status">
            {line?.problem && <Message>{line.problem}</Message>}{" "}
            {line?.kind === "signin" ? (
              <button type="button" className="link" onClick={onAccount}>
                Sign in
              </button>
            ) : (
              waits && (
                <button type="button" className="link" onClick={() => act(backend.resumeRun(run.id))}>
                  Resume
                </button>
              )
            )}
          </p>
        )}
        <div className="actions">
          {!later && (
            <button type="button" className="btn" disabled={!hasOutput(run)} onClick={() => act(backend.showInFolder(output))}>
              <FolderOpen aria-hidden="true" />
              Show in folder
            </button>
          )}
          <OtherFormats waiting={live ? !hasOutput(run) : undefined} />
          <button type="button" className="btn" onClick={onReuse}>
            <CopyPlus aria-hidden="true" />
            Edit and run again
          </button>
          {live && !kept ? (
            <button type="button" className="btn" onClick={() => act(backend.cancelRun(run.id))}>
              <Square aria-hidden="true" />
              Cancel run
            </button>
          ) : (
            <button type="button" className="btn quiet" aria-disabled={live || undefined} title={live ? "Wait until the days are added, or switch updates off" : undefined} onClick={() => live || onDelete()}>
              <Trash2 aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </header>

      {run.error && !kept && (
        <p className="problem" role="alert">
          <Message>{run.error}</Message>
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}

      {!mapFirst && meters}

      {later && (
        <p className="notice">
          <History aria-hidden="true" />
          <span>A later run, started {started(later.id)}, has replaced this result in its folder.</span>
          <button type="button" className="btn" onClick={() => onRun(later.id)}>
            Open that run
          </button>
        </p>
      )}
      {(saved > 0 || kept) && !later && (
        <Suspense fallback={<Opening />}>
          {/* a kept run's map is read again once an update ends, not at each block it saves */}
          <ResultView path={output} written={kept && live ? undefined : saved} live={live && !kept} adding={live} job={run.id} made={run.result_id} follow={!!request.follow} shapefile={request.shapefile} />
        </Suspense>
      )}
      {mapFirst && meters}

      <details className="card about">
        <summary>
          <h2>About this run</h2>
          <ChevronDown aria-hidden="true" />
        </summary>
        <dl className="details">
          <dt>Result</dt>
          <dd className="path">
            <Long>{output}</Long>
          </dd>
          <dt>Region</dt>
          <dd className="path">
            <Long>{request.shapefile ?? request.from_cached ?? ""}</Long>
          </dd>
          <dt>Days</dt>
          <dd>
            {day(first)} to {day(last)}
            <Info about="the days">
              <p>
                The inputs run from {day(plusDays(first, -3))} to {day(plusDays(last, 2))}: each day needs 3 days before it and 2 after.
              </p>
            </Info>
          </dd>
          {follow && (
            <>
              <dt>Last check</dt>
              <dd>
                {follow.checked?.at ? moment(follow.checked.at) : "Not yet"}
                {follow.checked?.error && (
                  <small>
                    ; the one of {moment(follow.checked.error.at)} failed: {withDays(follow.checked.error.message)}
                  </small>
                )}
              </dd>
              <dt>{input.source === "earth_engine" ? "Newest day in Earth Engine" : "Newest day in the inputs"}</dt>
              <dd>
                {follow.checked?.latest ? day(follow.checked.latest) : "Not known yet"}
                <Info about="the newest day">
                  <p>
                    Each day of the result needs the 2 days after it{input.source === "earth_engine" && ", and Earth Engine's newest day is not downloaded"}: the result runs to{" "}
                    {input.source === "earth_engine" ? 3 : 2} days before the newest day.
                  </p>
                </Info>
              </dd>
              <dt>Stop date</dt>
              <dd>{follow.until ? day(follow.until) : "None: the result keeps growing"}</dd>
            </>
          )}
          <dt>MODIS data</dt>
          <dd>
            {input.source === "earth_engine"
              ? "Downloaded from Earth Engine while the run computes"
              : `Saved on this computer: ${count(input.rows ?? 0)} × ${count(input.cols ?? 0)} pixels, ${input.aqua ? "Terra and Aqua" : "Terra only"}`}
            {input.source === "earth_engine" && plusDays(last, 2) > TERRA_LAST && (
              <Info about="the satellites">
                <p>{AFTER_TERRA}</p>
              </Info>
            )}
          </dd>
          <dt>Temporal correction</dt>
          <dd>{METHOD[request.method]}</dd>
          <dt>Spatial correction</dt>
          <dd>{SPATIAL[request.spatial]}</dd>
          <dt>Stored as</dt>
          <dd>{request.dtype === "uint8" ? "Whole numbers (uint8)" : "float16, as the published version"}</dd>
          <dt>Started</dt>
          <dd>{started(run.id)}</dd>
        </dl>
      </details>
    </article>
  );
}
