import { ArrowRight, ChartLine, Check, ChevronRight, FileDown, FolderOpen, Map as MapIcon, RefreshCw } from "lucide-react";
import type { MouseEvent } from "react";
import type { Account, Run } from "./api";
import { canResume, count, day, daysOut as total, followLine, isLive, kept, resultDays, started } from "./format";
import { newDays, useUpdates } from "./Notifications";
import { replacedBy } from "./RunActions";
import { Timeline } from "./Timeline";
import { Long, Num, StateChip, StateIcon } from "./ui";

const span = (run: Run) => resultDays(run).map(day).join(" to ");

/**
 * Where every run stands: the one to look at first, what is on disk, and the whole list. Before
 * the first run, the steps to it in its place, each ticked off as it is done, a way in for a result
 * made elsewhere, and what a run gives.
 */
export function Home({ runs, account, onRun, onMenu, onNew, onAccount, onNotifications, onOpen }: { runs: Run[] | null; account: Account | null; onRun: (id: string) => void; onMenu: (run: Run) => (e: MouseEvent<HTMLElement>) => void; onNew: () => void; onAccount: () => void; onNotifications: () => void; onOpen: () => void }) {
  const latest = useUpdates(runs).slice(0, 3);
  if (!runs) return <p className="page note">Looking for runs.</p>;
  // the run to look at first: the one that is working, else one that waits, else the newest; a run kept up to date only when there is no other
  const lead = runs.find((r) => r.state === "computing" && !kept(r)) ?? runs.find((r) => isLive(r) && !kept(r)) ?? runs.find((r) => !kept(r)) ?? runs[0];
  const live = lead && isLive(lead) && !kept(lead);
  // a result that a later run has replaced is counted with that run alone
  const here = runs.filter((r) => !replacedBy(r, runs));
  const done = here.filter((r) => r.state === "done" || kept(r));
  const ready = done.length;
  const newest = done.map((r) => resultDays(r)[1]).sort().at(-1);
  // the runs kept up to date, and the one furthest behind, so that a stalled one shows
  const watched = runs.filter((r) => kept(r) && r.follow!.active);
  const fresh = watched.filter((r) => followLine(r)!.kind === "ok").length;
  const behind = watched.map((r) => r.last_day!).sort()[0];

  return (
    <article className="page">
      <header className="page-head">
        <div>
          <h1>Your snow maps</h1>
        </div>
      </header>

      <div className="top">
        {!lead ? (
          <section className="field-card">
            <h2>Make your first snow map</h2>
            <ol className="steps live">
              {[
                { text: "Sign in to Earth Engine with your Google account", done: !!account?.signed_in, act: "Sign in", go: onAccount },
                { text: "Choose the Cloud project your requests go to", done: !!account?.project, act: "Choose a project", go: onAccount },
                { text: "Choose a region and two dates, then start the run", done: false, act: "New run", go: onNew },
              ].map((step, k, all) => {
                const next = !step.done && all.slice(0, k).every((s) => s.done);
                return (
                  <li key={k} data-done={step.done || undefined} data-next={next || undefined}>
                    <span className="step-mark">
                      {step.done ? <Check aria-hidden="true" /> : k + 1}
                      {step.done && <span className="sr">Done</span>}
                    </span>
                    <span>{step.text}</span>
                    {next && (
                      <button type="button" className="btn primary" onClick={step.go}>
                        {step.act}
                        <ArrowRight aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ) : (
          <section className="field-card" data-live={live || undefined}>
            <h2>
              <Long>{lead.request.name}</Long>
            </h2>
            <p className="figure">
              <b>
                <Num value={total(lead) ? Math.floor((100 * (lead.written ?? 0)) / total(lead)) : 0} format={(n) => `${n}\u202f%`} />
              </b>
              <span>
                {lead.state === "done"
                  ? `All ${count(total(lead))} days are saved`
                  : `${count(lead.written ?? 0)} of ${count(total(lead))} days saved${canResume(lead) ? ", ready to resume" : lead.state === "queued" ? ", waiting" : ""}`}
              </span>
            </p>
            <Timeline run={lead} />
            <p className="actions">
              <button type="button" className="btn primary" onClick={() => onRun(lead.id)}>
                {live ? "Follow the run" : lead.state === "done" || kept(lead) ? "Open the map" : "Open the run"}
                <ArrowRight aria-hidden="true" />
              </button>
            </p>
          </section>
        )}
        {!lead && (
          <section className="card have" aria-labelledby="have">
            <h2 id="have">Have a result already?</h2>
            <p>A result folder (.zarr) made by this app, or by version 1.0 or later of its Python package, opens on the map.</p>
            <button type="button" className="btn" onClick={onOpen}>
              <FolderOpen aria-hidden="true" />
              Open a result
            </button>
          </section>
        )}
        {lead && (
          <section className="card ready" aria-labelledby="ready">
            <h2 id="ready">Results ready</h2>
            <p className="ready-count">
              <Num value={ready} />
              <small>{here.length === ready ? "Every run is done" : `of ${count(here.length)} ${here.length === 1 ? "run" : "runs"}`}</small>
            </p>
            <dl className="ready-figures">
              <div>
                <dt>Days of snow cover saved</dt>
                <dd>
                  <Num value={here.reduce((n, r) => n + (r.written ?? 0), 0)} />
                </dd>
              </div>
              {newest && (
                <div>
                  <dt>Newest day saved</dt>
                  <dd>{day(newest)}</dd>
                </div>
              )}
              <div>
                <dt>Regions</dt>
                <dd>{count(new Set(done.map((r) => r.request.input.region)).size)}</dd>
              </div>
              {watched.length > 0 && (
                <>
                  <div>
                    <dt>Runs kept up to date</dt>
                    <dd>
                      {count(fresh)} of {count(watched.length)} up to date
                    </dd>
                  </div>
                  {watched.length > 1 && (
                    <div>
                      <dt>All have days up to</dt>
                      <dd>{day(behind)}</dd>
                    </div>
                  )}
                </>
              )}
            </dl>
            {!runs.some((r) => r.follow) && (
              <p className="ready-news">Turn on Keep up to date in a new run, and the days Earth Engine adds later show here.</p>
            )}
            {latest.length > 0 && (
              <div className="ready-news">
                <h3>New days</h3>
                <ul>
                  {latest.map((u) => (
                    <li key={`${u.id} ${u.at}`}>
                      <button type="button" className="row" onClick={() => onRun(u.id)}>
                        {u.seen ? <i className="dot" data-seen="" aria-hidden="true" /> : <i className="dot" role="img" aria-label="Not seen yet" />}
                        <span>
                          <b>{u.name}</b>
                          <small>
                            {newDays(u.days)}, to {day(u.last)}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="link" onClick={onNotifications}>
                  All notifications
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {!lead && (
        <section className="card" aria-labelledby="gives">
          <h2 id="gives">What a run gives you</h2>
          <ul className="gives">
            {[
              { icon: MapIcon, title: "A map for every day", text: "Most cloud gaps filled, for any day since 27 February 2000." },
              { icon: ChartLine, title: "The region in numbers", text: "Area under snow, snow days, and any pixel as a series." },
              { icon: FileDown, title: "Files for your tools", text: "GeoTIFF, NetCDF, CSV and Zarr, for a GIS, a model or a spreadsheet." },
              { icon: RefreshCw, title: "Kept up to date", text: "Turn on Keep up to date, and new days are added as Earth Engine gets them." },
            ].map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <span className="empty-mark">
                  <Icon aria-hidden="true" />
                </span>
                <b>{title}</b>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {runs.length > 0 && (
        <section className="card">
          <h2>Runs</h2>
          <div className="rows">
            {runs.map((r) => {
              const line = followLine(r);
              return (
                <button type="button" key={r.id} className="row" data-state={r.state} onClick={() => onRun(r.id)} onContextMenu={onMenu(r)}>
                  <StateIcon state={r.state} unseen={!!r.follow?.unseen} />
                  <span>
                    <b title={r.request.name}>{r.request.name}</b>
                    <small>Started {started(r.id)}</small>
                  </span>
                  <small>{span(r)}</small>
                  <span className="row-meter" role="img" aria-label={`${count(r.written ?? 0)} of ${count(total(r))} days saved`}>
                    <i style={{ transform: `scaleX(${total(r) ? (r.written ?? 0) / total(r) : 0})` }} />
                  </span>
                  <StateChip state={line?.tone ?? r.state}>{line?.text ?? (r.state === "queued" ? "Waiting" : undefined)}</StateChip>
                  <ChevronRight className="row-go" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </article>
  );
}
