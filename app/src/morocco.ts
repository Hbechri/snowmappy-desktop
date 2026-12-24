// Whether a region lies in Morocco, for the recommended NDSI threshold and snow fraction
// equations. The outline is Morocco in Natural Earth's 1:110m countries (public domain),
// rounded to 0.01°: coarse at the border, enough to say where most of a region lies.

import type { FeatureCollection, Position } from "geojson";

const MOROCCO: [number, number][] = [
  [-2.17, 35.17], [-1.79, 34.53], [-1.73, 33.92], [-1.39, 32.86], [-1.12, 32.65], [-1.31, 32.26], [-2.62, 32.09], [-3.07, 31.72], [-3.65, 31.64], [-3.69, 30.9],
  [-4.86, 30.5], [-5.24, 30.0], [-6.06, 29.73], [-7.06, 29.58], [-8.67, 28.84], [-8.67, 27.66], [-8.82, 27.66], [-8.79, 27.12], [-9.41, 27.09], [-9.74, 26.86],
  [-10.19, 26.86], [-10.55, 26.99], [-11.39, 26.88], [-11.72, 26.1], [-12.03, 26.03], [-12.5, 24.77], [-13.89, 23.69], [-14.22, 22.31], [-14.63, 21.86], [-14.75, 21.5],
  [-17.0, 21.42], [-17.02, 21.42], [-16.97, 21.89], [-16.59, 22.16], [-16.26, 22.68], [-16.33, 23.02], [-15.98, 23.72], [-15.43, 24.36], [-15.09, 24.52], [-14.82, 25.1],
  [-14.8, 25.64], [-14.44, 26.25], [-13.77, 26.62], [-13.14, 27.64], [-13.12, 27.65], [-12.62, 28.04], [-11.69, 28.15], [-10.9, 28.83], [-10.4, 29.1], [-9.56, 29.93],
  [-9.81, 31.18], [-9.43, 32.04], [-9.3, 32.56], [-8.66, 33.24], [-7.65, 33.7], [-6.91, 34.11], [-6.24, 35.15], [-5.93, 35.76], [-5.19, 35.76], [-4.59, 35.33],
  [-3.64, 35.4], [-2.6, 35.18], [-2.17, 35.17],
];

/** Whether a point is inside a ring (even-odd rule). */
function inside([x, y]: Position, ring: Position[]) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}

/** Whether a point is inside a polygon given as rings (the first the outline, the others holes). */
const inPolygon = (p: Position, rings: Position[][]) => rings.reduce((yes, ring) => yes !== inside(p, ring), false);

/** A grid of points over west, south, east, north: about `n` on a side. */
const grid = ([west, south, east, north]: number[], n = 40) =>
  Array.from({ length: n * n }, (_, k) => [west + ((k % n) + 0.5) * ((east - west) / n), south + (Math.floor(k / n) + 0.5) * ((north - south) / n)]);

/**
 * The share (0 to 1) of a region that lies in Morocco, from points spread over it: over its
 * shapes when they are known, else over its extent. Null when no point falls in the region.
 */
export function shareInMorocco(bounds: number[], geometry?: FeatureCollection): number | null {
  const shapes = geometry?.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : []));
  const points = grid(bounds).filter((p) => !shapes?.length || shapes.some((rings) => inPolygon(p, rings)));
  return points.length ? points.filter((p) => inside(p, MOROCCO)).length / points.length : null;
}
