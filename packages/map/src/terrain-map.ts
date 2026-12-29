import './map-fonts.css';
import {
  addProtocol,
  type ExpressionSpecification,
  Map as MapLibre,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import type { Campaign, Ground, HistoricalEvent, Terrain } from './data.ts';
import { arrowIcon, EVENT_KINDS, eventIcon } from './event-icons.ts';
import { advance } from './march.ts';
import { armyColour, EVENT_INK, FONT, INK, MAX_SIDES, PAPER, SEA, sideColour } from './style.ts';
import { t } from './text.ts';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

/** The page says it, because it changes how steep everything looks. */
const EXAGGERATION = 1.5;
const [ZOOM, PITCH, BEARING] = [12, 60, 0];
/** Any farther, the end of the heights would be seen. */
const FARTHEST = 11;
/** Past the closest heights, what is seen is only larger. */
const CLOSEST = 14.5;
const TURN = 45;
/** From the valleys to the peaks, as in a printed atlas. */
const LOWEST = '#a9b98a';
const HEIGHTS = [LOWEST, '#d5cd9f', '#cfae7b', '#a98058', '#e9e2d6'];

export interface TerrainMapOptions {
  container: HTMLElement;
  tilesUrl: string;
  terrain: Terrain;
  ground: Ground;
  event: HistoricalEvent;
  /** What else happened around it. */
  nearby: readonly HistoricalEvent[];
  /** The armies that came to it, with their side in its war, or 0. */
  ways: readonly { campaign: Campaign; side: number }[];
}

/** The ground of one place, that can be seen in 3D and walked around. */
export class TerrainMap {
  readonly #map: MapLibre;
  readonly #centre: [number, number];

  private constructor(map: MapLibre, centre: [number, number]) {
    this.#map = map;
    this.#centre = centre;
  }

  static async create(options: TerrainMapOptions): Promise<TerrainMap> {
    const { container, tilesUrl, terrain, ground, event, nearby, ways } = options;
    await Promise.allSettled([document.fonts.load(`16px "${FONT}"`)]);
    const heights = {
      type: 'raster-dem' as const,
      tiles: [`pmtiles://${tilesUrl}/${ground.tiles}/{z}/{x}/{y}`],
      ...{ minzoom: terrain.minZoom, maxzoom: terrain.maxZoom },
      ...{ encoding: 'terrarium' as const, tileSize: 512 },
    };
    const map = new MapLibre({
      container,
      center: event.point,
      ...{ zoom: ZOOM, pitch: PITCH, bearing: BEARING },
      ...{ minZoom: FARTHEST, maxZoom: CLOSEST, maxPitch: 70 },
      maxBounds: boundsAround(event.point),
      attributionControl: false,
      // Where the page is longer than the screen, one finger moves the page.
      cooperativeGestures: matchMedia('(width < 800px)').matches,
      fadeDuration: 0,
      locale: {
        'Map.Title': t.battlePage.terrainMap,
        'NavigationControl.ZoomIn': t.zoomIn,
        'NavigationControl.ZoomOut': t.zoomOut,
        'NavigationControl.ResetBearing': t.battlePage.resetNorth,
        'CooperativeGesturesHandler.MobileHelpText': t.battlePage.twoFingers,
        'CooperativeGesturesHandler.WindowsHelpText': t.battlePage.ctrlAndWheel,
        'CooperativeGesturesHandler.MacHelpText': t.battlePage.commandAndWheel,
      },
      style: {
        version: 8,
        transition: { duration: 0, delay: 0 },
        // One for the shape and another for the colours, as MapLibre recommends.
        sources: {
          ground: heights,
          colours: heights,
          ways: { type: 'geojson', data: { type: 'FeatureCollection', features: toWays(ways) } },
          events: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [...nearby, event].map(toMark) },
          },
        },
        terrain: { source: 'ground', exaggeration: EXAGGERATION },
        sky: {
          'sky-color': '#a9c3cc',
          'horizon-color': '#e9e2d0',
          'fog-color': '#e9e2d0',
          'fog-ground-blend': 0.4,
          'horizon-fog-blend': 0.7,
          'sky-horizon-blend': 0.8,
          'atmosphere-blend': 0,
        },
        layers: [
          { id: 'land', type: 'background', paint: { 'background-color': LOWEST } },
          {
            id: 'heights',
            type: 'color-relief',
            source: 'colours',
            paint: { 'color-relief-color': colours(ground) },
          },
          {
            id: 'shadows',
            type: 'hillshade',
            source: 'colours',
            paint: {
              'hillshade-exaggeration': 0.45,
              'hillshade-shadow-color': 'rgba(42, 29, 20, 0.8)',
              'hillshade-highlight-color': 'rgba(255, 248, 230, 0.5)',
              'hillshade-accent-color': 'rgba(42, 29, 20, 0.3)',
            },
          },
          ...(
            [
              ['ways-casing', PAPER, 9],
              ['ways', ['get', 'colour'], 5],
            ] as const
          ).map(([id, colour, width]) => ({
            ...{ id, type: 'line' as const, source: 'ways' },
            filter: ['==', ['geometry-type'], 'LineString'] as ExpressionSpecification,
            layout: { 'line-join': 'round' as const, 'line-cap': 'round' as const },
            paint: {
              'line-color': colour as string | ExpressionSpecification,
              'line-width': width,
            },
          })),
          {
            id: 'ways-heads',
            type: 'symbol',
            source: 'ways',
            filter: ['==', ['geometry-type'], 'Point'],
            layout: {
              'icon-image': ['concat', 'arrow-', ['get', 'side']],
              'icon-rotate': ['get', 'bearing'],
              'icon-rotation-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            },
          },
          {
            id: 'events',
            type: 'symbol',
            source: 'events',
            layout: {
              'icon-image': ['get', 'kind'],
              'icon-anchor': 'bottom',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'text-field': ['get', 'name'],
              'text-font': [FONT],
              'text-size': 16,
              'text-anchor': 'top',
              'text-offset': [0, 0.3],
              'text-max-width': 10,
              'text-optional': true,
            },
            paint: {
              'text-color': EVENT_INK,
              'text-halo-color': 'rgba(255, 255, 255, 0.95)',
              'text-halo-width': 1.6,
            },
          },
        ],
      },
    });
    for (const kind of EVENT_KINDS) map.addImage(kind, eventIcon(kind, 'light'), { pixelRatio: 2 });
    for (let side = 0; side <= MAX_SIDES; side++) {
      map.addImage(`arrow-${side}`, arrowIcon(armyColour(side, 'light'), 'light'), {
        pixelRatio: 2,
      });
    }
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new ScaleControl({ maxWidth: 120 }), 'bottom-left');
    await new Promise<void>((resolve, reject) => {
      map.once('idle', () => resolve());
      map.once('error', ({ error }) => reject(error));
    }).catch((error) => {
      map.remove();
      throw error;
    });
    return new TerrainMap(map, event.point);
  }

  /** From above it is a map like the others, without the heights in the way. */
  tilt(in3d: boolean): void {
    this.#map.setTerrain(in3d ? { source: 'ground', exaggeration: EXAGGERATION } : null);
    this.#map.easeTo({ pitch: in3d ? PITCH : 0 });
  }

  turn(steps: number): void {
    this.#map.easeTo({ bearing: this.#map.getBearing() + steps * TURN });
  }

  centre(): void {
    this.#map.easeTo({ center: this.#centre, zoom: ZOOM, bearing: BEARING });
  }

  remove(): void {
    this.#map.remove();
  }
}

/** As far as there are heights to walk over, without seeing where they end. */
export function boundsAround([longitude, latitude]: [number, number]): [
  [number, number],
  [number, number],
] {
  const wide = 0.2;
  const high = wide * Math.cos((latitude * Math.PI) / 180);
  return [
    [longitude - wide, latitude - high],
    [longitude + wide, latitude + high],
  ];
}

/** Between its lowest point and its highest one, so that gentle hills can also be told apart. */
export function colours({ low, high, sea }: Ground): ExpressionSpecification {
  const bottom = sea ? Math.max(low, 0) + 1 : low;
  const step = Math.max(1, (high - bottom) / (HEIGHTS.length - 1));
  const land = HEIGHTS.flatMap((colour, i) => [bottom + step * i, colour]);
  // What is below the sea but dry has the colour of the lowest land.
  const water = sea ? [-1, LOWEST, -0.5, SEA, 0.5, SEA] : [];
  return ['interpolate', ['linear'], ['elevation'], ...water, ...land] as ExpressionSpecification;
}

const toMark = ({ name, kind, point }: HistoricalEvent) => ({
  type: 'Feature' as const,
  geometry: { type: 'Point' as const, coordinates: point },
  properties: { name, kind },
});

const toWays = (ways: TerrainMapOptions['ways']) =>
  ways.flatMap(({ campaign, side }) =>
    campaign.movements.flatMap(({ line }) => {
      const way = advance(line, 1);
      if (!way) return [];
      const properties = { side, colour: side > 0 ? sideColour(side) : INK, bearing: way.bearing };
      return [
        { type: 'LineString' as const, coordinates: way.line },
        { type: 'Point' as const, coordinates: way.line.at(-1) ?? [] },
      ].map((geometry) => ({ type: 'Feature' as const, geometry, properties }));
    }),
  );
