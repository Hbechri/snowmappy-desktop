import { ArrowRight, Check, Info, Minus, X } from "lucide-react";
import { useEffect, useState } from "react";
import mark from "../brand/mark.png";
import { LegalLink } from "../Legal";

// The setup window (app/setup): the terms and the folder, the install, then SnowMapPy itself.
// It has the app's title bar and the app's two panels: the steps on the blue one, the page on
// the white one.

type About = { version: string; folder: string; installed: string | null; running: boolean };
type Stage = "terms" | "installing" | "done" | "failed";

const tauri = "__TAURI_INTERNALS__" in window;
const preview = new URLSearchParams(location.search);
/** The setup's backend (app/setup/src/main.rs). In the browser preview, stand-ins: ?installed=0.0.9, ?running, ?fail. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (tauri) return (await import("@tauri-apps/api/core")).invoke<T>(command, args);
  if (command === "install") {
    await new Promise((done) => setTimeout(done, 2500));
    if (preview.has("fail")) throw `The files could not be written into ${args?.folder}. If SnowMapPy is open, close it and try again. If the folder is not yours, choose another.`;
  }
  const stand: Record<string, unknown> = {
    about: { version: "0.9.0", folder: "C:\\Users\\you\\AppData\\Local\\SnowMapPy", installed: preview.get("installed"), running: preview.has("running") },
    choose_folder: "D:\\Tools\\SnowMapPy",
  };
  return stand[command] as T;
}
const window_ = tauri ? import("@tauri-apps/api/window").then((m) => m.getCurrentWindow()) : null;

const STEPS = ["Terms and folder", "Install", "Open SnowMapPy"];
/** What goes into the folder. */
const PARTS = [
  ["SnowMapPy", "the app, which downloads, computes and shows the maps"],
  ["snowmappy-mcp", "the server an AI assistant drives the app through, if you connect one"],
  ["PROJ", "reads region files drawn in any coordinate system"],
  ["Licences", "of SnowMapPy and of the open-source software inside it"],
];

export function Setup() {
  const [about, setAbout] = useState<About | null>(null);
  const [folder, setFolder] = useState("");
  const [shortcut, setShortcut] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [stage, setStage] = useState<Stage>("terms");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    call<About>("about").then((a) => {
      setAbout(a);
      setFolder(a.folder);
    });
  }, []);

  const install = async () => {
    setStage("installing");
    setProblem("");
    try {
      await call("install", { folder, shortcut });
      setStage("done");
    } catch (e) {
      setProblem(String(e));
      setStage("failed");
    }
  };
  const change = async () => {
    const chosen = await call<string | null>("choose_folder");
    if (chosen) setFolder(chosen);
  };
  const act = (what: "minimize" | "close") => () => void window_?.then((w) => w[what]());
  // installed already: an update, the same version again (which puts its files back), or a newer one
  const installed = about?.installed != null;
  const step = installed ? about!.version.localeCompare(about!.installed!, undefined, { numeric: true }) : 0;
  const [update, older] = [step > 0, step < 0];
  const at = stage === "terms" ? 0 : stage === "done" ? 2 : 1;

  return (
    <div className="install">
      <header className="titlebar" data-tauri-drag-region>
        <span className="brand">
          <img src={mark} alt="" />
          <b>SnowMapPy</b>
        </span>
        <span className="window-buttons">
          <button type="button" aria-label="Minimize" onClick={act("minimize")}>
            <Minus aria-hidden="true" />
          </button>
          <button type="button" className="close" aria-label="Close" onClick={act("close")} disabled={stage === "installing"}>
            <X aria-hidden="true" />
          </button>
        </span>
      </header>

      {/* drawn once the install is known, so that "Install" never turns into "Update" */}
      {about && (
        <div className="install-sheet">
          <aside className="field-card install-side" data-tauri-drag-region>
            <h2>{update ? "Update" : "Setup"}</h2>
            <ol className="steps live">
              {STEPS.map((step, k) => (
                <li key={step} data-done={k < at || undefined} data-next={k === at || undefined} aria-current={k === at ? "step" : undefined}>
                  <span className="step-mark">{k < at ? <><Check aria-hidden="true" /><span className="sr">Done</span></> : k + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <small>Version {about.version}</small>
          </aside>

          <main className="card install-main" aria-live="polite">
            {stage === "terms" && (
              <>
                <h1>{update ? "Update SnowMapPy" : older ? "Go back to an older version" : installed ? "Install SnowMapPy again" : "Install SnowMapPy"}</h1>
                <p className="lede">
                  {update
                    ? `Version ${about.installed} is installed. Version ${about.version} takes its place; your runs, results and settings stay as they are.`
                    : older
                    ? `Version ${about.installed} is installed, and it is newer than this setup file (${about.version}). Close this window to keep it.`
                    : installed
                    ? `Version ${about.version} is installed already. Installing it again puts its files back; your runs, results and settings stay as they are.`
                    : "Daily snow cover from MODIS for a region of your choice, with its cloud gaps filled on this computer."}
                </p>
                {about.running && (
                  <p className="notice">
                    <Info aria-hidden="true" />
                    <span>SnowMapPy is running, perhaps only as the icon by the clock. Installing closes it; a run in progress can be resumed afterwards, and runs kept up to date catch up at the next check.</span>
                  </p>
                )}
                <div className="install-fields">
                  <div className="field">
                    <span className="field-label" id="folder">Folder</span>
                    <div className="folder">
                      <output className="path" aria-labelledby="folder">{folder}</output>
                      {!installed && (
                        <button type="button" className="btn" onClick={change}>
                          Change
                        </button>
                      )}
                    </div>
                  </div>
                  <label className="switch">
                    <input type="checkbox" checked={shortcut} onChange={(e) => setShortcut(e.target.checked)} />
                    <span>
                      <b>Shortcut on the desktop</b>
                      <small>SnowMapPy is in the Start menu either way</small>
                    </span>
                  </label>
                </div>
                <footer className="install-actions">
                  <div className="install-accept">
                    <input id="accept" type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} aria-label="I accept the terms of use and have read the privacy policy" />
                    <span>
                      <label htmlFor="accept">I accept the</label> <LegalLink doc="terms">terms of use</LegalLink> <label htmlFor="accept">and have read the</label>{" "}
                      <LegalLink doc="privacy">privacy policy</LegalLink>
                    </span>
                  </div>
                  <button type="button" className="btn primary" disabled={!accepted} onClick={install}>
                    {update ? "Update" : older ? "Install the older version" : "Install"}
                    <ArrowRight aria-hidden="true" />
                  </button>
                </footer>
              </>
            )}

            {stage === "installing" && (
              <>
                <h1>{update ? "Updating SnowMapPy" : "Installing SnowMapPy"}</h1>
                <p className="lede">
                  Into <span className="path">{folder}</span>. It takes a few seconds.
                </p>
                <div className="install-progress" role="progressbar" aria-label="Installing" />
                <dl className="install-parts">
                  {PARTS.map(([name, what]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{what}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}

            {stage === "done" && (
              <>
                <h1>SnowMapPy is ready</h1>
                <p className="lede">
                  It is in <span className="path">{folder}</span> and in the Start menu{shortcut ? ", with a shortcut on the desktop" : ""}.
                </p>
                {!installed && (
                  <p className="notice">
                    <Info aria-hidden="true" />
                    <span>When it opens, sign in with your Google account to reach Earth Engine. Its first page lists the steps.</span>
                  </p>
                )}
                <footer className="install-actions">
                  <button type="button" className="btn" onClick={act("close")}>
                    Close
                  </button>
                  <button type="button" className="btn primary" onClick={() => call("launch", { folder }).catch((e) => setProblem(String(e)))}>
                    Open SnowMapPy
                    <ArrowRight aria-hidden="true" />
                  </button>
                </footer>
                {problem && <p className="problem">{problem}</p>}
              </>
            )}

            {stage === "failed" && (
              <>
                <h1>SnowMapPy was not installed</h1>
                <p className="problem">{problem}</p>
                <p className="lede">Try again, or use the classic installer, which shows each step as it goes.</p>
                <footer className="install-actions">
                  {!installed && (
                    <button type="button" className="btn" onClick={() => setStage("terms")}>
                      Choose another folder
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => call("classic")}>
                    Use the classic installer
                  </button>
                  <button type="button" className="btn primary" onClick={install}>
                    Try again
                  </button>
                </footer>
              </>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
