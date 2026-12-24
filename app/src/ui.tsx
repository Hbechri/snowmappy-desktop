import { Check, Clock, Download, FolderOpen, Info as InfoIcon, Pause, Snowflake, TriangleAlert, type LucideIcon } from "lucide-react";
import { motion, useSpring, useTransform } from "motion/react";
import { Fragment, useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { backend, type State } from "./api";
import { STATE, count, sentence } from "./format";

/** The spring of everything that follows a value: quick, and it never overshoots. */
export const SPRING = { stiffness: 140, damping: 26, mass: 0.9 };
/** The spring of a tint that moves from one choice to the next. */
export const GLIDE = { type: "spring", stiffness: 420, damping: 36 } as const;

/**
 * A number that travels to its value instead of jumping there (after the "Animated
 * Number" of Motion-Primitives, by ibelick: a spring behind the text). Readers of the screen get the value itself.
 */
export function Num({ value, format = count, digits = 0 }: { value: number; format?: (n: number) => string; digits?: number }) {
  const spring = useSpring(0, SPRING);
  const text = useTransform(spring, (now) => format(+now.toFixed(digits)));
  useEffect(() => spring.set(value), [spring, value]);
  return (
    <>
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr">{format(+value.toFixed(digits))}</span>
    </>
  );
}

/** A path or a name, which may be long: on more than one line it breaks after a slash or an underscore, not inside a word. */
export const Long = ({ children }: { children: string }) => (
  <span>
    {children.split(/(?<=[\\/_])(?![\\/_])/).map((part, i) => (
      <Fragment key={i}>
        {i > 0 && <wbr />}
        {part}
      </Fragment>
    ))}
  </span>
);

/** What went wrong and what to do, as the engine says it: a sentence, whose paths break as in `Long`. */
export const Message = ({ children }: { children: string }) => <Long>{sentence(children)}</Long>;

/** The place of a result while it opens: as tall as the window, so that what follows it is not shown there first. */
export const Opening = () => (
  <div className="card">
    <div className="skeleton opening" role="status" aria-label="Opening the result" />
  </div>
);

/** Where a run stands, as a word on its colour. */
export function StateChip({ state, children }: { state: State; children?: string }) {
  return (
    <span className="state" data-state={state}>
      {children ?? STATE[state]}
    </span>
  );
}

/** A small "i" beside a heading: a click opens a short definition, a click elsewhere closes it. */
export function Info({ about, children }: { about: string; children: ReactNode }) {
  const anchor = `--info-${useId().replace(/\W/g, "")}`;
  return (
    <>
      <button type="button" className="info" aria-label={`About ${about}`} popoverTarget={anchor} style={{ anchorName: anchor } as CSSProperties}>
        <InfoIcon aria-hidden="true" />
      </button>
      <div id={anchor} popover="auto" className="info-pop" style={{ positionAnchor: anchor } as CSSProperties}>
        {children}
      </div>
    </>
  );
}

/** A button that shows a file or a folder in the file manager, with the reason when it cannot. */
export function ShowInFolder({ path, disabled, children = "Show in folder" }: { path: string; disabled?: boolean; children?: string }) {
  const [problem, setProblem] = useState("");
  return (
    <>
      <button type="button" className="btn" disabled={disabled} onClick={() => backend.showInFolder(path).then(() => setProblem(""), (e) => setProblem(String(e)))}>
        <FolderOpen aria-hidden="true" />
        {children}
      </button>
      {problem && (
        <p className="problem" role="alert">
          <Message>{problem}</Message>
        </p>
      )}
    </>
  );
}

/**
 * Down to the card that writes a result in other formats; hidden while the page has none (see the stylesheet).
 * During a run it is there from the start, off while it is `waiting` for the first saved days, so that the buttons
 * beside it stay where they are.
 */
export function OtherFormats({ waiting }: { waiting?: boolean }) {
  const go = () => {
    const card = document.getElementById("other-formats");
    card?.scrollIntoView({ behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
    card?.focus({ preventScroll: true });
  };
  return (
    <button type="button" className={waiting == null ? "btn to-formats" : "btn"} disabled={waiting} onClick={go}>
      <Download aria-hidden="true" />
      Save in other formats
    </button>
  );
}

/** One choice among a few, side by side. The tint of the chosen one glides to the next. */
export function Segmented<T extends string | number>(props: { label: string; value: T; options: { value: T; text: ReactNode }[]; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === props.value} onClick={() => props.onChange(o.value)}>
          {o.value === props.value && <motion.span className="seg-pill" layoutId={id} transition={GLIDE} />}
          <span>{o.text}</span>
        </button>
      ))}
    </div>
  );
}

const STATE_ICON: Record<State, LucideIcon> = { queued: Clock, computing: Snowflake, done: Check, failed: TriangleAlert, cancelled: Pause, interrupted: Pause };

/** A run's state as a sign: the snowflake turns while the run is working; a red dot while it has new days not seen yet. */
export function StateIcon({ state, unseen }: { state: State; unseen?: boolean }) {
  const Sign = STATE_ICON[state];
  return (
    <span className="state-icon" data-state={state}>
      <Sign aria-hidden="true" />
      {unseen && <i className="dot" role="img" aria-label="New days" />}
    </span>
  );
}

export type MotionChoice = "system" | "on" | "off";
const asksLess = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * How much the app moves: as the system asks, or as chosen here (kept on this computer). The
 * stylesheet reads it from `data-motion` on the page; `reducedMotion` is for `MotionConfig`.
 */
export function useMotionChoice() {
  const [choice, setChoice] = useState<MotionChoice>(() => (localStorage.getItem("snowmappy.motion") as MotionChoice | null) ?? "system");
  const [systemAsksLess, setSystemAsksLess] = useState(asksLess.matches);
  useEffect(() => {
    const changed = () => setSystemAsksLess(asksLess.matches);
    asksLess.addEventListener("change", changed);
    return () => asksLess.removeEventListener("change", changed);
  }, []);
  const reduced = choice === "off" || (choice === "system" && systemAsksLess);
  useEffect(() => {
    document.documentElement.dataset.motion = reduced ? "reduced" : "full";
    localStorage.setItem("snowmappy.motion", choice);
  }, [reduced, choice]);
  return { choice, setChoice, reduced, systemAsksLess, reducedMotion: (reduced ? "always" : "never") as "always" | "never" };
}

export type ThemeChoice = "system" | "light" | "dark";
const asksDark = window.matchMedia("(prefers-color-scheme: dark)");

/** Light or dark, as the system says or as chosen here (kept on this computer); the stylesheet reads `data-theme`. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(() => (localStorage.getItem("snowmappy.theme") as ThemeChoice | null) ?? "system");
  const [systemDark, setSystemDark] = useState(asksDark.matches);
  useEffect(() => {
    const changed = () => setSystemDark(asksDark.matches);
    asksDark.addEventListener("change", changed);
    return () => asksDark.removeEventListener("change", changed);
  }, []);
  const dark = choice === "dark" || (choice === "system" && systemDark);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("snowmappy.theme", choice);
  }, [dark, choice]);
  return { choice, setChoice };
}

/** What a new run starts with, chosen in Settings and kept on this computer. */
export type Defaults = { outDir?: string; gentle?: boolean };
export const defaults = {
  get: (): Defaults => JSON.parse(localStorage.getItem("snowmappy.defaults") ?? "{}"),
  set: (change: Defaults) => localStorage.setItem("snowmappy.defaults", JSON.stringify({ ...defaults.get(), ...change })),
};
