import { Bell, BookOpen, Download, Earth, FolderOpen, House, Plug, Plus, RotateCw, Settings as Gear, TriangleAlert, type LucideIcon } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { GLIDE, Long, Opening, OtherFormats, ShowInFolder, StateIcon, useMotionChoice, useTheme } from "./ui";
import { Component, Suspense, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Account, type Signing } from "./Account";
import { Assistant } from "./Assistant";
import { backend, type Account as AccountState, type NewVersion, type Notice, type Run } from "./api";
import { STATE, followLine, isLive, kept, started } from "./format";
import { Home } from "./Home";
import { GUIDE } from "./Legal";
import { NewRun } from "./NewRun";
import { Notifications, Popup, unread } from "./Notifications";
import { DeleteRun, RunMenu, hasOutput, outputOf, place, replacedBy, type RunMenuAt } from "./RunActions";
import { ResultView, RunView } from "./RunView";
import { Settings } from "./Settings";
import { TitleBar } from "./TitleBar";
import { NewVersionDialog } from "./Version";

type View = { show: "home" } | { show: "new" } | { show: "account" } | { show: "assistant" } | { show: "notifications" } | { show: "settings" } | { show: "run"; id: string } | { show: "result"; path: string };

/** A destination in the navigation. The tint of the current one glides to the next. */
function Item(props: { current: boolean; onClick: () => void; onContextMenu?: (e: MouseEvent<HTMLElement>) => void; icon?: LucideIcon; className?: string; state?: string; title?: string; keys?: string; children: ReactNode }) {
  return (
    <button type="button" className={`nav-item ${props.className ?? ""}`} data-state={props.state} aria-current={props.current || undefined} onClick={props.onClick} onContextMenu={props.onContextMenu}
      title={props.title} aria-keyshortcuts={props.keys}>
      {props.current && <motion.span className="pill" layoutId="current" transition={GLIDE} />}
      {props.icon && <props.icon aria-hidden="true" />}
      {props.children}
    </button>
  );
}

/** What each page is called, for a screen reader that has just been moved to it. */
const NAMES = { home: "Home", new: "New run", account: "Earth Engine account", assistant: "Connect an AI assistant", notifications: "Notifications", settings: "Settings" };

/** A page that fails says so in its own place: the title bar, the navigation and the other pages stay. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <article className="page">
        <header className="page-head">
          <h1>This page could not be shown</h1>
        </header>
        <p className="notice" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>The other pages still work: choose one on the left.</span>
          <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>
            <RotateCw aria-hidden="true" />
            Try again
          </button>
        </p>
      </article>
    );
  }
}

export function App() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  // a window opened from a Windows notification starts on the notifications
  const [view, setShown] = useState<View>(() => (location.hash === "#notifications" ? { show: "notifications" } : { show: "home" }));
  // the pages seen before, for Back (Alt and Left, or the mouse's back button)
  const past = useRef<View[]>([]);
  const setView = (next: View) => {
    if (JSON.stringify(next) !== JSON.stringify(view)) past.current = [...past.current.slice(-49), view];
    setShown(next);
  };
  const [account, setAccount] = useState<AccountState | null>(null);
  // the sign-in goes on in the browser whichever page is shown here
  const [signing, setSigning] = useState<Signing>({ waiting: false, problem: "" });
  const moves = useMotionChoice();
  const theme = useTheme();

  useEffect(() => {
    backend.listRuns().then((found) => setRuns((known) => known ?? found), () => setRuns([]));
    const listening = backend.onRuns(setRuns);
    return () => void listening.then((stop) => stop());
  }, []);

  // every page opens at its top, whatever the last one was scrolled to, and the keyboard goes on from there
  const opened = useRef(false);
  const main = useRef<HTMLElement>(null);
  const where = view.show === "run" ? view.id : view.show === "result" ? view.path : view.show;
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    if (opened.current) main.current?.focus({ preventScroll: true });
    opened.current = true;
  }, [where]);
  // asked again on each page and when a run stops: Google may have ended the sign-in since
  const stopped = runs?.filter((r) => r.state === "failed" || followLine(r)?.kind === "signin").length ?? 0;
  useEffect(() => void backend.account().then(setAccount, () => {}), [where, stopped]);

  // new days, said in a popup: not for the run on screen, nor over the notifications themselves
  const [notice, setNotice] = useState<(Notice & { at: number }) | null>(null);
  const onScreen = useRef(where);
  onScreen.current = where;
  useEffect(() => {
    const listening = backend.onNotice((told) => {
      const others = told.runs.filter((r) => r.id !== onScreen.current);
      if (others.length && onScreen.current !== "notifications") setNotice({ runs: others, at: Date.now() });
    });
    return () => void listening.then((stop) => stop());
  }, []);
  // a popup about what is now on screen has said its piece
  useEffect(() => setNotice((told) => (told && (where === "notifications" || told.runs.some((r) => r.id === where)) ? null : told)), [where]);
  const bell = runs ? unread(runs) : 0;

  // a newer version waits in the navigation; its notes open when asked for, never by themselves
  const [newer, setNewer] = useState<NewVersion | null>(null);
  const [reading, setReading] = useState<NewVersion | null>(null);
  useEffect(() => {
    backend.versionFound().then(setNewer, () => {});
    const listening = backend.onVersion(setNewer);
    return () => void listening.then((stop) => stop());
  }, []);

  const run = view.show === "run" ? runs?.find((r) => r.id === view.id) : undefined;
  // the newest run that has saved into the result on screen: another one makes another page, and one still at work keeps it growing
  const maker = view.show === "result" ? runs?.find((r) => hasOutput(r) && place(outputOf(r)) === place(view.path)) : undefined;
  const growing = !!maker && isLive(maker) && !kept(maker);
  const openResult = async () => {
    const path = await backend.pickResult();
    if (path) setView({ show: "result", path });
  };
  const openRun = (id: string) => setView({ show: "run", id });
  // the form of a new run keeps what is typed in it while other pages are shown, until its run starts
  const [form, setForm] = useState<{ n: number; from?: Run } | null>(null);
  const openForm = (from?: Run) => setForm((was) => ({ n: (was?.n ?? 0) + 1, from }));
  useEffect(() => {
    if (view.show === "new") setForm((was) => was ?? { n: 1 });
  }, [view.show]);
  const newRun = () => setView({ show: "new" });
  // what can be done with a run: from its page, or from a right click on it in a list
  const [menu, setMenu] = useState<RunMenuAt | null>(null);
  const [deleting, setDeleting] = useState<Run | null>(null);
  const menuFor = (r: Run) => (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect(); // from the keyboard, the event has no pointer
    setMenu({ run: r, x: e.clientX || box.left + 16, y: e.clientY || box.bottom });
  };
  const reuse = (r: Run) => (form?.from?.id !== r.id && openForm(r), setView({ show: "new" }));
  const back = () => {
    const gone = (v?: View) => v?.show === "run" && !runs?.some((r) => r.id === v.id); // a run deleted since
    let before = past.current.pop();
    while (gone(before)) before = past.current.pop();
    if (before) setShown(before);
  };
  // Ctrl and N for a new run, Ctrl and O to open a result, and Back
  const keys = useRef({ back, newRun, openResult });
  keys.current = { back, newRun, openResult };
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const go = e.altKey && e.key === "ArrowLeft" ? keys.current.back : e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "n" ? keys.current.newRun : e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o" ? keys.current.openResult : null;
      if (go && !document.querySelector("dialog[open]")) (e.preventDefault(), go());
    };
    const mouse = (e: globalThis.MouseEvent) => e.button === 3 && (e.preventDefault(), document.querySelector("dialog[open]") || keys.current.back());
    window.addEventListener("keydown", press);
    window.addEventListener("mouseup", mouse);
    return () => (window.removeEventListener("keydown", press), window.removeEventListener("mouseup", mouse));
  }, []);
  return (
    <MotionConfig reducedMotion={moves.reducedMotion}>
      <TitleBar />
      <div className="sheet">
        <nav className="rail" aria-label="SnowMapPy">
          <button type="button" className="btn primary wide" onClick={newRun} title="New run (Ctrl+N)" aria-keyshortcuts="Control+N">
            <Plus aria-hidden="true" />
            New run
          </button>
          <Item icon={House} current={view.show === "home"} onClick={() => setView({ show: "home" })}>
            Home
          </Item>
          <Item icon={FolderOpen} current={view.show === "result"} onClick={openResult} title="Open a result (Ctrl+O)" keys="Control+O">
            Open a result
          </Item>
          <Item icon={Plug} current={view.show === "assistant"} onClick={() => setView({ show: "assistant" })}>
            Connect an AI assistant
          </Item>
          <Item icon={Bell} current={view.show === "notifications"} onClick={() => setView({ show: "notifications" })}>
            Notifications
            {bell > 0 && (
              <span className="count">
                <span className="sr">, </span>
                {bell}
                <span className="sr"> unread</span>
              </span>
            )}
          </Item>

          <h2>Runs</h2>
          {runs?.length === 0 && <p className="note">No runs yet</p>}
          <ul className="runs">
            {runs?.map((r) => {
              const line = followLine(r);
              return (
                <li key={r.id}>
                  <Item current={view.show === "run" && view.id === r.id} onClick={() => openRun(r.id)} onContextMenu={menuFor(r)}>
                    <StateIcon state={r.state} unseen={!!r.follow?.unseen} />
                    <span className="text">
                      <b title={r.request.name}>{r.request.name}</b>
                      <small data-state={line?.tone ?? r.state}>
                        <span>
                          {line ? line.text : r.state === "computing" && r.days_out ? `${Math.floor((100 * (r.written ?? 0)) / r.days_out)}\u202f%` : r.state === "queued" ? "Waiting" : r.state === "failed" ? "Error" : STATE[r.state]}
                        </span>
                        {!line && <span>{started(r.id)}</span>}
                      </small>
                    </span>
                  </Item>
                </li>
              );
            })}
          </ul>

          {newer && (
            <Item icon={Download} current={false} onClick={() => setReading(newer)}>
              Version {newer.version} is ready
            </Item>
          )}
          <Item icon={BookOpen} className="settings-item" current={false} onClick={() => void backend.openLink(GUIDE)} title="Opens in your browser">
            Guide
          </Item>
          <Item icon={Gear} current={view.show === "settings"} onClick={() => setView({ show: "settings" })}>
            Settings
          </Item>
          <Item className="account" state={account ? (account.signed_in && account.project ? "ready" : "needed") : undefined} current={view.show === "account"} onClick={() => setView({ show: "account" })}>
            <span className="disc">
              <Earth aria-hidden="true" />
              {account && !(account.signed_in && account.project) && (
                <span className="alert" aria-hidden="true">
                  !
                </span>
              )}
            </span>
            <span className="text">
              <b>Earth Engine account</b>
              <small>{!account?.signed_in ? "Not signed in" : account.project ? account.project : "Choose a project"}</small>
            </span>
          </Item>
        </nav>

        <main ref={main} tabIndex={-1} aria-label={view.show === "run" ? (run?.request.name ?? "Run") : view.show === "result" ? view.path.split(/[\\/]/).filter(Boolean).pop() : NAMES[view.show]}>
          <Guard key={where}>
          {view.show === "home" && (
            <Home runs={runs} account={account} onRun={openRun} onMenu={menuFor} onNew={newRun} onAccount={() => setView({ show: "account" })} onNotifications={() => setView({ show: "notifications" })} onOpen={openResult} />
          )}
          {view.show === "account" && <Account account={account} onChange={setAccount} signing={signing} onSigning={setSigning} onNew={runs?.length === 0 ? newRun : undefined} />}
          {view.show === "assistant" && <Assistant runs={runs ?? []} />}
          {view.show === "notifications" && <Notifications runs={runs ?? []} onRun={openRun} onAccount={() => setView({ show: "account" })} onNew={newRun} />}
          {view.show === "settings" && <Settings theme={theme} moves={moves} onVersion={(found) => (setNewer(found), setReading(found))} />}
          {view.show === "run" &&
            (run ? (
              <RunView key={run.id} run={run} later={replacedBy(run, runs!)} signedOut={account?.signed_in === false} onRun={openRun} onReuse={() => reuse(run)} onDelete={() => setDeleting(run)} onAccount={() => setView({ show: "account" })} />
            ) : (
              <p className="page note">Opening the run.</p>
            ))}
          {view.show === "result" && (
            <article className="page" key={`${view.path} ${maker?.id}`}>
              <header className="page-head">
                <div>
                  <h1>
                    <Long>{view.path.split(/[\\/]/).filter(Boolean).pop() ?? ""}</Long>
                  </h1>
                  <p className="path">
                    <Long>{view.path}</Long>
                  </p>
                </div>
                <div className="actions">
                  <ShowInFolder path={view.path} />
                  <OtherFormats />
                </div>
              </header>
              <Suspense fallback={<Opening />}>
                <ResultView path={view.path} written={growing ? maker.written : undefined} live={growing} onOther={openResult} />
              </Suspense>
            </article>
          )}
          </Guard>
          {/* last in the page: the heading of the page on screen is then the first one */}
          {form && (
            <div hidden={view.show !== "new"}>
              <NewRun key={form.n} from={form.from} runs={runs ?? []} account={account} onStarted={(id) => (setForm(null), openRun(id))} onAccount={() => setView({ show: "account" })} onClear={() => openForm()} />
            </div>
          )}
        </main>
      </div>
      <NewVersionDialog found={reading} runs={runs ?? []} onClose={() => setReading(null)} />
      {/* a result that is not where it was: the page of its run says so */}
      <RunMenu at={menu} later={menu ? replacedBy(menu.run, runs ?? []) : undefined} onClose={() => setMenu(null)} onOpen={(r) => openRun(r.id)} onShow={(r) => backend.showInFolder(outputOf(r)).catch(() => openRun(r.id))} onReuse={reuse} onDelete={setDeleting} />
      <DeleteRun run={deleting} later={deleting ? replacedBy(deleting, runs ?? []) : undefined} onClose={() => setDeleting(null)} onDeleted={(id) => view.show === "run" && view.id === id && setView({ show: "home" })} />
      <Popup notice={notice} onClose={() => setNotice(null)} onOpen={(told) => (setNotice(null), told.runs.length === 1 ? openRun(told.runs[0].id) : setView({ show: "notifications" }))} />
    </MotionConfig>
  );
}
