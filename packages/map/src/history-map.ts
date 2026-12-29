import { daysOf } from '@histograph/domain';
import {
  addProtocol,
  type ExpressionSpecification,
  type GeoJSONSource,
  type LineLayerSpecification,
  LngLat,
  LngLatBounds,
  Map as MapLibre,
  NavigationControl,
  type SymbolLayerSpecification,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import './map-fonts.css';
import { LAYERS, type Layer, layerOfRoute, OFF_AT_FIRST, ROUTE_CLASSES } from './address.ts';
import { citiesInYear, toCityFeatures } from './cities.ts';
import {
  type Campaign,
  type City,
  type Dispute,
  type Disputes,
  type Epoch,
  fetchCampaigns,
  fetchCities,
  fetchDisputes,
  fetchEvents,
  fetchPlaceNames,
  fetchRelief,
  fetchRoutes,
  fetchTerritories,
  fetchWars,
  type HistoricalEvent,
  inYear,
  type Leg,
  type Manifest,
  type PlaceKind,
  type PlaceName,
  type PlaceNameKind,
  type Relief,
  type Route,
  type RouteKind,
  type Territory,
  territoriesIn,
  type War,
} from './data.ts';
import { arrowIcon, EVENT_KINDS, eventIcon } from './event-icons.ts';
import { changeFrom } from './evolution.ts';
import { MAX_LABEL_SIZE, MIN_LABEL_SIZE, toLabels } from './labels.ts';
import {
  advance,
  coloursOf,
  doneBy,
  groupsOf,
  headsOf,
  lengthOf,
  type March,
  wholeOf,
} from './march.ts';
import { ROUTE_KINDS, routeIcon } from './route-icons.ts';
import type { Bounds } from './silhouettes.ts';
import {
  armyColour,
  borderColour,
  MAX_SIDES,
  PALETTES,
  RELIEF,
  SIDE_COLOURS,
  shownColour,
  stateOf,
  themed,
  themedFont,
  wayColour,
  whenExact,
  whenLit,
  whenOn,
} from './style.ts';
import { t } from './text.ts';
import type { Theme } from './theme.ts';
import type { Timeline } from './timeline.ts';

setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

const EQUATOR_KM = 40_075;
/** How thick a leg is with each importance. */
const LEG_WIDTHS: Record<number, number> = { 1: 1.2, 2: 2.2, 3: 4.2 };
/** What someone can press. */
const ROUTE_LAYERS = ['routes-marks', 'routes-heads', 'routes-land', 'routes-water'];
/** How much the other routes are seen while one is open. */
const BEHIND = 0.25;
/** What goes over the water is drawn with dashes, and a river goes on its own. */
const isWater = (medium: Leg['medium'] | undefined) => medium === 'sea' || medium === 'river';
/** One source for all of them, whose legs are the ones of the layers that are on. */
const ROUTES: readonly Layer[] = [...ROUTE_CLASSES, 'river' as const].map(layerOfRoute);
/** What the map draws for each layer. */
const DRAWN: Record<Layer, string[]> = {
  cities: ['cities'],
  sites: ['sites'],
  disputes: ['disputes', 'disputes-border'],
  toponyms: ['toponyms'],
  ethnonyms: ['ethnonyms'],
  rivers: [],
  'routes-trade': [],
  'routes-military': [],
  'routes-exploration': [],
  'routes-migration': [],
  'routes-cultural': [],
  'routes-road': [],
  events: ['campaigns-casing', 'campaigns', 'campaigns-water', 'campaigns-heads', 'events'],
  relief: ['relief'],
};
/** The sites are under the cities, which have more to say. */
const PLACES: readonly PlaceKind[] = ['sites', 'cities'];
/** The layer that the lines go before. */
const UNDER_PLACES = 'sites';
const PLACE_NAMES: readonly PlaceNameKind[] = ['toponyms', 'ethnonyms'];
/** In pixels. */
const TOUCH = 8;
const TERRITORIES_END = 'territories-end';
/** Closer than this, a small state would lose sight of its neighbours. */
const FOLLOWING_ZOOM = 6;
const FOLLOWING_MS = 900;
type Value = number | ExpressionSpecification;

/** From ADR 0005: the borders are not exact enough to go any closer. */
const MAX_ZOOM = 8;

/** Its side in a war, counting from 1. Or 0 for its own colour, and -1 for a dim one. */
type Look = number;
const DIM: Look = -1;

/** A day of what someone plays. */
type Shown = Pick<March, 'slug' | 'events' | 'isRoute'> & { day: number };

interface LoadedEpoch {
  territories: Territory[];
  /** Ids turned on in the map, and how each one is seen. */
  on: Map<number, Look>;
}

export interface HistoryMapOptions {
  container: HTMLElement;
  tilesUrl: string;
  manifest: Manifest;
  timeline: Timeline;
  /** With nothing if the place that was pressed is empty in that year. */
  onSelect: (territory: Territory | undefined) => void;
  /** Without them, pressing a city, a site, a dispute, a name, a route or an event chooses the state below. */
  onSelectCity?: (city: City) => void;
  onSelectDispute?: (dispute: Dispute) => void;
  onSelectPlaceName?: (kind: PlaceNameKind, placeName: PlaceName) => void;
  onSelectRoute?: (route: Route) => void;
  onSelectEvent?: (event: HistoricalEvent) => void;
  onSelectCampaign?: (campaign: Campaign) => void;
  /** They have arrived: all of them, of any year. */
  onDisputes?: (disputes: Dispute[]) => void;
  onPlaceNames?: (kind: PlaceNameKind, placeNames: PlaceName[]) => void;
  onRoutes?: (routes: Route[]) => void;
  onEvents?: (events: HistoricalEvent[], wars: War[], campaigns: Campaign[]) => void;
  /** The relief has arrived, and its source has to be named. */
  onRelief?: (relief: Relief) => void;
  /** The layers that start off. */
  hidden?: readonly Layer[];
  /** Whether the address of the page keeps the place. */
  hash?: boolean;
  theme?: Theme;
  /** Without them, the page has its own. */
  zoomButtons?: boolean;
  /** Whoever looks at the map has moved it, and it no longer follows a state. */
  onRelease?: () => void;
}

/** The map of one year. Moving inside an epoch, or to the next one, does not use the network. */
export class HistoryMap {
  readonly #map: MapLibre;
  readonly #options: HistoryMapOptions;
  readonly #epochs = new Map<number, Promise<LoadedEpoch>>();
  #current = -1;
  #removed = false;
  readonly #hidden: Set<Layer>;
  /** The layers that have been loaded, or are on their way. */
  readonly #asked = new Set<Layer>();
  /** The layers wait until the map has drawn the states for the first time. */
  #drawn = false;
  /** The states that stand out from the rest, and how. */
  #highlight: ReadonlyMap<string, Look> | null = null;
  #theme: Theme;
  /** Whether everything but what stands out is in shadow. */
  #inShadow = false;
  /** How much of the left is covered while the map follows the state that stands out. */
  #following: { left: number } | null = null;
  /** Where the map is going while it follows it. */
  #heading: { zoom: number; center: LngLat } | null = null;
  readonly #bounds = new Map<number, Promise<Map<number, Bounds>>>();
  readonly #places = new Map<PlaceKind, Promise<City[]>>();
  readonly #placesShown = new Map<PlaceKind, string>();
  #disputes: Disputes | undefined;
  #disputesShown = '';
  readonly #placeNames = new Map<PlaceNameKind, PlaceName[]>();
  readonly #placeNamesShown = new Map<PlaceNameKind, string>();
  #routes: Route[] | undefined;
  #routesShown = '';
  #routesLoading: Promise<void> | undefined;
  #events: HistoricalEvent[] | undefined;
  #eventsShown = '';
  /** The first day of each event. */
  #eventDays: number[] = [];
  #campaigns: Campaign[] = [];
  #campaignsShown = '';
  /** The campaigns to draw, by their address, with their side in the war that is seen. */
  #ways: ReadonlyMap<string, number> = new Map();
  /** While someone plays a war or a campaign: the day, and the events that are part of it. */
  #march: Shown | null = null;
  /** The address of the route that is open. */
  #openRoute: string | undefined;
  #year = 0;
  /** Only the last request counts when several years are asked for in a row. */
  #turn = 0;

  private constructor(map: MapLibre, options: HistoryMapOptions) {
    this.#map = map;
    this.#options = options;
    this.#theme = options.theme ?? 'light';
    this.#hidden = new Set(options.hidden ?? OFF_AT_FIRST);
    map.on('idle', () => this.#setBusy(false));
    // Only what someone does has an event of the browser behind.
    for (const kind of ['dragstart', 'zoomstart'] as const) {
      map.on(kind, ({ originalEvent }) => originalEvent && this.#release());
    }
    map.on('click', ({ point }) => {
      // A finger is wider than the dot of a city.
      const around: [[number, number], [number, number]] = [
        [point.x - TOUCH, point.y - TOUCH],
        [point.x + TOUCH, point.y + TOUCH],
      ];
      const { onSelectCity, onSelectDispute, onSelectPlaceName, onSelectRoute } = options;
      const eventAt = (where: [number, number] | typeof around) => {
        if (!map.getLayer('events')) return undefined;
        const [mark] = map.queryRenderedFeatures(where, { layers: ['events'] });
        return mark && this.#events?.[Number(mark.id)];
      };
      // Its mark stands over the city where it happened, whose dot is still free.
      const event = eventAt([point.x, point.y]);
      if (event && options.onSelectEvent) return options.onSelectEvent(event);
      const [city] = map
        .queryRenderedFeatures(around, { layers: [...PLACES] })
        .sort(
          (a, b) =>
            Number(b.layer.id === 'cities') - Number(a.layer.id === 'cities') ||
            a.properties.rank - b.properties.rank,
        );
      const place = PLACES.find((kind) => kind === city?.layer.id);
      if (city && place && onSelectCity) {
        void this.#places.get(place)?.then((cities) => {
          const found = cities[Number(city.id)];
          if (found) onSelectCity(found);
        });
        return;
      }
      const near = eventAt(around);
      if (near && options.onSelectEvent) return options.onSelectEvent(near);
      const [named] = map.queryRenderedFeatures(around, {
        layers: PLACE_NAMES.filter((kind) => map.getLayer(kind)),
      });
      const kind = PLACE_NAMES.find((one) => one === named?.layer.id);
      const placeName = kind && this.#placeNames.get(kind)?.[Number(named?.id)];
      if (kind && placeName && onSelectPlaceName) return onSelectPlaceName(kind, placeName);
      const [way] = map.getLayer('campaigns')
        ? map.queryRenderedFeatures(around, {
            layers: ['campaigns-heads', 'campaigns', 'campaigns-water'],
          })
        : [];
      const campaign = way && this.#campaigns[Number(way.properties.campaign)];
      if (campaign && options.onSelectCampaign) return options.onSelectCampaign(campaign);
      const [line] = map.queryRenderedFeatures(around, {
        layers: ROUTE_LAYERS.filter((id) => map.getLayer(id)),
      });
      const route = line && this.#routes?.[Number(line.properties.route)];
      if (route && onSelectRoute) return onSelectRoute(route);
      // Its card names the states that hold it and claim it, and leads to them.
      const [disputed] = map.getLayer('disputes')
        ? map.queryRenderedFeatures(point, { layers: ['disputes'] })
        : [];
      const dispute = this.#disputes?.features.find(({ id }) => id === disputed?.id);
      if (dispute && onSelectDispute) return onSelectDispute(dispute.properties);
      // Only this epoch: the ids mean other territories in the ones that wait next to it.
      const layers = [`${sourceOf(this.#current)}-fill`].filter((id) => map.getLayer(id));
      if (!layers.length) return options.onSelect(undefined);
      const found = map.queryRenderedFeatures(point, { layers }).map(({ id }) => id);
      void this.#epochs.get(this.#current)?.then(({ territories, on }) => {
        // The small ones are drawn on top, and come first.
        const id = found.find((candidate) => on.has(Number(candidate)));
        options.onSelect(
          territoriesIn(territories, this.#year).find((territory) => territory.id === id),
        );
      });
    });
  }

  static async create(options: HistoryMapOptions): Promise<HistoryMap> {
    const { container, tilesUrl, manifest, theme = 'light' } = options;
    // The map draws its letters with the fonts of the page, once they are there.
    const { font, smallFont } = PALETTES[theme];
    await Promise.allSettled(
      [...font, ...smallFont].map((name) => document.fonts.load(`16px "${name}"`)),
    );
    const map = new MapLibre({
      container,
      center: [22, 34],
      zoom: container.clientWidth < 600 ? 1.6 : 2.4,
      maxZoom: MAX_ZOOM,
      hash: options.hash ?? true,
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
        state: Object.fromEntries(
          Object.entries(stateOf(theme)).map(([key, value]) => [key, { default: value }]),
        ),
        transition: { duration: 0, delay: 0 },
        sources: {
          base: { type: 'vector', url: `pmtiles://${tilesUrl}/${manifest.base}` },
          labels: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          cities: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          sites: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        },
        layers: [
          { id: 'land', type: 'background', paint: { 'background-color': themed('land') } },
          // The territories go before this one, which draws nothing, and the relief after it.
          { id: TERRITORIES_END, type: 'background', layout: { visibility: 'none' } },
          // The water covers the territories, because their coasts are not exact.
          {
            id: 'rivers',
            type: 'line',
            source: 'base',
            'source-layer': 'rivers',
            paint: {
              'line-color': themed('water'),
              'line-opacity': 0.7,
              'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.3, 4, 0.8, 8, 2.2],
            },
          },
          {
            id: 'ocean',
            type: 'fill',
            source: 'base',
            'source-layer': 'ocean',
            paint: { 'fill-color': themed('sea') },
          },
          {
            id: 'lakes',
            type: 'fill',
            source: 'base',
            'source-layer': 'lakes',
            paint: { 'fill-color': themed('water') },
          },
          {
            id: 'coast',
            type: 'line',
            source: 'base',
            'source-layer': 'ocean',
            paint: { 'line-color': themed('coast'), 'line-width': 0.7 },
          },
          // Below the names of the states, which choose their place first.
          ...PLACES.map(
            (kind): SymbolLayerSpecification => ({
              id: kind,
              type: 'symbol',
              source: kind,
              filter: ['>=', ['zoom'], ['get', 'zoom']],
              layout: {
                'icon-image':
                  kind === 'sites' ? 'site' : ['case', ['get', 'capital'], 'capital', 'city'],
                'icon-allow-overlap': true,
                'text-field': ['get', 'name'],
                'text-font': themedFont('smallFont'),
                'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 8, 15],
                'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
                'text-radial-offset': 0.5,
                'text-justify': 'auto',
                'text-optional': true,
                'text-padding': 3,
                'symbol-sort-key': ['get', 'rank'],
              },
              paint: {
                'text-color': themed('ink'),
                'text-halo-color': themed('halo'),
                'text-halo-width': 1.3,
              },
            }),
          ),
          {
            id: 'labels',
            type: 'symbol',
            source: 'labels',
            filter: ['>=', sizeAt(['zoom']), MIN_LABEL_SIZE],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': themedFont('font'),
              'text-size': labelSize(),
              'text-max-width': 8,
              'text-letter-spacing': ['case', ['get', 'composed'], 0.12, 0.02],
              'text-transform': ['case', ['get', 'composed'], 'uppercase', 'none'],
              'text-padding': 4,
              // The largest first: they keep their place when two names collide.
              'symbol-sort-key': ['-', ['get', 'area']],
            },
            paint: {
              'text-color': themed('ink'),
              'text-halo-color': themed('halo'),
              'text-halo-width': 1.2,
              'text-opacity': ['case', ['get', 'dim'], 0.35, 1],
            },
          },
        ],
      },
    });
    for (const [id, image] of images(theme)) map.addImage(id, image, { pixelRatio: 2 });
    map.touchZoomRotate.disableRotation();
    if (options.zoomButtons ?? true) {
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    }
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

  /** For what other modules draw on it. */
  get engine(): MapLibre {
    return this.#map;
  }

  setTheme(theme: Theme): void {
    if (this.#removed) return;
    this.#theme = theme;
    this.#paint();
    for (const [id, image] of images(theme)) this.#map.updateImage(id, image);
    this.#map.triggerRepaint();
  }

  #paint(): void {
    this.#setBusy(true);
    for (const [key, value] of Object.entries(stateOf(this.#theme, this.#inShadow))) {
      this.#map.setGlobalStateProperty(key, value);
    }
    this.#map.triggerRepaint();
  }

  /** Keeps the state that stands out in view, whatever its borders are. Null to stop. */
  follow(place: { left: number } | null): void {
    this.#following = place;
    this.#heading = null;
    void this.#goAfter();
  }

  #release(): void {
    if (!this.#following) return;
    this.follow(null);
    this.#options.onRelease?.();
  }

  #boundsIn(index: number): Promise<Map<number, Bounds>> {
    const { manifest, tilesUrl } = this.#options;
    const epoch = manifest.epochs[index];
    const existing = this.#bounds.get(index);
    if (existing || !epoch) return existing ?? Promise.resolve(new Map());
    const loading = import('./silhouettes.ts')
      .then(({ fetchSilhouettes }) => fetchSilhouettes(tilesUrl, epoch))
      .then((shapes) => new Map([...shapes].map(([id, { bounds }]) => [id, bounds])));
    this.#bounds.set(index, loading);
    loading.catch(() => this.#bounds.delete(index));
    return loading;
  }

  async #goAfter(): Promise<void> {
    const following = this.#following;
    if (!following) return;
    const [index, year] = [this.#current, this.#year];
    const [epoch, all] = await Promise.all([
      this.#epochs.get(index),
      // Without them the state can be seen all the same, from where the map is.
      this.#boundsIn(index).catch(() => undefined),
    ]);
    if (this.#removed || this.#following !== following || this.#year !== year) return;
    // The next ones, so that the map does not stop between two epochs.
    this.#boundsIn(index + 1).catch(() => undefined);
    const box = new LngLatBounds();
    for (const territory of epoch?.territories ?? []) {
      const bounds = all?.get(territory.id);
      const isThere = territory.from <= year && territory.to >= year;
      if (bounds && isThere && this.#lookOf(territory) === 0) box.extend(bounds);
    }
    if (box.isEmpty()) return;
    const room = this.#roomFor(following.left, FOLLOWING_ZOOM);
    // Who moves the map is said over the top of it.
    room.padding.top += 40;
    const camera = this.#map.cameraForBounds(box, room);
    if (!camera?.center || camera.zoom === undefined) return;
    const [zoom, center] = [camera.zoom, LngLat.convert(camera.center)];
    const { clientWidth } = this.#map.getContainer();
    const { x, y } = this.#map.project(center);
    const now = this.#map.project(this.#heading?.center ?? this.#map.getCenter());
    const isFar = Math.hypot(x - now.x, y - now.y) > clientWidth / 12;
    // A small change of its borders does not move the map, or it would never be still.
    if (this.#heading && !isFar && Math.abs(zoom - this.#heading.zoom) < 0.25) return;
    this.#heading = { zoom, center };
    this.#map.easeTo({ center, zoom, duration: FOLLOWING_MS });
  }

  zoom(steps: 1 | -1): void {
    this.#release();
    this.#map.easeTo({ zoom: Math.round(this.#map.getZoom()) + steps });
  }

  /** How much of its bottom the page covers, in pixels. What is in the centre stays there. */
  cover(bottom: number): void {
    if (!this.#removed) this.#map.setPadding({ top: 0, left: 0, right: 0, bottom });
  }

  /** The closest year, after or before one, in which any border changes. */
  async findChange(year: number, direction: 1 | -1): Promise<number | undefined> {
    const { tilesUrl, manifest, timeline } = this.#options;
    for (let i = timeline.epochOf(year); manifest.epochs[i]; i += direction) {
      const epoch = manifest.epochs[i] as Epoch;
      // Most of the times it is the epoch on the map.
      const territories =
        (await this.#epochs.get(i))?.territories ?? (await fetchTerritories(tilesUrl, epoch));
      const change = changeFrom(territories, year, direction);
      // The rest of the epochs know the borders that are only in them.
      if (change !== undefined && change >= epoch.from && change <= epoch.to) return change;
    }
    return undefined;
  }

  /** Turns a layer on or off. It is loaded the first time that it is on. */
  toggle(layer: Layer, on: boolean): void {
    if (on) this.#hidden.delete(layer);
    else this.#hidden.add(layer);
    this.#showLayer(layer);
  }

  #showLayer(layer: Layer): void {
    if (this.#removed) return;
    const on = !this.#hidden.has(layer);
    if (on && this.#drawn && !this.#asked.has(layer)) {
      this.#asked.add(layer);
      const adding = {
        cities: () => this.#addPlaces('cities'),
        sites: () => this.#addPlaces('sites'),
        disputes: () => this.#addDisputes(),
        toponyms: () => this.#addPlaceNames('toponyms'),
        ethnonyms: () => this.#addPlaceNames('ethnonyms'),
        rivers: () => this.#addRoutes(),
        'routes-trade': () => this.#addRoutes(),
        'routes-military': () => this.#addRoutes(),
        'routes-exploration': () => this.#addRoutes(),
        'routes-migration': () => this.#addRoutes(),
        'routes-cultural': () => this.#addRoutes(),
        'routes-road': () => this.#addRoutes(),
        events: () => this.#addEvents(),
        relief: () => this.#addRelief(),
      }[layer]();
      adding.then(
        // Someone could have turned it off meanwhile.
        () => this.#showLayer(layer),
        (error) => {
          // Without it the map is still useful, and turning it on again asks again.
          this.#asked.delete(layer);
          console.warn(error);
        },
      );
    }
    for (const id of DRAWN[layer]) {
      if (this.#map.getLayer(id)) {
        this.#map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    }
    if (ROUTES.includes(layer)) this.#showRoutes();
    const place = PLACES.find((kind) => kind === layer);
    if (on && place) void this.#showPlaces(place);
  }

  /**
   * Makes some states, with their members and their regions, stand out from the rest: with the
   * colour of their side in a war, or with their own one if it is 0. Null for none. The rest of
   * the world can also be left in shadow.
   */
  highlight(states: ReadonlyMap<string, Look> | null, inShadow = false): void {
    if (inShadow !== this.#inShadow) {
      this.#inShadow = inShadow;
      this.#paint();
    }
    const write = (all: typeof states) => all && JSON.stringify([...all]);
    if (write(this.#highlight) === write(states)) return;
    this.#highlight = states;
    const index = this.#current;
    void this.#epochs.get(index)?.then((epoch) => {
      if (index === this.#current && !this.#removed) this.#showTerritories(index, epoch);
    });
  }

  #lookOf = ({ slug, realmSlug }: Territory): Look => {
    if (!this.#highlight) return 0;
    return this.#highlight.get(slug) ?? this.#highlight.get(realmSlug ?? '') ?? DIM;
  };

  /** Its members do not have their borders lit, because they are inside its own. */
  #isLit = (id: number, { territories }: LoadedEpoch): boolean => {
    const slug = territories.find((one) => one.id === id)?.slug ?? '';
    return this.#inShadow && this.#highlight?.get(slug) === 0;
  };

  #showTerritories(index: number, epoch: LoadedEpoch): Territory[] {
    const territories = territoriesIn(epoch.territories, this.#year);
    this.#setBusy(true);
    this.#turnOn(index, epoch, territories);
    void this.#goAfter();
    this.#map.getSource<GeoJSONSource>('labels')?.setData({
      type: 'FeatureCollection',
      features: toLabels(territories, (one) => this.#lookOf(one) === DIM),
    });
    return territories;
  }

  /**
   * Moves the map to see all of these borders, given as west, south, east and north. `left` is
   * how much of it is covered on that side, in pixels.
   */
  frame(
    [west, south, east, north]: [number, number, number, number],
    left = 0,
    maxZoom = MAX_ZOOM - 1,
  ): void {
    this.#map.fitBounds(
      [west, Math.max(south, -80), east, Math.min(north, 83)],
      this.#roomFor(left, maxZoom),
    );
  }

  #roomFor(left: number, maxZoom: number) {
    const { clientWidth, clientHeight } = this.#map.getContainer();
    const around = Math.min(60, clientWidth / 8, clientHeight / 8);
    return {
      padding: { top: around, right: around, bottom: around, left: left + around },
      maxZoom,
    };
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
    onRelief?.(relief);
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
        if (this.#drawn) return;
        this.#drawn = true;
        for (const layer of LAYERS) this.#showLayer(layer);
      });
    }
    this.#year = year;
    for (const kind of PLACES) void this.#showPlaces(kind);
    this.#showDisputes();
    for (const kind of PLACE_NAMES) this.#showPlaceNames(kind);
    this.#showRoutes();
    this.#showEvents();
    this.#showCampaigns();
    return this.#showTerritories(index, epoch);
  }

  async #addPlaces(kind: PlaceKind): Promise<void> {
    await this.#loadPlaces(kind);
    await this.#showPlaces(kind);
  }

  #loadPlaces(kind: PlaceKind): Promise<City[]> {
    const existing = this.#places.get(kind);
    if (existing) return existing;
    const { tilesUrl, manifest } = this.#options;
    const loading = fetchCities(tilesUrl, manifest, kind);
    this.#places.set(kind, loading);
    // A failure must not stay: looking for a city asks again.
    loading.catch(() => this.#places.delete(kind));
    return loading;
  }

  /** Where the best known cities are on the screen, once the map is drawn. */
  async mainCities(): Promise<[x: number, y: number][]> {
    const cities = await this.#loadPlaces('cities');
    if (!this.#map.loaded()) await this.#map.once('idle');
    return toCityFeatures(cities, this.#year).map(({ geometry }) => {
      const { x, y } = this.#map.project(geometry.coordinates);
      return [x, y];
    });
  }

  async #addDisputes(): Promise<void> {
    const { tilesUrl, manifest, onDisputes } = this.#options;
    const disputes = await fetchDisputes(tilesUrl, manifest);
    if (this.#removed) return;
    this.#map.addSource('disputes', { type: 'geojson', data: { ...disputes, features: [] } });
    // Under the relief, like the territories.
    this.#map.addLayer(
      {
        id: 'disputes',
        type: 'fill',
        source: 'disputes',
        paint: { 'fill-pattern': 'disputed' },
      },
      TERRITORIES_END,
    );
    this.#map.addLayer(
      {
        id: 'disputes-border',
        type: 'line',
        source: 'disputes',
        paint: { 'line-color': themed('ink'), 'line-width': 1.2, 'line-dasharray': [3, 2] },
      },
      TERRITORIES_END,
    );
    this.#disputes = disputes;
    this.#showDisputes();
    onDisputes?.(disputes.features.map(({ properties }) => properties));
  }

  #showDisputes(): void {
    if (!this.#disputes) return;
    const features = this.#disputes.features.filter(
      ({ properties: { from, to } }) => from <= this.#year && to >= this.#year,
    );
    const shown = features.map(({ id }) => id).join();
    if (shown === this.#disputesShown) return;
    this.#disputesShown = shown;
    this.#setBusy(true);
    this.#map.getSource<GeoJSONSource>('disputes')?.setData({ ...this.#disputes, features });
  }

  async #addPlaceNames(kind: PlaceNameKind): Promise<void> {
    const { tilesUrl, manifest, onPlaceNames } = this.#options;
    const placeNames = await fetchPlaceNames(tilesUrl, manifest, kind);
    if (this.#removed) return;
    this.#map.addSource(kind, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    // Without a dot, because the point is approximate. The names of the states choose their place
    // first, and these ones before the cities, because someone has asked for them.
    this.#map.addLayer(
      {
        id: kind,
        type: 'symbol',
        source: kind,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': themedFont('smallFont'),
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 12, 8, 18],
          'text-letter-spacing': kind === 'ethnonyms' ? 0.15 : 0.03,
          'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
          'text-radial-offset': 0.4,
          'text-max-width': 8,
          'text-padding': 3,
        },
        paint: {
          'text-color': themed(kind),
          'text-halo-color': themed('halo'),
          'text-halo-width': 1.4,
        },
      },
      'labels',
    );
    this.#placeNames.set(kind, placeNames);
    this.#showPlaceNames(kind);
    onPlaceNames?.(kind, placeNames);
  }

  #showPlaceNames(kind: PlaceNameKind): void {
    const all = this.#placeNames.get(kind);
    if (!all) return;
    const features = inYear(
      all.map((placeName, id) => ({ ...placeName, id })),
      this.#year,
    );
    const shown = features.map(({ id }) => id).join();
    if (shown === (this.#placeNamesShown.get(kind) ?? '')) return;
    this.#placeNamesShown.set(kind, shown);
    this.#setBusy(true);
    this.#map.getSource<GeoJSONSource>(kind)?.setData({
      type: 'FeatureCollection',
      features: features.map(({ id, name, point }) => ({
        type: 'Feature',
        id,
        geometry: { type: 'Point', coordinates: point },
        properties: { name },
      })),
    });
  }

  /** Once for all their layers. */
  #addRoutes(): Promise<void> {
    this.#routesLoading ??= this.#loadRoutes().catch((error) => {
      this.#routesLoading = undefined;
      throw error;
    });
    return this.#routesLoading;
  }

  async #loadRoutes(): Promise<void> {
    const { tilesUrl, manifest, onRoutes } = this.#options;
    const routes = await fetchRoutes(tilesUrl, manifest);
    if (this.#removed) return;
    this.#map.addSource('routes', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    const layout = { 'line-join': 'round', 'line-cap': 'butt' } as const;
    /** Some times the width of the leg, and some pixels more. */
    const widthOf = (times: number, more = 0): ExpressionSpecification => {
      const at = (zoomed: number): ExpressionSpecification => [
        '*',
        ['+', ['*', ['get', 'width'], times], more],
        zoomed,
      ];
      return ['interpolate', ['linear'], ['zoom'], 2, at(0.7), 8, at(1.8)];
    };
    // The one of its branch or its stage, only in the one that is open, or the one of its class.
    const colour = [
      'match',
      ['get', 'side'],
      ...SIDE_COLOURS,
      [
        'match',
        ['get', 'kind'],
        ...ROUTE_KINDS.flatMap((kind) => [kind, themed(kind)]),
        themed('ink'),
      ],
    ] as unknown as ExpressionSpecification;
    const seen = (opacity: number | ExpressionSpecification): ExpressionSpecification => [
      '*',
      opacity,
      ['case', ['get', 'behind'], BEHIND, 1],
    ];
    const isVague: ExpressionSpecification = ['get', 'vague'];
    const overWater: ExpressionSpecification = ['get', 'water'];
    // Over the relief and the sea, which some routes cross, and under the cities.
    const line = (
      id: string,
      filter: ExpressionSpecification,
      paint: NonNullable<LineLayerSpecification['paint']>,
    ) =>
      this.#map.addLayer(
        {
          ...{ id, type: 'line', source: 'routes', layout, paint },
          filter: ['all', ['==', ['geometry-type'], 'LineString'], filter],
        },
        UNDER_PLACES,
      );
    line('routes-casing', ['!', isVague], {
      ...{ 'line-color': themed('paper'), 'line-width': widthOf(1, 2.4) },
      'line-opacity': seen(0.8),
    });
    // What nobody knows exactly is blurred, like the borders.
    line('routes-blur', isVague, {
      ...{ 'line-color': colour, 'line-width': widthOf(1.4, 5) },
      'line-opacity': seen(0.45),
      'line-blur': widthOf(0.7, 2.5),
    });
    for (const [id, filter, dashes] of [
      ['routes-land', ['!', overWater], undefined],
      ['routes-water', overWater, [3, 1.5]],
    ] as [string, ExpressionSpecification, number[] | undefined][]) {
      line(id, filter, {
        ...{ 'line-color': colour, 'line-width': widthOf(1) },
        'line-opacity': seen(['case', isVague, 0.75, 1]),
        ...(dashes && { 'line-dasharray': dashes }),
      });
    }
    this.#map.addLayer(
      {
        id: 'routes-heads',
        type: 'symbol',
        source: 'routes',
        filter: ['==', ['geometry-type'], 'Point'],
        layout: {
          'icon-image': [
            'case',
            ['>', ['get', 'side'], 0],
            ['concat', 'arrow-', ['get', 'side']],
            ['concat', 'head-', ['get', 'kind']],
          ],
          'icon-rotate': ['get', 'bearing'],
          'icon-rotation-alignment': 'map',
          'icon-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            2,
            ['+', 0.3, ['*', ['get', 'width'], 0.08]],
            8,
            ['+', 0.6, ['*', ['get', 'width'], 0.18]],
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': seen(1) },
      },
      UNDER_PLACES,
    );
    this.#map.addLayer(
      {
        id: 'routes-marks',
        type: 'symbol',
        source: 'routes',
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['get', 'marked']],
        layout: {
          'symbol-placement': 'line-center',
          'icon-image': ['concat', 'route-', ['get', 'kind']],
          'icon-rotation-alignment': 'viewport',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.9, 8, 1.3],
          // One for each route, which has to be told from the others without the colour.
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': seen(1) },
      },
      UNDER_PLACES,
    );
    this.#map.addLayer(
      {
        id: 'routes-names',
        type: 'symbol',
        source: 'routes',
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['get', 'name'],
          'text-font': themedFont('smallFont'),
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 8, 16],
          // Clear of the mark.
          'text-offset': [0, -1.5],
          'text-padding': 3,
        },
        paint: {
          'text-color': colour,
          'text-halo-color': themed('halo'),
          'text-halo-width': 1.4,
          'text-opacity': seen(1),
        },
      },
      UNDER_PLACES,
    );
    this.#addStops();
    this.#routes = routes;
    this.#showRoutes();
    onRoutes?.(routes);
  }

  /** Only of the route that is open. */
  #addStops(): void {
    this.#map.addSource('route-stops', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    this.#map.addLayer(
      {
        id: 'route-stops',
        type: 'circle',
        source: 'route-stops',
        paint: {
          'circle-color': themed('paper'),
          'circle-stroke-color': themed('ink'),
          // Where it starts and where it ends stand out from what is in the middle.
          'circle-radius': ['case', ['get', 'isEnd'], 6, 4],
          'circle-stroke-width': ['case', ['get', 'isEnd'], 3, 2],
        },
      },
      'labels',
    );
    this.#map.addLayer(
      {
        id: 'route-stops-names',
        type: 'symbol',
        source: 'route-stops',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': themedFont('smallFont'),
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 12, 8, 16],
          'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
          'text-radial-offset': 0.8,
          'text-justify': 'auto',
          'text-padding': 2,
        },
        paint: {
          'text-color': themed('ink'),
          'text-halo-color': themed('halo'),
          'text-halo-width': 1.4,
        },
      },
      // Before the ones of the cities, which it can be one of.
    );
  }

  /** Tells apart the parts of a route, with its stops, and leaves the others behind it. */
  openRoute(slug: string | undefined): void {
    if (slug === this.#openRoute || this.#removed) return;
    this.#openRoute = slug;
    this.#showRoutes();
    const route = this.#routes?.find((one) => one.slug === slug);
    const all = route ? wholeOf(route, this.#routes ?? []).stops : [];
    // The same place can be where it starts and where it ends.
    const stops = new Map(all.toReversed().map((stop) => [stop.point.join(), stop])).values();
    this.#map.getSource<GeoJSONSource>('route-stops')?.setData({
      type: 'FeatureCollection',
      features: [...stops].map(({ name, role, point }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: point },
        properties: { name, isEnd: role !== 'stop' },
      })),
    });
  }

  #showRoutes(): void {
    if (!this.#routes) return;
    const isOn = (kind: RouteKind) => !this.#hidden.has(layerOfRoute(kind));
    const march = this.#march?.isRoute ? this.#march : null;
    const open = this.#routes.findIndex(({ slug }) => slug === this.#openRoute);
    const openRoute = this.#routes[open];
    /** With parts, each one has its colour. Without them, its branches or its stages do. */
    const parts = openRoute ? coloursOf(openRoute, this.#routes) : new Map<string, number>();
    const groups = openRoute && !parts.size ? groupsOf(openRoute) : null;
    const isOpen = (slug: string) => slug === openRoute?.slug || parts.has(slug);
    const legs = this.#routes.flatMap(({ slug, name, kind, otherKinds, legs }, route) => {
      if (![kind, ...otherKinds].some(isOn) && !isOpen(slug)) return [];
      return legs.flatMap((leg, i) => {
        const isPlayed = isOpen(slug) && leg.trip !== null;
        const part =
          march && isPlayed && leg.trip
            ? doneBy(leg.trip, march.day)
            : Number(leg.from <= this.#year && this.#year <= leg.to);
        const way = leg.direction === 'backward' && leg.trip ? leg.line.toReversed() : leg.line;
        const line = part < 1 ? advance(way, part)?.line : way;
        if (!line) return [];
        const group = route === open && groups ? leg[groups.by] : null;
        const place = parts.get(slug) ?? (group ? (groups?.names.indexOf(group) ?? -1) + 1 : 0);
        return [
          {
            ...{ ...leg, line, part, name, kind, route, key: `${route}.${i}` },
            behind: openRoute !== undefined && !isOpen(slug),
            // A journey goes one way, which is the one of its line.
            direction: leg.trip ? ('forward' as const) : leg.direction,
            side: place && ((place - 1) % MAX_SIDES) + 1,
          },
        ];
      });
    });
    const shown = `${open} ${legs.map(({ key, part }) => `${key}.${part}`).join()}`;
    if (shown === this.#routesShown) return;
    this.#routesShown = shown;
    this.#setBusy(true);
    const marked = longestOfEach(legs);
    this.#map.getSource<GeoJSONSource>('routes')?.setData({
      type: 'FeatureCollection',
      features: legs.flatMap(({ line, name, kind, route, key, side, behind, ...leg }) => {
        const properties = {
          ...{ name, kind, route, side, behind, width: LEG_WIDTHS[leg.importance] ?? 2.2 },
          marked: marked.has(key),
          vague: leg.certainty !== 'known',
          // A river is itself, and nobody crosses the land along it.
          water: kind !== 'river' && isWater(leg.medium),
        };
        return [
          {
            type: 'Feature' as const,
            geometry: { type: 'LineString' as const, coordinates: line },
            properties,
          },
          ...headsOf(line, leg.direction).map(({ point, bearing }) => ({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: point },
            properties: { ...properties, bearing },
          })),
        ];
      }),
    });
  }

  async #addEvents(): Promise<void> {
    const { tilesUrl, manifest, onEvents } = this.#options;
    const [events, wars, campaigns] = await Promise.all([
      fetchEvents(tilesUrl, manifest),
      fetchWars(tilesUrl, manifest),
      fetchCampaigns(tilesUrl, manifest),
    ]);
    if (this.#removed) return;
    this.#map.addSource('events', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    this.#map.addLayer(
      {
        id: 'events',
        type: 'symbol',
        source: 'events',
        layout: {
          'icon-image': ['get', 'kind'],
          'icon-anchor': 'bottom',
          // A few in a year, and each one has to be seen, although its name does not fit.
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'text-field': ['get', 'name'],
          'text-font': themedFont('smallFont'),
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 12, 8, 16],
          'text-anchor': 'top',
          'text-offset': [0, 0.3],
          'text-max-width': 10,
          'text-optional': true,
          'text-padding': 3,
        },
        paint: {
          'text-color': themed('event'),
          'text-halo-color': themed('halo'),
          'text-halo-width': 1.4,
        },
      },
      'labels',
    );
    this.#addCampaigns();
    this.#events = events;
    this.#eventDays = events.map((event) => daysOf(event)[0]);
    this.#campaigns = campaigns;
    this.#showEvents();
    this.#showCampaigns();
    onEvents?.(events, wars, campaigns);
  }

  #showEvents(): void {
    if (!this.#events) return;
    const all = this.#events.map((event, id) => ({ ...event, id }));
    // A route plays with nothing else.
    const march = this.#march?.isRoute ? null : this.#march;
    // The ones that have already happened stay until it ends.
    const features = march
      ? all.filter(
          ({ slug, id }) => march.events.has(slug) && (this.#eventDays[id] ?? 0) <= march.day,
        )
      : inYear(all, this.#year);
    const shown = features.map(({ id }) => id).join();
    if (shown === this.#eventsShown) return;
    this.#eventsShown = shown;
    this.#setBusy(true);
    this.#map.getSource<GeoJSONSource>('events')?.setData({
      type: 'FeatureCollection',
      features: features.map(({ id, name, kind, point }) => ({
        type: 'Feature',
        id,
        geometry: { type: 'Point', coordinates: point },
        properties: { name, kind },
      })),
    });
  }

  #addCampaigns(): void {
    this.#map.addSource('campaigns', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    const layout = { 'line-join': 'round', 'line-cap': 'round' } as const;
    // Wide enough to be seen over a state with the colour of the same side.
    for (const [id, colour, width] of [
      ['campaigns-casing', themed('paper'), 3.6],
      ['campaigns', wayColour, 2],
      ['campaigns-water', wayColour, 2],
    ] as const) {
      const overWater: ExpressionSpecification = ['get', 'water'];
      const isDashed = id === 'campaigns-water';
      this.#map.addLayer(
        {
          ...{ id, type: 'line', source: 'campaigns' },
          layout: isDashed ? { ...layout, 'line-cap': 'butt' } : layout,
          filter: [
            'all',
            ['==', ['geometry-type'], 'LineString'],
            isDashed ? overWater : id === 'campaigns' ? ['!', overWater] : true,
          ],
          paint: {
            'line-color': colour,
            ...(isDashed && { 'line-dasharray': [3, 1.5] }),
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, width, 8, width * 2.5],
          },
        },
        UNDER_PLACES,
      );
    }
    this.#map.addLayer(
      {
        id: 'campaigns-heads',
        type: 'symbol',
        source: 'campaigns',
        filter: ['==', ['geometry-type'], 'Point'],
        layout: {
          'icon-image': ['concat', 'arrow-', ['get', 'side']],
          'icon-rotate': ['get', 'bearing'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.6, 8, 1.2],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      UNDER_PLACES,
    );
  }

  /** What each army has done: all of the movements of the year or, while it plays, until its day. */
  #showCampaigns(): void {
    if (!this.#map.getSource('campaigns')) return;
    const day = this.#march?.isRoute ? undefined : this.#march?.day;
    const ways = this.#campaigns.flatMap(({ slug, movements }, campaign) => {
      const side = this.#ways.get(slug);
      if (side === undefined) return [];
      return movements.flatMap((movement, i) => {
        const { departed, arrived } = movement;
        const isInYear = departed.year <= this.#year && this.#year <= arrived.year;
        const part = day === undefined ? Number(isInYear) : doneBy(movement, day);
        return part > 0 ? [{ campaign, side, part, movement, key: `${slug}.${i}` }] : [];
      });
    });
    const shown = ways.map(({ key, side, part }) => `${key}.${side}.${part}`).join();
    if (shown === this.#campaignsShown) return;
    this.#campaignsShown = shown;
    this.#setBusy(true);
    this.#map.getSource<GeoJSONSource>('campaigns')?.setData({
      type: 'FeatureCollection',
      features: ways.flatMap(({ campaign, side, part, movement }) => {
        const way = advance(movement.line, part);
        if (!way) return [];
        const properties = {
          ...{ campaign, side, bearing: way.bearing },
          water: isWater(movement.medium),
        };
        return [
          { type: 'LineString' as const, coordinates: way.line },
          { type: 'Point' as const, coordinates: way.line.at(-1) ?? [] },
        ].map((geometry) => ({ type: 'Feature' as const, geometry, properties }));
      }),
    });
  }

  /** Which campaigns are drawn in their years, by their address, and the side of each one. */
  showWays(ways: ReadonlyMap<string, number>): void {
    this.#ways = ways;
    this.#showCampaigns();
  }

  /** Shows what had happened until a day, or the whole year again with null. */
  goToDay(march: Shown | null): void {
    if (this.#removed) return;
    this.#march = march;
    this.#showRoutes();
    this.#showEvents();
    this.#showCampaigns();
  }

  /** Moves the map to see all of these points. */
  focusPoints(points: readonly City['point'][], left = 0): void {
    const bounds = new LngLatBounds();
    for (const point of points) bounds.extend(point);
    if (bounds.isEmpty()) return;
    const [west, south, east, north] = bounds.toArray().flat() as [number, number, number, number];
    this.frame([west, south, east, north], left, 5);
  }

  /**
   * Moves the map to see the legs that it has in this year, or all the way of a journey. `left` is
   * how much is covered on that side.
   */
  focusRoute({ legs, journey }: Route, left = 0): void {
    const bounds = new LngLatBounds();
    for (const { line } of journey ? legs : inYear(legs, this.#year)) {
      for (const point of line) bounds.extend(point);
    }
    if (bounds.isEmpty()) return;
    this.#map.fitBounds(bounds, this.#roomFor(left, MAX_ZOOM - 1));
  }

  focusDispute({ slug }: Dispute): void {
    const dispute = this.#disputes?.features.find(({ properties }) => properties.slug === slug);
    if (!dispute) return;
    const bounds = new LngLatBounds();
    for (const [ring] of dispute.geometry.coordinates) {
      for (const point of ring ?? []) bounds.extend(point);
    }
    this.#map.fitBounds(bounds, { padding: 80, maxZoom: MAX_ZOOM - 1 });
  }

  /** Most years have the same cities as the one before, and then there is nothing to do. */
  async #showPlaces(kind: PlaceKind): Promise<void> {
    const cities = await this.#places.get(kind)?.catch(() => undefined);
    if (!cities || this.#removed || this.#hidden.has(kind)) return;
    const features = toCityFeatures(cities, this.#year);
    const shown = features.map(({ id, properties }) => `${id}${properties.capital}`).join();
    if (shown === (this.#placesShown.get(kind) ?? '')) return;
    this.#placesShown.set(kind, shown);
    this.#setBusy(true);
    this.#map.getSource<GeoJSONSource>(kind)?.setData({ type: 'FeatureCollection', features });
  }

  /** With the name of that year. Nothing if it did not exist. */
  async findCity(slug: string, year: number, kind: PlaceKind): Promise<City | undefined> {
    return citiesInYear(await this.#loadPlaces(kind), year).find((city) => city.slug === slug);
  }

  focusPoint({ point }: Pick<City, 'point'>): void {
    this.#map.easeTo({ center: point, zoom: Math.max(6, this.#map.getZoom()) });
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
            'fill-color': shownColour,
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
              'line-color': borderColour,
              // An approximate border is a wide smudge, because it could be anywhere in it.
              'line-width': [
                ...['interpolate', ['linear'], ['zoom']],
                ...[0, whenLit<Value>(2.2, whenExact(width * 0.4, width * 0.8))],
                ...[6, whenLit<Value>(5, whenExact(width * 2, width * 6))],
              ] as unknown as ExpressionSpecification,
              'line-blur': [
                ...['interpolate', ['linear'], ['zoom']],
                ...[0, whenLit<Value>(whenExact(0, 0.4), whenExact(0, width * 0.4))],
                ...[6, whenLit<Value>(whenExact(0, 2), whenExact(0, width * 5))],
              ] as unknown as ExpressionSpecification,
              'line-opacity': whenOn(opacity),
            },
          },
          TERRITORIES_END,
        );
      }
    }
    return { territories, on: new Map() };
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
    const next = new Map(territories.map((one) => [one.id, this.#lookOf(one)]));
    const composed = new Set(epoch.territories.filter((x) => x.composed).map(({ id }) => id));
    const set = (id: number, on: boolean, look: Look) =>
      this.#map.setFeatureState(
        { source, sourceLayer: composed.has(id) ? 'realms' : 'territories', id },
        { on, dim: look === DIM, side: Math.max(look, 0), lit: on && this.#isLit(id, epoch) },
      );
    for (const id of epoch.on.keys()) if (!next.has(id)) set(id, false, 0);
    for (const [id, look] of next) if (epoch.on.get(id) !== look) set(id, true, look);
    epoch.on = next;
  }
}

/** What the map draws that is not a letter, a line or a colour. */
/** The keys of the longest leg of each route. */
function longestOfEach(legs: readonly { line: Leg['line']; route: number; key: string }[]) {
  const best = new Map<number, { key: string; length: number }>();
  for (const { line, route, key } of legs) {
    const length = lengthOf(line);
    if (length > (best.get(route)?.length ?? -1)) best.set(route, { key, length });
  }
  return new Set([...best.values()].map(({ key }) => key));
}

function images(theme: Theme): [id: string, image: ImageData][] {
  const colours = PALETTES[theme];
  return [
    ['disputed', stripes(colours)],
    ['city', cityIcon(3, false, colours)],
    ['site', siteIcon(colours)],
    ['capital', cityIcon(4.5, true, colours)],
    ...EVENT_KINDS.map((kind): [string, ImageData] => [kind, eventIcon(kind, theme)]),
    ...Array.from({ length: MAX_SIDES + 1 }, (_, side): [string, ImageData] => [
      `arrow-${side}`,
      arrowIcon(armyColour(side, theme), theme),
    ]),
    ...ROUTE_KINDS.flatMap((kind): [string, ImageData][] => [
      [`route-${kind}`, routeIcon(kind, theme)],
      [`head-${kind}`, arrowIcon(colours[kind], theme)],
    ]),
  ];
}
interface Inks {
  ink: string;
  paper: string;
}

/** Diagonal lines, which leave the colours below in sight. A square that repeats without seams. */
function stripes({ ink, paper }: Inks): ImageData {
  const size = 16;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  for (const [colour, width, shift] of [
    [paper, 3, 2.5],
    [ink, 2.5, 0],
  ] as const) {
    context.strokeStyle = colour;
    context.lineWidth = width;
    for (const x of [-size, 0, size, 2 * size]) {
      context.beginPath();
      context.moveTo(x + shift - 2, size + 2);
      context.lineTo(x + shift + size + 2, -2);
      context.stroke();
    }
  }
  return context.getImageData(0, 0, size, size);
}

/** A mound, which nobody takes for a city. Drawn at twice its size. */
function siteIcon({ ink, paper }: Inks): ImageData {
  const size = 20;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  const mound = new Path2D('M10 3 L18 16 H2 Z');
  context.lineJoin = 'round';
  context.lineWidth = 3;
  context.strokeStyle = paper;
  context.stroke(mound);
  context.fillStyle = ink;
  context.fill(mound);
  return context.getImageData(0, 0, size, size);
}

/** A dot with a ring, or two rings for a capital. Drawn at twice its size. */
function cityIcon(radius: number, capital: boolean, { ink, paper }: Inks): ImageData {
  const size = Math.ceil(radius * 4) + 4;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  const circle = (r: number, colour: string) => {
    context.beginPath();
    context.arc(size / 2, size / 2, r * 2, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
  };
  circle(radius, ink);
  circle(radius - 1, paper);
  if (capital) circle(radius - 2.2, ink);
  return context.getImageData(0, 0, size, size);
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
