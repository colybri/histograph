import type { GeoJSONSource } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TerraDraw, TerraDrawPolygonMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { boundsOf, redraw, type Shape } from './shapes.ts';
import { INK } from './style.ts';
import { type MapProps, useHistoryMap } from './use-history-map.ts';

const PROPOSAL = 'proposal';
export const PROPOSAL_COLOUR = '#b23a24';

const BEFORE = 'before';
/** Of the land that a state gains and loses. The words beside the map say which is which. */
export const GAINED = '#1f8a5b';
export const LOST = '#4b2e83';

/** What the map has now, to compare it with the proposal. */
export interface Overlay {
  before: Shape;
  /** The land that the proposal adds to it and takes from it. */
  gained: Shape | null;
  lost: Shape | null;
}

/** What pressing the map does: choosing a state, or drawing land to add or to remove. */
export type Tool = 'choose' | 'add' | 'remove';

interface Props extends MapProps {
  shape: Shape | null;
  /** What to bring into view when it changes, without drawing it. */
  sight?: Shape | null;
  before?: Overlay | null;
  tool: Tool;
  onChoose: (state: { slug: string; name: string; region: boolean }) => void;
  onDraw: (shape: Shape | null) => void;
}

/** The map of a year, to draw the borders of a state on it. */
export function BorderMap(props: Props) {
  const { shape, sight, before = null, tool, onChoose } = props;
  const [draw, setDraw] = useState<TerraDraw>();
  const latest = useRef(props);
  latest.current = props;
  /** Whether the borders are already in view. */
  const framed = useRef(false);
  const [container, map] = useHistoryMap({
    ...props,
    onSelect: (territory) => {
      if (tool === 'choose') onChoose(territory);
    },
  });

  useEffect(() => {
    if (!map) return;
    const { engine } = map;
    engine.addSource(PROPOSAL, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    engine.addLayer(
      {
        id: `${PROPOSAL}-fill`,
        type: 'fill',
        source: PROPOSAL,
        paint: { 'fill-color': PROPOSAL_COLOUR, 'fill-opacity': 0.4 },
      },
      'cities',
    );
    engine.addLayer(
      {
        id: `${PROPOSAL}-line`,
        type: 'line',
        source: PROPOSAL,
        paint: { 'line-color': PROPOSAL_COLOUR, 'line-width': 2.5 },
      },
      'cities',
    );
    engine.addSource(BEFORE, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    engine.addLayer(
      {
        id: `${BEFORE}-fill`,
        type: 'fill',
        source: BEFORE,
        filter: ['has', 'colour'],
        paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.6 },
      },
      `${PROPOSAL}-line`,
    );
    engine.addLayer(
      {
        id: `${BEFORE}-line`,
        type: 'line',
        source: BEFORE,
        filter: ['!', ['has', 'colour']],
        paint: { 'line-color': INK, 'line-width': 2, 'line-dasharray': [3, 2] },
      },
      'cities',
    );
    const terra = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map: engine }),
      modes: [
        new TerraDrawPolygonMode({
          styles: {
            fillColor: PROPOSAL_COLOUR,
            fillOpacity: 0.2,
            outlineColor: PROPOSAL_COLOUR,
            outlineWidth: 2,
            closingPointColor: PROPOSAL_COLOUR,
          },
        }),
      ],
    });
    terra.start();
    terra.on('finish', (id) => {
      const drawn = terra.getSnapshotFeature(id);
      terra.removeFeatures([id]);
      const { shape, tool, onDraw, onError } = latest.current;
      if (drawn?.geometry.type !== 'Polygon' || tool === 'choose') return;
      framed.current = true;
      try {
        onDraw(redraw(shape, drawn.geometry.coordinates, tool));
      } catch (error) {
        onError(error);
      }
    });
    setDraw(terra);
  }, [map]);

  useEffect(() => {
    if (!map) return;
    map.engine.getSource<GeoJSONSource>(PROPOSAL)?.setData({
      type: 'FeatureCollection',
      features: shape ? [{ type: 'Feature', properties: {}, geometry: shape }] : [],
    });
    // Only the ones copied or pasted first: otherwise the map would move while someone draws.
    if (shape && !framed.current)
      map.engine.fitBounds(boundsOf(shape), { padding: 60, maxZoom: 7 });
    framed.current = shape !== null;
  }, [map, shape]);

  useEffect(() => {
    if (!map) return;
    const parts = before
      ? [
          { shape: before.gained, properties: { colour: GAINED } },
          { shape: before.lost, properties: { colour: LOST } },
          { shape: before.before, properties: {} },
        ]
      : [];
    map.engine.getSource<GeoJSONSource>(BEFORE)?.setData({
      type: 'FeatureCollection',
      features: parts.flatMap(({ shape, properties }) =>
        shape ? [{ type: 'Feature' as const, properties, geometry: shape }] : [],
      ),
    });
    // Not while someone draws, unless what it loses cannot be seen.
    if (before && latest.current.shape) {
      const [now, next] = [boundsOf(before.before), boundsOf(latest.current.shape)];
      const both = [0, 1, 2, 3].map((side) =>
        (side < 2 ? Math.min : Math.max)(now[side] ?? 0, next[side] ?? 0),
      ) as typeof now;
      const view = map.engine.getBounds();
      if (!view.contains([both[0], both[1]]) || !view.contains([both[2], both[3]]))
        map.frame(both, 0, 7);
    }
    // What changes has to stand out from what stays.
    const isDivided = Boolean(before?.gained || before?.lost);
    map.engine.setPaintProperty(`${PROPOSAL}-fill`, 'fill-opacity', isDivided ? 0.15 : 0.4);
  }, [map, before]);

  useEffect(() => {
    if (sight) map?.frame(boundsOf(sight), 0, 7);
  }, [map, sight]);

  useEffect(() => {
    draw?.setMode(tool === 'choose' ? 'static' : 'polygon');
  }, [draw, tool]);

  return <div className="editor-map" ref={container} data-ready={Boolean(map)} />;
}
