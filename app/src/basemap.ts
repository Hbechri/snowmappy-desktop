import { type StyleSpecification, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 looks for its worker next to its own module file; once bundled that guess is wrong.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);

// The background map: OpenFreeMap (OpenStreetMap data, no key, no account), light in both themes of
// the app: on a dark one snow-free ground would be the brightest thing, and full snow would sink into
// it. Without a connection the maps are drawn on plain paper instead.
export const paper: StyleSpecification = { version: 8, sources: {}, layers: [{ id: "paper", type: "background", paint: { "background-color": "#ebecf4" } }] };
export const background = (): Promise<StyleSpecification | null> =>
  fetch("https://tiles.openfreemap.org/styles/positron", { signal: AbortSignal.timeout(5000) }).then((answer) => (answer.ok ? answer.json() : null), () => null);

/** A colour of the stylesheet, for the maps' own layers. */
export const tone = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
