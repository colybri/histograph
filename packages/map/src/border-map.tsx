import type { GeoJSONSource } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TerraDraw, TerraDrawPolygonMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { boundsOf, redraw, type Shape } from './shapes.ts';
import { type MapProps, useHistoryMap } from './use-history-map.ts';

const PROPOSAL = 'proposal';
export const PROPOSAL_COLOUR = '#b23a24';

/** What pressing the map does: choosing a state, or drawing land to add or to remove. */
export type Tool = 'choose' | 'add' | 'remove';

interface Props extends MapProps {
  shape: Shape | null;
  /** What to bring into view when it changes, without drawing it. */
  sight?: Shape | null;
  tool: Tool;
  onChoose: (state: { slug: string; name: string; region: boolean }) => void;
  onDraw: (shape: Shape | null) => void;
}

/** The map of a year, to draw the borders of a state on it. */
export function BorderMap(props: Props) {
  const { shape, sight, tool, onChoose } = props;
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
    if (sight) map?.frame(boundsOf(sight), 0, 7);
  }, [map, sight]);

  useEffect(() => {
    draw?.setMode(tool === 'choose' ? 'static' : 'polygon');
  }, [draw, tool]);

  return <div className="editor-map" ref={container} data-ready={Boolean(map)} />;
}
