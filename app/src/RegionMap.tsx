import { Map as MapLibre, NavigationControl } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { Region } from "./api";
import { background, paper, tone } from "./basemap";

/**
 * The outline of a region file on the background map. The map opens a little wider than the
 * region and settles on it, and the shape that sets the region fills in; the other shapes of
 * the file are only drawn.
 */
export default function RegionMap({ region }: { region: Region }) {
  const holder = useRef<HTMLDivElement>(null);
  const [west, south, east, north] = region.bounds;

  useEffect(() => {
    let made: MapLibre | undefined;
    let closed = false;
    const reduced = document.documentElement.dataset.motion === "reduced";
    const dx = (east - west) * 0.6 + 0.2;
    const dy = (north - south) * 0.6 + 0.2;
    background().then((style) => {
      if (closed) return;
      made = new MapLibre({
        container: holder.current!, style: style ?? paper,
        bounds: reduced ? [west, south, east, north] : [west - dx, south - dy, east + dx, north + dy], fitBoundsOptions: { padding: 32 },
        dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true },
      });
      made.addControl(new NavigationControl({ showCompass: false }), "top-right");
      // the credits, there once the tiles are, start folded behind their (i), over the outline otherwise
      made.once("load", () => holder.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
      // the outline does not wait for the tiles, which are slow to come on some lines
      made.once("style.load", () => {
        if (closed || !made) return;
        const indigo = tone("--indigo");
        made.addSource("region", { type: "geojson", data: region.geometry });
        made.addLayer({ id: "region-fill", type: "fill", source: "region", filter: ["==", ["get", "first"], true], paint: { "fill-color": indigo, "fill-opacity": 0, "fill-opacity-transition": { duration: reduced ? 0 : 600, delay: reduced ? 0 : 500 } } });
        made.addLayer({ id: "region-line", type: "line", source: "region", filter: ["==", ["get", "first"], true], paint: { "line-color": indigo, "line-width": 2 } });
        made.addLayer({ id: "other-lines", type: "line", source: "region", filter: ["!=", ["get", "first"], true], paint: { "line-color": indigo, "line-width": 1.25, "line-dasharray": [2, 2] } });
        made.once("render", () => made?.setPaintProperty("region-fill", "fill-opacity", 0.2));
        if (!reduced) made.fitBounds([west, south, east, north], { padding: 32, duration: 900 });
        holder.current?.setAttribute("data-shown", "");
      });
    });
    return () => {
      closed = true;
      made?.remove();
    };
  }, [region, west, south, east, north]);

  return <div className="map region-map" ref={holder} role="img" aria-label={`Map of ${region.name}: the region is filled, other shapes of the file are dashed`} />;
}
