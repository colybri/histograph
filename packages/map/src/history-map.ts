import {
  addProtocol,
  type ExpressionSpecification,
  type GeoJSONSource,
  Map as MapLibre,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import {
  type Epoch,
  fetchRelief,
  fetchTerritories,
  inYear,
  type Manifest,
  type Relief,
  type Territory,
} from './data.ts';
import { MAX_LABEL_SIZE, MIN_LABEL_SIZE, toLabels } from './labels.ts';
import { FONT, INK, LAND, RELIEF, SEA, territoryColour, WATER, whenOn } from './style.ts';
import { t } from './text.ts';
import type { Timeline } from './timeline.ts';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

const EQUATOR_KM = 40_075;
const TERRITORIES_END = 'territories-end';

/** From ADR 0005: the borders are not exact enough to go any closer. */
const MAX_ZOOM = 8;

interface LoadedEpoch {
  territories: Territory[];
  /** Ids turned on in the map. */
  on: Set<number>;
}

export interface HistoryMapOptions {
  container: HTMLElement;
  tilesUrl: string;
  manifest: Manifest;
  timeline: Timeline;
  /** With nothing if the place that was pressed is empty in that year. */
  onSelect: (territory: Territory | undefined) => void;
  /** The relief has arrived, and its source has to be named. */
  onRelief: (relief: Relief) => void;
}

/** The map of one year. Moving inside an epoch, or to the next one, does not use the network. */
export class HistoryMap {
  readonly #map: MapLibre;
  readonly #options: HistoryMapOptions;
  readonly #epochs = new Map<number, Promise<LoadedEpoch>>();
  #current = -1;
  #removed = false;
  #reliefAsked = false;
  /** Only the last request counts when several years are asked for in a row. */
  #turn = 0;

  private constructor(map: MapLibre, options: HistoryMapOptions) {
    this.#map = map;
    this.#options = options;
    map.on('idle', () => this.#setBusy(false));
    map.on('click', ({ point }) => {
      // Only this epoch: the ids mean other territories in the ones that wait next to it.
      const layers = [`${sourceOf(this.#current)}-fill`].filter((id) => map.getLayer(id));
      if (!layers.length) return options.onSelect(undefined);
      const found = map.queryRenderedFeatures(point, { layers }).map(({ id }) => id);
      void this.#epochs.get(this.#current)?.then(({ territories, on }) => {
        // The small ones are drawn on top, and come first.
        const id = found.find((candidate) => on.has(Number(candidate)));
        options.onSelect(territories.find((territory) => territory.id === id));
      });
    });
  }

  static async create(options: HistoryMapOptions): Promise<HistoryMap> {
    const { container, tilesUrl, manifest } = options;
    // The map draws its letters with the fonts of the page, once they are there.
    await Promise.allSettled([
      document.fonts.load(`500 16px "${FONT}"`),
      document.fonts.load(`700 16px "${FONT}"`),
    ]);
    const map = new MapLibre({
      container,
      center: [22, 34],
      zoom: container.clientWidth < 600 ? 1.6 : 2.4,
      maxZoom: MAX_ZOOM,
      hash: true,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: 0,
      locale: {
        'Map.Title': t.map,
        'NavigationControl.ZoomIn': t.zoomIn,
        'NavigationControl.ZoomOut': t.zoomOut,
      },
      style: {
        version: 8,
        transition: { duration: 0, delay: 0 },
        sources: {
          base: { type: 'vector', url: `pmtiles://${tilesUrl}/${manifest.base}` },
          labels: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        },
        layers: [
          { id: 'land', type: 'background', paint: { 'background-color': LAND } },
          // The territories go before this one, which draws nothing, and the relief after it.
          { id: TERRITORIES_END, type: 'background', layout: { visibility: 'none' } },
          // The water covers the territories, because their coasts are not exact.
          {
            id: 'rivers',
            type: 'line',
            source: 'base',
            'source-layer': 'rivers',
            paint: {
              'line-color': WATER,
              'line-opacity': 0.7,
              'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.3, 4, 0.8, 8, 2.2],
            },
          },
          {
            id: 'ocean',
            type: 'fill',
            source: 'base',
            'source-layer': 'ocean',
            paint: { 'fill-color': SEA },
          },
          {
            id: 'lakes',
            type: 'fill',
            source: 'base',
            'source-layer': 'lakes',
            paint: { 'fill-color': WATER },
          },
          {
            id: 'coast',
            type: 'line',
            source: 'base',
            'source-layer': 'ocean',
            paint: { 'line-color': INK, 'line-opacity': 0.35, 'line-width': 0.6 },
          },
          {
            id: 'labels',
            type: 'symbol',
            source: 'labels',
            filter: ['>=', sizeAt(['zoom']), MIN_LABEL_SIZE],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': [FONT],
              'text-size': labelSize(),
              'text-max-width': 8,
              'text-letter-spacing': ['case', ['get', 'composed'], 0.12, 0.02],
              'text-transform': ['case', ['get', 'composed'], 'uppercase', 'none'],
              'text-padding': 4,
              // The largest first: they keep their place when two names collide.
              'symbol-sort-key': ['-', ['get', 'area']],
            },
            paint: {
              'text-color': INK,
              'text-halo-color': 'rgba(246, 239, 223, 0.75)',
              'text-halo-width': 1.2,
            },
          },
        ],
      },
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    await new Promise<void>((resolve, reject) => {
      // Not 'load', which waits for the tiles of the base: the territories can come with them.
      map.once('style.load', () => resolve());
      map.once('error', ({ error }) => reject(error));
    }).catch((error) => {
      map.remove();
      throw error;
    });
    return new HistoryMap(map, options);
  }

  /** The shadows are on top of the territories, so that they show through their colours. */
  async #addRelief(): Promise<void> {
    const { tilesUrl, onRelief } = this.#options;
    const relief = await fetchRelief(tilesUrl);
    if (this.#removed) return;
    this.#setBusy(true);
    this.#map.addSource('relief', {
      type: 'raster-dem',
      url: `pmtiles://${tilesUrl}/${relief.tiles}`,
      encoding: 'terrarium',
      tileSize: 512,
    });
    this.#map.addLayer(
      { id: 'relief', type: 'hillshade', source: 'relief', paint: RELIEF },
      'rivers',
    );
    onRelief(relief);
  }

  /** Shows a year and returns its territories, or nothing if another was asked for meanwhile. */
  async show(year: number): Promise<Territory[] | undefined> {
    const turn = ++this.#turn;
    const index = this.#options.timeline.epochOf(year);
    const epoch = await this.#load(index);
    if (turn !== this.#turn) return undefined;

    if (this.#current !== index) {
      const previous = await this.#epochs.get(this.#current);
      if (turn !== this.#turn) return undefined;
      if (previous) this.#turnOn(this.#current, previous, []);
      this.#current = index;
      // The neighbours wait until the map has what it needs to draw this year.
      this.#map.once('idle', () => {
        if (this.#current === index) this.#keepAround(index);
        if (this.#reliefAsked) return;
        this.#reliefAsked = true;
        // Without relief the map is still useful.
        this.#addRelief().catch((error) => console.warn(error));
      });
    }
    this.#setBusy(true);
    const territories = inYear(epoch.territories, year);
    this.#turnOn(index, epoch, territories);
    this.#map.getSource<GeoJSONSource>('labels')?.setData({
      type: 'FeatureCollection',
      features: toLabels(territories),
    });
    return territories;
  }

  focus({ center, radius, areaKm2 }: Territory): void {
    // The free circle around its centre takes a third of the screen, and a square as large as the
    // state, half of it: a long empire has a small circle.
    const width = this.#map.getContainer().clientWidth;
    const side = Math.sqrt(areaKm2) / (EQUATOR_KM * Math.cos((center[1] * Math.PI) / 180));
    const zoom = Math.log2(width / 512 / Math.max(radius * 2 * 3, side * 2));
    this.#map.easeTo({ center, zoom: Math.min(MAX_ZOOM - 1, Math.max(1, zoom)) });
  }

  remove(): void {
    this.#turn++;
    this.#removed = true;
    this.#map.remove();
  }

  /** Until everything asked for is drawn. */
  #setBusy(busy: boolean): void {
    this.#options.container.setAttribute('aria-busy', String(busy));
  }

  #load(index: number): Promise<LoadedEpoch> {
    const existing = this.#epochs.get(index);
    if (existing) return existing;
    const epoch = this.#options.manifest.epochs[index];
    const loading = epoch ? this.#add(index, epoch) : Promise.reject(new RangeError('No epoch'));
    this.#epochs.set(index, loading);
    // A failure must not stay: the next attempt asks again.
    loading.catch(() => this.#epochs.delete(index));
    return loading;
  }

  async #add(index: number, epoch: Epoch): Promise<LoadedEpoch> {
    const { tilesUrl } = this.#options;
    const territories = await fetchTerritories(tilesUrl, epoch);
    if (epoch.files && !this.#map.getSource(sourceOf(index))) {
      const source = sourceOf(index);
      this.#map.addSource(source, {
        type: 'vector',
        url: `pmtiles://${tilesUrl}/${epoch.files.tiles}`,
      });
      this.#map.addLayer(
        {
          id: `${source}-fill`,
          type: 'fill',
          source,
          'source-layer': 'territories',
          paint: {
            'fill-antialias': false,
            'fill-color': territoryColour,
            'fill-opacity': whenOn(0.8),
          },
        },
        TERRITORIES_END,
      );
      for (const [layer, width, opacity] of [
        ['territories', 0.7, 0.55],
        ['realms', 1.4, 0.8],
      ] as const) {
        this.#map.addLayer(
          {
            id: `${source}-${layer}`,
            type: 'line',
            source,
            'source-layer': layer,
            layout: { 'line-join': 'round' },
            paint: {
              'line-color': INK,
              'line-width': ['interpolate', ['linear'], ['zoom'], 0, width * 0.4, 6, width * 2],
              'line-opacity': whenOn(opacity),
            },
          },
          TERRITORIES_END,
        );
      }
    }
    return { territories, on: new Set() };
  }

  /** Loads the neighbours of the current epoch and forgets the rest. */
  #keepAround(index: number): void {
    const { epochs } = this.#options.manifest;
    for (const neighbour of [index + 1, index - 1]) {
      if (epochs[neighbour]) this.#load(neighbour).catch(() => undefined);
    }
    for (const [other, loading] of this.#epochs) {
      if (Math.abs(other - index) <= 1) continue;
      this.#epochs.delete(other);
      void loading.then(
        () => {
          // It may have been asked for again.
          if (!this.#epochs.has(other)) this.#removeEpoch(other);
        },
        () => undefined,
      );
    }
  }

  #removeEpoch(index: number): void {
    const source = sourceOf(index);
    if (!this.#map.getSource(source)) return;
    for (const layer of ['fill', 'territories', 'realms']) {
      this.#map.removeLayer(`${source}-${layer}`);
    }
    this.#map.removeSource(source);
  }

  /** Touches only the territories that change. */
  #turnOn(index: number, epoch: LoadedEpoch, territories: readonly Territory[]): void {
    const source = sourceOf(index);
    const next = new Set(territories.map(({ id }) => id));
    const composed = new Set(epoch.territories.filter((x) => x.composed).map(({ id }) => id));
    const set = (id: number, on: boolean) =>
      this.#map.setFeatureState(
        { source, sourceLayer: composed.has(id) ? 'realms' : 'territories', id },
        { on },
      );
    for (const id of epoch.on) if (!next.has(id)) set(id, false);
    for (const id of next) if (!epoch.on.has(id)) set(id, true);
    epoch.on = next;
  }
}

const sourceOf = (index: number) => `epoch-${index}`;

function sizeAt(zoom: number | ExpressionSpecification): ExpressionSpecification {
  return ['*', ['get', 'size'], ['^', 2, zoom]];
}

/** The size doubles at every level, up to a limit. */
function labelSize(): ExpressionSpecification {
  const stops = Array.from({ length: MAX_ZOOM + 1 }, (_, zoom) => [
    zoom,
    ['max', MIN_LABEL_SIZE, ['min', MAX_LABEL_SIZE, sizeAt(zoom)]],
  ]);
  return ['interpolate', ['linear'], ['zoom'], ...stops.flat()] as ExpressionSpecification;
}
