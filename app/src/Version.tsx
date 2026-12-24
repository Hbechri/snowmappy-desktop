import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { version as current } from "../package.json";
import { RELEASES, backend, type NewVersion, type Run } from "./api";
import { isLive } from "./format";
import { prose } from "./Legal";
import { Message } from "./ui";

/**
 * A newer version: what changed, and the choice to install it now or later. Never while a run is
 * going: the installer would stop it. When all goes well the app closes and opens again by itself.
 */
export function NewVersionDialog({ found, runs, onClose }: { found: NewVersion | null; runs: Run[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (found && !dialog.current?.open) {
      setProblem("");
      dialog.current?.showModal();
    }
  }, [found]);
  const live = runs.find(isLive);
  const busy = percent !== null;
  const install = async () => {
    setProblem("");
    setPercent(0);
    // it comes back only when something failed
    await backend.installVersion(setPercent).catch((e) => setProblem(String(e)));
    setPercent(null);
  };

  return (
    <dialog ref={dialog} className="confirm" aria-labelledby="version-title" onClose={onClose} onCancel={(e) => busy && e.preventDefault()}>
      {found && (
        <form method="dialog" onSubmit={(e) => (e.preventDefault(), install())}>
          <h2 id="version-title">SnowMapPy {found.version}</h2>
          <p>
            You have {current}. SnowMapPy closes, installs the new version and opens again. Your runs, results and settings stay as they are.
          </p>
          {found.notes && <div className="legal-text">{prose(found.notes)}</div>}
          {live && <p role="status">{live.request.name} is still running: install the new version once it is done.</p>}
          {busy && (
            <p role="status">
              <progress max={100} value={percent} aria-label="Download" /> {percent < 100 ? `Downloading, ${percent}\u202f%` : "Starting the installer"}
            </p>
          )}
          {problem && (
            <p className="problem" role="alert">
              <Message>{problem}</Message> You can also{" "}
              <button type="button" className="link" onClick={() => backend.openLink(RELEASES)}>
                download it from its page
              </button>
              .
            </p>
          )}
          <footer>
            <button type="button" className="btn" disabled={busy} onClick={() => dialog.current?.close()}>
              Later
            </button>
            <button type="submit" className="btn primary" disabled={busy || !!live}>
              <Download aria-hidden="true" />
              Install and restart
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
