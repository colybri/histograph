import { type GeoJSONSource, LngLatBounds } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { PROPOSAL_COLOUR } from './border-map.tsx';
import { FONT, INK, PAPER } from './style.ts';
import { type MapProps, useHistoryMap } from './use-history-map.ts';

const PREVIEW = 'preview';

/** Something that a file brings, with the name that the map writes on it. */
export interface Preview {
  title: string;
  geometry:
    | { type: 'Point'; coordinates: number[] }
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] }
    | { type: 'LineString'; coordinates: number[][] }
    | { type: 'MultiLineString'; coordinates: number[][][] };
}
interface Props extends MapProps {
  /** The ones of this year. */
  shown: Preview[];
  /** The ones of all the years, to bring them into view. */
  all: Preview[];
}

/** The map of a year, with what some files would add to it. */
export function ImportMap({ shown, all, ...props }: Props) {
  const [container, map] = useHistoryMap(props);
  /** What is already in view. */
  const framed = useRef('');

  useEffect(() => {
    if (!map) return;
    const { engine } = map;
    engine.addSource(PREVIEW, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    engine.addLayer({
      id: `${PREVIEW}-fill`,
      type: 'fill',
      source: PREVIEW,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': PROPOSAL_COLOUR, 'fill-opacity': 0.4 },
    });
    engine.addLayer({
      id: `${PREVIEW}-line`,
      type: 'line',
      source: PREVIEW,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': PROPOSAL_COLOUR, 'line-width': 2.5 },
    });
    engine.addLayer({
      id: `${PREVIEW}-route`,
      type: 'line',
      source: PREVIEW,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': INK, 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
    });
    engine.addLayer({
      id: `${PREVIEW}-point`,
      type: 'circle',
      source: PREVIEW,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-color': INK,
        'circle-radius': 5,
        'circle-stroke-color': PAPER,
        'circle-stroke-width': 1.5,
      },
    });
    engine.addLayer({
      id: `${PREVIEW}-route-name`,
      type: 'symbol',
      source: PREVIEW,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'title'],
        'text-font': [FONT],
        'text-size': 13,
        'text-offset': [0, -0.9],
      },
      paint: { 'text-color': INK, 'text-halo-color': PAPER, 'text-halo-width': 2 },
    });
    engine.addLayer({
      id: `${PREVIEW}-name`,
      type: 'symbol',
      source: PREVIEW,
      filter: ['!=', ['geometry-type'], 'LineString'],
      layout: {
        'text-field': ['get', 'title'],
        'text-font': [FONT],
        'text-size': ['match', ['geometry-type'], 'Point', 14, 20],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.7,
      },
      paint: { 'text-color': INK, 'text-halo-color': PAPER, 'text-halo-width': 2 },
    });
  }, [map]);

  useEffect(() => {
    map?.engine.getSource<GeoJSONSource>(PREVIEW)?.setData({
      type: 'FeatureCollection',
      features: shown.map(({ title, geometry }) => ({
        type: 'Feature',
        properties: { title },
        geometry: geometry as GeoJSON.Geometry,
      })),
    });
  }, [map, shown]);

  useEffect(() => {
    if (!map || !all.length) return;
    const bounds = new LngLatBounds();
    for (const { geometry } of all) {
      const points = geometry.coordinates.flat(
        { Point: 0, LineString: 0, MultiLineString: 1, Polygon: 1, MultiPolygon: 2 }[
          geometry.type
        ] as 0,
      ) as number[] | number[][];
      if (typeof points[0] === 'number') bounds.extend(points as [number, number]);
      else for (const point of points as [number, number][]) bounds.extend([point[0], point[1]]);
    }
    // Correcting a column does not move the map under whoever looks at it.
    const place = bounds.toString();
    if (place === framed.current) return;
    framed.current = place;
    map.engine.fitBounds(bounds, { padding: 50, maxZoom: 9 });
  }, [map, all]);

  return <div className="editor-map" ref={container} data-ready={Boolean(map)} />;
}
