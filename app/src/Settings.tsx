import { ExternalLink, FileText, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { version } from "../package.json";
import { backend, type NewVersion } from "./api";
import { GUIDE, LegalLink } from "./Legal";
import { Long, Segmented, ShowInFolder, defaults, type MotionChoice, type ThemeChoice } from "./ui";

type Props = {
  theme: { choice: ThemeChoice; setChoice: (c: ThemeChoice) => void };
  moves: { choice: MotionChoice; setChoice: (c: MotionChoice) => void; systemAsksLess: boolean };
  /** A newer version was found from here: show it. */
  onVersion: (found: NewVersion) => void;
};

/** One line of a settings panel: what it is on the left, its control, if any, on the right. With `told`, a change of its text is said by a screen reader. */
function Setting(props: { title: string; text?: string; told?: boolean; children?: ReactNode }) {
  return (
    <div className="setting">
      <span>
        <b>{props.title}</b>
        {props.text && (
          <small role={props.told ? "status" : undefined}>
            <Long>{props.text}</Long>
          </small>
        )}
      </span>
      {props.children && <span className="setting-control">{props.children}</span>}
    </div>
  );
}

/** Settings kept on this computer: the look, what a new run starts with, where things are. */
export function Settings({ theme, moves, onVersion }: Props) {
  const [start, setStart] = useState(defaults.get);
  const [jobs, setJobs] = useState("");
  const [server, setServer] = useState("");
  const pointer = useRef<[number, number]>([0, 0]);
  useEffect(() => {
    backend.jobsFolder().then(setJobs, () => {});
    backend.assistantServer([]).then((s) => setServer(s.found ? s.path : ""), () => {});
  }, []);

  const change = (next: typeof start) => {
    defaults.set(next);
    setStart(defaults.get());
  };
  // what the last look for a new version gave
  const [looked, setLooked] = useState("");
  const [looking, setLooking] = useState(false);
  const look = async () => {
    if (looking) return;
    setLooking(true);
    try {
      const found = await backend.lookForVersion();
      setLooked(found ? `Version ${found.version} is ready` : "This is the newest version");
      if (found) onVersion(found);
    } catch (e) {
      setLooked(String(e));
    }
    setLooking(false);
  };
  const pickOut = async () => {
    const folder = await backend.pickFolder("Where new runs save their result");
    if (folder) change({ outDir: folder });
  };
  // the new look spreads from where the choice was clicked
  const pickTheme = (choice: ThemeChoice) => {
    const go = () => flushSync(() => theme.setChoice(choice));
    const root = document.documentElement;
    if (!document.startViewTransition || root.dataset.motion === "reduced") return go();
    root.style.setProperty("--x", `${pointer.current[0]}px`);
    root.style.setProperty("--y", `${pointer.current[1]}px`);
    document.startViewTransition(go);
  };

  return (
    <article className="page narrow">
      <header className="page-head">
        <h1>Settings</h1>
      </header>

      <section className="card">
        <h2>Appearance</h2>
        <div className="settings">
          <Setting title="Theme">
            <span onPointerDown={(e) => (pointer.current = [e.clientX, e.clientY])}>
              <Segmented label="Theme" value={theme.choice} onChange={pickTheme} options={[{ value: "system", text: "As Windows" }, { value: "light", text: "Light" }, { value: "dark", text: "Dark" }]} />
            </span>
          </Setting>
          <Setting title="Animations" text={moves.systemAsksLess ? "Windows asks apps to move less (Animation effects is off)" : undefined}>
            <Segmented label="Animations" value={moves.choice} onChange={moves.setChoice} options={[{ value: "system", text: "As Windows" }, { value: "on", text: "On" }, { value: "off", text: "Off" }]} />
          </Setting>
        </div>
      </section>

      <section className="card">
        <h2>New runs</h2>
        <div className="settings">
          <Setting title="Save results in" text={start.outDir ?? "Chosen for each run"}>
            {start.outDir && (
              <button type="button" className="btn round quiet" aria-label="Choose for each run" onClick={() => change({ outDir: undefined })}>
                <X aria-hidden="true" />
              </button>
            )}
            <button type="button" className="btn" onClick={pickOut}>
              {start.outDir ? "Change" : "Choose folder"}
            </button>
          </Setting>
          <label className="setting switch">
            <span>
              <b>Leave half of the processor free</b>
              <small>Runs take longer, the computer stays responsive</small>
            </span>
            <input type="checkbox" checked={!!start.gentle} onChange={(e) => change({ gentle: e.target.checked })} />
          </label>
        </div>
      </section>

      <section className="card">
        <h2>On this computer</h2>
        <div className="settings">
          <Setting title="Run records" text={jobs || "…"}>
            <ShowInFolder path={jobs} disabled={!jobs}>Show</ShowInFolder>
          </Setting>
          <Setting title="Starting with Windows" text="While a run is kept up to date, SnowMapPy starts with Windows and waits by the clock. It looks for new days every 6 hours. When a check cannot get through, it tries again every 30 minutes. To stop it, switch Keep up to date off on the page of each such run." />
          {server && (
            <Setting title="Assistant program" text={server}>
              <ShowInFolder path={server}>Show</ShowInFolder>
            </Setting>
          )}
        </div>
      </section>

      <section className="card">
        <h2>About SnowMapPy</h2>
        <div className="settings">
          <Setting title={`SnowMapPy ${version}`} text="The same values as the published SnowMapPy 0.0.1. Free software under the MIT licence">
            {null}
          </Setting>
          <Setting title="New versions" told text={looking ? "Asking GitHub…" : looked || "Looked for at start and once a day; installed only when you say so"}>
            <button type="button" className="btn" aria-disabled={looking || undefined} onClick={look}>
              Check now
            </button>
          </Setting>
          <Setting title="Help" text="A guide from the download to the first map, and a page to report a problem">
            <button type="button" className="btn" onClick={() => backend.openLink(GUIDE)}>
              Open the guide
              <ExternalLink aria-hidden="true" />
            </button>
            <button type="button" className="btn" onClick={() => backend.openLink("https://github.com/Hbechri/snowmappy-desktop/issues")}>
              Report a problem
              <ExternalLink aria-hidden="true" />
            </button>
          </Setting>
          <Setting title="Your data" text="Nothing is sent to the authors: your sign-in stays in Windows Credential Manager, your results in your folders">
            <LegalLink doc="privacy" className="btn">Privacy policy</LegalLink>
          </Setting>
          <Setting title="Using Earth Engine" text="Your own Google account and Cloud project, under the Earth Engine terms">
            <LegalLink doc="terms" className="btn">Terms of use</LegalLink>
          </Setting>
          <Setting title="Data to cite" text="MODIS snow cover and SRTM elevation, with their DOIs">
            <LegalLink doc="data" className="btn">Data sources</LegalLink>
          </Setting>
          <Setting title="Open-source software" text="The licences of the libraries inside SnowMapPy">
            <button type="button" className="btn" onClick={() => backend.openNotices()}>
              <FileText aria-hidden="true" />
              Open
            </button>
          </Setting>
        </div>
      </section>
    </article>
  );
}
