// Fractional snow cover (FSC): the share of a pixel under snow, estimated from its NDSI with a
// straight line or an exponential. The published equations, the ones a person saves, the
// recommendation for a region, and the arithmetic itself (the same as `Snow::fraction` in
// results.rs of the engine's snowmappy-jobs).

import type { Snow } from "./api";

/** FSC = intercept + slope × NDSI, or with a rate intercept + slope × e^(rate × NDSI); kept in 0 to 1, NDSI on 0 to 1. */
export type Equation = { name: string; intercept: number; slope: number; rate?: number; where?: "worldwide" | "morocco" };

/**
 * The published equations, named for what they are. The Morocco ones were fitted on Terra over
 * the Moroccan Atlas; the result is Terra first, Aqua only where Terra has no view.
 */
export const PRESETS: Equation[] = [
  { name: "Global linear", intercept: -0.01, slope: 1.45, where: "worldwide" },
  { name: "Global linear, early fit", intercept: 0.06, slope: 1.21, where: "worldwide" },
  { name: "Morocco linear", intercept: 0.25, slope: 0.89, where: "morocco" },
  { name: "Morocco exponential", intercept: 0.12, slope: 0.25, rate: 1.73, where: "morocco" },
];

/** What suits a region: the usual threshold and equation, or the Moroccan ones where most of it lies in Morocco. */
export const recommend = (inMorocco: boolean) => (inMorocco ? { threshold: 0.2, equation: PRESETS[2] } : { threshold: 0.4, equation: PRESETS[0] });

export const sameCurve = (a: Equation, b: Equation) => a.intercept === b.intercept && a.slope === b.slope && a.rate === b.rate;

/** Whether a stored value (NDSI in percent) counts as snow: from the threshold up, and above 0. */
const isSnow = (stored: number, threshold: number) => stored / 100 > 0 && stored / 100 >= threshold;

/** The curve itself at an NDSI (0 to 1), kept in 0 to 1. */
export const curve = (e: Equation, ndsi: number) => Math.min(1, Math.max(0, e.intercept + e.slope * (e.rate == null ? ndsi : Math.exp(e.rate * ndsi))));

/** The snow fraction (0 to 1) of a stored value; null where there is none, 0 below the threshold. */
export const fraction = (e: Equation, threshold: number, stored: number | null) => (stored == null ? null : isSnow(stored, threshold) ? curve(e, stored / 100) : 0);

/** What the backend is asked: snow as a fraction of each pixel, or as whole pixels from the threshold up. */
export const snowOf = (e: Equation | null, threshold: number): Snow => (e ? { threshold, intercept: e.intercept, slope: e.slope, rate: e.rate } : { threshold });

/** An equation's name for a file name: "Morocco linear" gives "morocco_linear". A person's own has its numbers too: two of them never share a file. */
export const slug = (e: Equation) => {
  const name = e.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "equation";
  return PRESETS.some((p) => p.name === e.name && sameCurve(p, e)) ? name : [name, e.intercept, e.slope, ...(e.rate == null ? [] : [e.rate])].join("_");
};

const signed = (n: number) => `${n < 0 ? "−" : "+"} ${Math.abs(n)}`;
/** "FSC = −0.01 + 1.45 × NDSI", "FSC = 0.12 + 0.25 × e^(1.73 × NDSI)" */
export const formula = (e: Equation) =>
  `FSC = ${e.intercept < 0 ? "−" : ""}${Math.abs(e.intercept)} ${signed(e.slope)} × ${e.rate == null ? "NDSI" : `e^(${e.rate} × NDSI)`}`;

const KEPT = "snowmappy.fsc";
/** The equations saved on this computer. */
export function savedEquations(): Equation[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
    return Array.isArray(found)
      ? found
          .filter((e): e is Equation => typeof e?.name === "string" && Number.isFinite(e.intercept) && Number.isFinite(e.slope) && (e.rate == null || Number.isFinite(e.rate)))
          .map(({ name, intercept, slope, rate }) => ({ name, intercept, slope, rate }))
      : [];
  } catch {
    return [];
  }
}
export const keepEquations = (own: Equation[]) => localStorage.setItem(KEPT, JSON.stringify(own));
