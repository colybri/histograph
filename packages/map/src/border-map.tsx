import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSource } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { TerraDraw, TerraDrawPolygonMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { fetchManifest, type Territory } from './data.ts';
import { HistoryMap } from './history-map.ts';
import { boundsOf, redraw, type Shape } from './shapes.ts';
import { Timeline } from './timeline.ts';

export { readShape, type Shape } from './shapes.ts';

const PROPOSAL = 'proposal';
const COLOUR = '#b23a24';

/** What pressing the map does: choosing a state, or drawing land to add or to remove. */
export type Tool = 'choose' | 'add' | 'remove';

interface Props {
  tilesUrl: string;
  /** The map shows the states of this year, below the borders that are being drawn. */
  year: number;
  shape: Shape | null;
  tool: Tool;
  onChoose: (state: { slug: string; name: string }) => void;
  onDraw: (shape: Shape | null) => void;
  onError: (error: unknown) => void;
}

/** The map of a year, to draw the borders of a state on it. */
export function BorderMap(props: Props) {
  const { tilesUrl, year, shape, tool } = props;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<HistoryMap>();
  const [draw, setDraw] = useState<TerraDraw>();
  const latest = useRef(props);
  latest.current = props;
  /** Whether the borders are already in view. */
  const framed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let created: HistoryMap | undefined;
    (async () => {
      const manifest = await fetchManifest(tilesUrl);
      if (cancelled || !container.current) return;
      created = await HistoryMap.create({
        container: container.current,
        tilesUrl,
        manifest,
        timeline: new Timeline(manifest.epochs),
        hash: false,
        onSelect: (territory: Territory | undefined) => {
          const { tool, onChoose } = latest.current;
          if (territory && tool === 'choose') onChoose(territory);
        },
      });
      if (cancelled) return created.remove();
      const { engine } = created;
      engine.addSource(PROPOSAL, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      engine.addLayer(
        {
          id: `${PROPOSAL}-fill`,
          type: 'fill',
          source: PROPOSAL,
          paint: { 'fill-color': COLOUR, 'fill-opacity': 0.4 },
        },
        'cities',
      );
      engine.addLayer(
        {
          id: `${PROPOSAL}-line`,
          type: 'line',
          source: PROPOSAL,
          paint: { 'line-color': COLOUR, 'line-width': 2.5 },
        },
        'cities',
      );
      const terra = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map: engine }),
        modes: [
          new TerraDrawPolygonMode({
            styles: {
              fillColor: COLOUR,
              fillOpacity: 0.2,
              outlineColor: COLOUR,
              outlineWidth: 2,
              closingPointColor: COLOUR,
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
      setMap(created);
    })().catch((error) => {
      if (!cancelled) latest.current.onError(error);
    });
    return () => {
      cancelled = true;
      created?.remove();
    };
  }, [tilesUrl]);

  useEffect(() => {
    map?.show(year).catch((error) => latest.current.onError(error));
  }, [map, year]);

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
    draw?.setMode(tool === 'choose' ? 'static' : 'polygon');
  }, [draw, tool]);

  return <div className="border-map" ref={container} data-ready={Boolean(map)} />;
}
