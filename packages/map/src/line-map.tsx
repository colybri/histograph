import { type GeoJSONSource, LngLatBounds } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TerraDraw, TerraDrawLineStringMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { PROPOSAL_COLOUR } from './border-map.tsx';
import { type Line, roundLine } from './shapes.ts';
import { FONT, INK, PAPER } from './style.ts';
import { type MapProps, useHistoryMap } from './use-history-map.ts';

const PROPOSAL = 'proposal';
const BEFORE = 'before';

interface Props extends MapProps {
  /** Each one shows its place in the list, from 1. */
  lines: Line[];
  /** The ones that the map has now, to compare them. */
  before?: Line[] | null;
  readOnly: boolean;
  /** Whether it matters where each one goes, and the map has to show it. */
  directed?: boolean;
  onDraw: (line: Line) => void;
}

/** The map of a year, to draw the legs of a route or the way of an army on it. */
export function LineMap(props: Props) {
  const { lines, before = null, readOnly } = props;
  const [draw, setDraw] = useState<TerraDraw>();
  const latest = useRef(props);
  latest.current = props;
  /** Whether the lines are already in view. */
  const framed = useRef(false);
  const [container, map] = useHistoryMap(props);

  useEffect(() => {
    if (!map) return;
    const { engine } = map;
    engine.addSource(PROPOSAL, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    engine.addSource(BEFORE, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    engine.addLayer({
      id: `${PROPOSAL}-line`,
      type: 'line',
      source: PROPOSAL,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': PROPOSAL_COLOUR, 'line-width': 3.5 },
    });
    // On top, or the ones that have not moved would hide it.
    engine.addLayer({
      id: `${BEFORE}-line`,
      type: 'line',
      source: BEFORE,
      paint: { 'line-color': INK, 'line-width': 1.5, 'line-dasharray': [4, 3] },
    });
    if (latest.current.directed) {
      engine.addLayer({
        id: `${PROPOSAL}-direction`,
        type: 'symbol',
        source: PROPOSAL,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 70,
          'text-field': '>',
          'text-font': [FONT],
          'text-size': 24,
          'text-keep-upright': false,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': PROPOSAL_COLOUR, 'text-halo-color': PAPER, 'text-halo-width': 2 },
      });
    }
    engine.addLayer({
      id: `${PROPOSAL}-number`,
      type: 'symbol',
      source: PROPOSAL,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'text-field': ['get', 'number'],
        'text-font': [FONT],
        'text-size': 18,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': PROPOSAL_COLOUR, 'text-halo-color': PAPER, 'text-halo-width': 3 },
    });
    const terra = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map: engine }),
      modes: [
        new TerraDrawLineStringMode({
          styles: {
            lineStringColor: PROPOSAL_COLOUR,
            lineStringWidth: 3,
            closingPointColor: PROPOSAL_COLOUR,
          },
        }),
      ],
    });
    terra.start();
    terra.on('finish', (id) => {
      const drawn = terra.getSnapshotFeature(id);
      terra.removeFeatures([id]);
      if (drawn?.geometry.type !== 'LineString') return;
      const line = roundLine(drawn.geometry.coordinates);
      if (!line) return;
      framed.current = true;
      latest.current.onDraw(line);
    });
    setDraw(terra);
  }, [map]);

  useEffect(() => {
    if (!map) return;
    map.engine.getSource<GeoJSONSource>(PROPOSAL)?.setData({
      type: 'FeatureCollection',
      features: lines.flatMap((geometry, i) => [
        { type: 'Feature', geometry, properties: {} },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: middleOf(geometry) },
          properties: { number: String(i + 1) },
        },
      ]),
    });
    // Only the ones copied or pasted first: otherwise the map would move while someone draws.
    if (lines.length && !framed.current) {
      const bounds = new LngLatBounds();
      for (const { coordinates } of lines) {
        for (const [x = 0, y = 0] of coordinates) bounds.extend([x, y]);
      }
      map.engine.fitBounds(bounds, { padding: 60, maxZoom: 7 });
    }
    framed.current = lines.length > 0;
  }, [map, lines]);

  useEffect(() => {
    map?.engine.getSource<GeoJSONSource>(BEFORE)?.setData({
      type: 'FeatureCollection',
      features: (before ?? []).map((geometry) => ({ type: 'Feature', geometry, properties: {} })),
    });
  }, [map, before]);

  useEffect(() => {
    draw?.setMode(readOnly ? 'static' : 'linestring');
  }, [draw, readOnly]);

  return <div className="editor-map" ref={container} data-ready={Boolean(map)} />;
}

/** In the middle of the segment in the middle, so that the number of a leg is never on its end. */
function middleOf({ coordinates }: Line): number[] {
  const next = Math.floor(coordinates.length / 2);
  const [a = [], b = []] = [coordinates[next - 1], coordinates[next]];
  return [((a[0] ?? 0) + (b[0] ?? 0)) / 2, ((a[1] ?? 0) + (b[1] ?? 0)) / 2];
}
