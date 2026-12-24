import { CopyPlus, FolderOpen, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backend, type Run } from "./api";
import { isLive } from "./format";
import { Long, Message } from "./ui";

/** Where a run's result is, or will be. */
export const outputOf = (run: Run) => run.output ?? `${run.request.out_dir}\\${run.request.name}.zarr`;
/** Whether a run has written anything to show in its folder. */
export const hasOutput = (run: Run) => (run.written ?? 0) > 0 || run.state === "done";

/** The later run whose result has taken the place of this one's, if any. */
export const replacedBy = (run: Run, runs: Run[]) => {
  const place = (r: Run) => outputOf(r).replace(/[\\/]+/g, "\\").toLowerCase();
  return runs.find((r) => r.id > run.id && hasOutput(r) && place(r) === place(run));
};

/**
 * Asks before a run leaves the list. Its result stays where it is unless the box is ticked, and
 * then it goes to the Recycle Bin, never straight out of the disk. A run that saved no day, or
 * whose result was replaced by the `later` run, has no result to ask about.
 */
export function DeleteRun({ run, later, onClose, onDeleted }: { run: Run | null; later?: Run; onClose: () => void; onDeleted: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [result, setResult] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (run && !dialog.current?.open) {
      setResult(false);
      setProblem("");
      dialog.current?.showModal();
      keep.current?.focus(); // a second Enter then deletes nothing
    }
  }, [run]);
  const remove = async () => {
    if (!run) return;
    setBusy(true);
    try {
      await backend.deleteRun(run.id, result && hasOutput(run) && !later);
      dialog.current?.close();
      onDeleted(run.id);
    } catch (e) {
      setProblem(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="confirm" aria-labelledby="confirm-title" onClose={onClose} onCancel={(e) => busy && e.preventDefault()}>
      {run && (
        <form method="dialog" onSubmit={(e) => (e.preventDefault(), remove())}>
          <h2 id="confirm-title">
            Delete <Long>{run.request.name}</Long>?
          </h2>
          {later ? (
            <p>The run leaves the list. A later run has replaced its result, which stays with that run.</p>
          ) : hasOutput(run) ? (
            <>
              <p>The run leaves the list. Its result stays in its folder, where Open a result still finds it, unless you move it to the Recycle Bin too.</p>
              <label className="switch">
                <input type="checkbox" checked={result} onChange={(e) => setResult(e.target.checked)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
                <span>
                  <b>Also move the result to the Recycle Bin</b>
                  <small className="path">
                    <Long>{outputOf(run)}</Long>
                  </small>
                </span>
              </label>
            </>
          ) : (
            <p>The run leaves the list. It saved no day, so there is no result to keep.</p>
          )}
          {problem && (
            <p className="problem" role="alert">
              <Message>{problem}</Message>
            </p>
          )}
          <footer>
            <button ref={keep} type="button" className="btn" disabled={busy} onClick={() => dialog.current?.close()}>
              Keep it
            </button>
            <button type="submit" className="btn danger" disabled={busy}>
              <Trash2 aria-hidden="true" />
              {result ? "Delete run and result" : "Delete run"}
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
}

export type RunMenuAt = { run: Run; x: number; y: number };

/** What can be done with a run, at the pointer: opened by a right click (or the menu key) on it. */
export function RunMenu({ at, later, onClose, onOpen, onShow, onReuse, onDelete }: { at: RunMenuAt | null; later?: Run; onClose: () => void; onOpen: (run: Run) => void; onShow: (run: Run) => void; onReuse: (run: Run) => void; onDelete: (run: Run) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at || !menu.current) return;
    const box = menu.current;
    box.showPopover();
    // kept inside the window
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.min(at.x, innerWidth - width - 8)}px`;
    box.style.top = `${Math.min(at.y, innerHeight - height - 8)}px`;
    (box.querySelector("button:not(:disabled)") as HTMLButtonElement | null)?.focus();
  }, [at]);
  const pick = (act: () => void) => () => (menu.current?.hidePopover(), act());
  const run = at?.run;

  return (
    <div ref={menu} popover="auto" role="menu" className="menu" aria-label={run ? `${run.request.name}` : undefined} onToggle={(e) => e.newState === "closed" && onClose()}
      onKeyDown={(e) => {
        if (e.key === "Tab") return menu.current?.hidePopover();
        const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const to = { ArrowDown: (at + 1) % items.length, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
        if (to == null) return;
        e.preventDefault();
        items.at(to)?.focus();
      }}>
      {run && (
        <>
          <button type="button" role="menuitem" onClick={pick(() => onOpen(run))}>
            <SquareArrowOutUpRight aria-hidden="true" />
            Open
          </button>
          <button type="button" role="menuitem" onClick={pick(() => onReuse(run))}>
            <CopyPlus aria-hidden="true" />
            Edit and run again
          </button>
          <button type="button" role="menuitem" disabled={!hasOutput(run) || !!later} onClick={pick(() => onShow(run))}>
            <FolderOpen aria-hidden="true" />
            Show in folder
          </button>
          <hr />
          <button type="button" role="menuitem" className="danger" disabled={isLive(run)} title={isLive(run) ? "Cancel the run first" : undefined} onClick={pick(() => onDelete(run))}>
            <Trash2 aria-hidden="true" />
            Delete…
          </button>
        </>
      )}
    </div>
  );
}
