import { type StyleSpecification, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 looks for its worker next to its own module file; once bundled that guess is wrong.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);

// The background map: OpenFreeMap (OpenStreetMap data, no key, no account), light or dark with
// the app. Without a connection the maps are drawn on plain paper instead.
const url = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? "dark" : "positron"}`;
export const paper = (dark: boolean): StyleSpecification => ({ version: 8, sources: {}, layers: [{ id: "paper", type: "background", paint: { "background-color": dark ? "#0e1120" : "#ebecf4" } }] });
export const background = (dark: boolean): Promise<StyleSpecification | null> =>
  fetch(url(dark), { signal: AbortSignal.timeout(5000) }).then((answer) => (answer.ok ? answer.json().then(dark ? legible : undefined) : null), () => null);

/** The dark map writes its names in grey, lost on black and over snow: light here, with a dark edge. */
function legible(style: StyleSpecification): StyleSpecification {
  for (const layer of style.layers)
    if (layer.type === "symbol") {
      layer.paint = { ...layer.paint, "text-color": "#eceefb", "text-halo-color": "#0e1120", "text-halo-width": 2, "text-halo-blur": 0 };
      layer.layout = { ...layer.layout, "text-transform": "none", ...(layer.id.startsWith("place_") && { "text-size": 13 }) };
    }
  return style;
}

/** A colour of the stylesheet, for the maps' own layers. */
export const tone = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
