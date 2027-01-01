import { queries } from '@histograph/contracts';
import type { Dating } from '@histograph/domain';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LAYERS,
  type Layer,
  layerOfRoute,
  OFF_AT_FIRST,
  readHidden,
  readYear,
  writeHidden,
  writeYear,
} from './address.ts';
import { ask } from './api.ts';
import './atlas.css';
import { CampaignCard } from './campaign-card.tsx';
import {
  type Campaign,
  type City,
  type Dispute,
  fetchManifest,
  type HistoricalEvent,
  inYear,
  type Manifest,
  type PlaceKind,
  type PlaceName,
  type PlaceNameKind,
  type Relief,
  type Route,
  type Territory,
  type War,
} from './data.ts';
import { DisputeCard } from './dispute-card.tsx';
import { Dock } from './dock.tsx';
import { EventCard } from './event-card.tsx';
import { changeFrom, Evolution, type Period } from './evolution.ts';
import type { HistoryMap } from './history-map.ts';
import { CLOSE, Icon, TARGET } from './icons.tsx';
import {
  campaignsOf,
  eventsOf,
  type March,
  marchOf,
  marchOfRoute,
  sideOf,
  wholeOf,
} from './march.ts';
import { MarchBar } from './march-bar.tsx';
import { PlaceNameCard } from './place-name-card.tsx';
import { RouteCard } from './route-card.tsx';
import type { Extent } from './ruler.tsx';
import { StateSearch } from './state-search.tsx';
import { formatArea, formatDating, formatPeriod, t } from './text.ts';
import { readTheme, useTheme } from './theme.ts';
import { Timeline } from './timeline.ts';
import { TimelineBar } from './timeline-bar.tsx';
import { sidesIn, WarCard } from './war-card.tsx';

interface Loaded {
  manifest: Manifest;
  timeline: Timeline;
}

/** Where the map starts when the address does not say it. */
const START_YEAR = 117;
/** Before this year the sources only know a few states. */
const SCARCE_DATA_UNTIL = -999;

/** Only for those who open one: it is not needed to draw the map. */
import { Welcome } from './welcome.tsx';

const StateCard = lazy(() => import('./state-card.tsx'));
const CityCard = lazy(() => import('./city-card.tsx'));
const loadEngine = () => import('./engines.ts');
// The map is most of the code, so the browser asks for it before the page comes to life.
if (typeof window !== 'undefined') loadEngine().catch(() => undefined);

/** Playing goes through all of history in two and a half minutes. */
const EPOCHS_PER_SECOND = 0.25;

const isRouteOn = ({ kind, otherKinds }: Route, hidden: readonly Layer[]) =>
  [kind, ...otherKinds].some((one) => !hidden.includes(layerOfRoute(one)));
/** The ones that took part in it then, with their own colours. */
const statesIn = ({ states }: Route, year: number) =>
  new Map(inYear(states, year).flatMap(({ slug }) => (slug ? [[slug, 0] as const] : [])));

export function Atlas({
  tilesUrl,
  apiUrl,
  welcome = false,
  children,
}: {
  tilesUrl: string;
  apiUrl: string;
  /** Whether the page can have a welcome. */
  welcome?: boolean;
  /** The name of the site, which goes with the search. */
  children?: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const map = useRef<HistoryMap | null>(null);
  const [loaded, setLoaded] = useState<Loaded>();
  const [relief, setRelief] = useState<Relief>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [year, setYear] = useState(START_YEAR);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  /** What the state that is open covered in each year. */
  const [extents, setExtents] = useState<{ slug: string; all: Extent[] }>();
  /** The state whose history plays, instead of all of it. */
  const [evolution, setEvolution] = useState<{ slug: string; path: Evolution }>();
  /** Whether the card of a state shows all that is known. */
  const [extended, setExtended] = useState(false);
  /** Whether the map goes after its borders. It stops when someone moves it. */
  const [following, setFollowing] = useState(false);
  const [hidden, setHidden] = useState<readonly Layer[]>(OFF_AT_FIRST);
  const [territories, setTerritories] = useState<Territory[]>();
  /** Null when the place that was pressed is empty. */
  const [selected, setSelected] = useState<Territory | null>();

  const [city, setCity] = useState<City>();
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [dispute, setDispute] = useState<Dispute>();
  const [placeNames, setPlaceNames] = useState<Record<PlaceNameKind, PlaceName[]>>({
    toponyms: [],
    ethnonyms: [],
  });
  const [placeName, setPlaceName] = useState<{ kind: PlaceNameKind; slug: string }>();
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeSlug, setRouteSlug] = useState<string>();
  const [events, setEvents] = useState<HistoricalEvent[]>([]);
  const [eventSlug, setEventSlug] = useState<string>();
  const [wars, setWars] = useState<War[]>([]);
  const [warSlug, setWarSlug] = useState<string>();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignSlug, setCampaignSlug] = useState<string>();
  /** Only one card is open. */
  const closeCards = useCallback(() => {
    setSelected(undefined);
    setCity(undefined);
    setDispute(undefined);
    setPlaceName(undefined);
    setRouteSlug(undefined);
    setEventSlug(undefined);
    setWarSlug(undefined);
    setCampaignSlug(undefined);
  }, []);
  const selectState = useCallback(
    (territory: Territory | null | undefined) => {
      closeCards();
      setSelected(territory);
    },
    [closeCards],
  );
  const selectCity = useCallback(
    (found: City | undefined) => {
      closeCards();
      setCity(found);
    },
    [closeCards],
  );
  const selectDispute = useCallback(
    (found: Dispute) => {
      closeCards();
      setDispute(found);
    },
    [closeCards],
  );
  const selectPlaceName = useCallback(
    (kind: PlaceNameKind, { slug }: PlaceName) => {
      closeCards();
      setPlaceName({ kind, slug });
    },
    [closeCards],
  );
  const selectRoute = useCallback(
    ({ slug }: Route) => {
      closeCards();
      setRouteSlug(slug);
    },
    [closeCards],
  );

  const selectEvent = useCallback(
    ({ slug }: HistoricalEvent) => {
      closeCards();
      setEventSlug(slug);
    },
    [closeCards],
  );

  const selectCampaign = useCallback(
    ({ slug }: Campaign) => {
      closeCards();
      setCampaignSlug(slug);
    },
    [closeCards],
  );

  /** The state to look at once its year is on the map. */
  const target = useRef<{ slug: string; otherwise?: number; still?: boolean } | null>(null);
  /** Returns whether someone was on the way to a state. */
  const arrive = useCallback(
    (shown: Territory[]): boolean => {
      if (!target.current) return false;
      const { slug, otherwise, still } = target.current;
      target.current = null;
      const territory = shown.find((candidate) => candidate.slug === slug);
      if (territory) {
        selectState(territory);
        if (!still) map.current?.focus(territory);
      } else if (otherwise !== undefined) {
        // It existed before and after this year, but not in it.
        target.current = { slug };
        setYear(otherwise);
      }
      return Boolean(territory) || otherwise !== undefined;
    },
    [selectState],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const engine = loadEngine();
      // Without a manifest nobody waits for the engine, and its failure would go unhandled.
      engine.catch(() => undefined);
      const manifest = await fetchManifest(tilesUrl);
      if (cancelled) return;
      const timeline = new Timeline(manifest.epochs);
      // The timeline works while the map arrives.
      setYear(timeline.clamp(readYear(location.search) ?? START_YEAR));
      setLoaded({ manifest, timeline });
      const off = readHidden(location.search);
      setHidden(off);

      const { HistoryMap } = await engine;
      if (cancelled || !container.current) return;
      const created = await HistoryMap.create({
        container: container.current,
        tilesUrl,
        manifest,
        timeline,
        onSelect: (territory) => selectState(territory ?? null),
        onSelectCity: selectCity,
        onSelectDispute: selectDispute,
        onSelectPlaceName: selectPlaceName,
        onSelectRoute: selectRoute,
        onSelectEvent: selectEvent,
        onDisputes: setDisputes,
        onRoutes: setRoutes,
        onSelectCampaign: selectCampaign,
        onEvents: (all, allWars, allCampaigns) => {
          setEvents(all);
          setWars(allWars);
          setCampaigns(allCampaigns);
        },
        onPlaceNames: (kind, all) => setPlaceNames((current) => ({ ...current, [kind]: all })),
        onRelief: setRelief,
        hidden: off,
        theme: readTheme(),
        zoomButtons: false,
        onRelease: () => setFollowing(false),
      });
      if (cancelled) return created.remove();
      created.cover(bottom.current?.offsetHeight ?? 0);
      map.current = created;
      setReady(true);
    })().catch((error) => {
      console.error(error);
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      setLoaded(undefined);
      setReady(false);
    };
  }, [
    tilesUrl,
    attempt,
    selectState,
    selectCity,
    selectDispute,
    selectPlaceName,
    selectRoute,
    selectEvent,
    selectCampaign,
  ]);

  // The timeline is over the map, and its height depends on the screen.
  useEffect(() => {
    const bar = bottom.current;
    if (!ready || !bar) return;
    const observer = new ResizeObserver(() => map.current?.cover(bar.offsetHeight));
    observer.observe(bar);
    return () => observer.disconnect();
  }, [ready]);

  const openState = selected?.cardSlug;
  useEffect(() => {
    if (!openState) return setExtents(undefined);
    const controller = new AbortController();
    ask(apiUrl, queries.StateCard, { slug: openState }, controller.signal).then(
      ({ entity }) => setExtents({ slug: openState, all: entity?.territories ?? [] }),
      // Its card already says that the API does not answer.
      (error) => !controller.signal.aborted && console.warn(error),
    );
    return () => controller.abort();
  }, [apiUrl, openState]);
  const ownExtents = extents?.slug === openState ? extents?.all : undefined;

  const theme = useTheme();
  useEffect(() => {
    if (ready) map.current?.setTheme(theme);
  }, [ready, theme]);

  useEffect(() => {
    if (!ready) return;
    map.current?.show(year).then(
      (shown) => {
        if (!shown) return;
        setTerritories(shown);
        if (arrive(shown)) return;
        // The panel follows a state while it exists, also when its borders change.
        setSelected((current) =>
          current ? shown.find(({ slug }) => slug === current.slug) : undefined,
        );
      },
      (error) => {
        console.error(error);
        setPlaying(false);
        setFailed(true);
      },
    );
    // Browsers limit how often the address can change.
    const timer = setTimeout(() => {
      history.replaceState(history.state, '', writeYear(location.search, year) + location.hash);
    }, 300);
    return () => clearTimeout(timer);
  }, [ready, year, arrive]);

  useEffect(() => {
    if (!loaded || !ready || !playing) return;
    const { timeline } = loaded;
    // The history of a state goes by seconds, and all of history by its place on the timeline.
    const path = evolution?.path;
    const [first, last] = path ? [path.first, path.last] : [timeline.first, timeline.last];
    const length = path ? path.seconds : loaded.manifest.epochs.length / EPOCHS_PER_SECOND;
    let frame = 0;
    let before = performance.now();
    let position: number | undefined;
    const advance = (now: number) => {
      // Capped, so that a tab that was hidden does not jump centuries.
      const seconds = Math.min(now - before, 250) / 1000;
      before = now;
      setYear((current) => {
        // Pressing play at the end starts again.
        if (position === undefined) {
          const start = current === last ? first : current;
          position = path ? path.secondsAt(start) : timeline.positionOf(start) * length;
        }
        return path ? path.yearAt(position) : timeline.yearAt(position / length);
      });
      if (position !== undefined) {
        position += seconds * speed;
        if (position >= length) {
          setYear(last);
          setPlaying(false);
          setEvolution(undefined);
          return;
        }
      }
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [loaded, ready, playing, evolution, speed]);

  /** What the panels cover of the map. On a narrow screen there is nowhere to move it to. */
  const coveredWidth = useCallback((_extended?: boolean) => {
    const covered = panels.current?.offsetWidth ?? 0;
    return covered < (container.current?.clientWidth ?? 0) / 2 ? covered : 0;
  }, []);

  // It ends when its card does, also because someone chooses something else.
  const evolving = evolution?.slug;
  const isOpen = selected?.slug === evolving || selected?.cardSlug === evolving;
  useEffect(() => {
    if (evolving && !isOpen) {
      setEvolution(undefined);
      setPlaying(false);
    }
  }, [evolving, isOpen]);

  useEffect(() => {
    if (!ready) return;
    // For whoever does not want things to move, all of its history is in view from the start.
    if (!evolving || !matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const controller = new AbortController();
    ask(apiUrl, queries.StateExtent, { slug: evolving }, controller.signal).then(
      ({ entity }) => {
        const [west, south, east, north] = entity?.extent ?? [];
        if (west === undefined || south === undefined) return;
        if (east === undefined || north === undefined) return;
        map.current?.frame([west, south, east, north], coveredWidth());
      },
      // It can be seen all the same from where the map is.
      (error) => !controller.signal.aborted && console.warn(error),
    );
    return () => controller.abort();
  }, [ready, evolving, apiUrl, coveredWidth]);
  useEffect(() => {
    if (!ready) return;
    // The card covers more of the map when it is extended.
    const left = coveredWidth(extended);
    map.current?.follow(evolving && following ? { left } : null);
  }, [ready, evolving, following, extended, coveredWidth]);

  // The sides of the war that is open, or of the one of the battle or the campaign that is.
  const showsWars = !hidden.includes('events');
  const seenWar = useMemo(() => {
    const seen =
      warSlug ??
      events.find(({ slug }) => slug === eventSlug)?.war ??
      campaigns.find(({ slug }) => slug === campaignSlug)?.war;
    return showsWars ? wars.find(({ slug }) => slug === seen) : undefined;
  }, [wars, events, campaigns, warSlug, eventSlug, campaignSlug, showsWars]);
  // The way of the campaign that is open, the ones of that war or, without any, all of them.
  useEffect(() => {
    if (!ready) return;
    const seen = campaignSlug
      ? campaigns.filter(({ slug }) => slug === campaignSlug)
      : seenWar
        ? campaignsOf(campaigns, wars, seenWar)
        : campaigns;
    map.current?.showWays(new Map(seen.map((one) => [one.slug, sideOf(one, wars, seenWar)])));
  }, [ready, campaigns, wars, campaignSlug, seenWar]);
  /** The route that is open. A river is only part of the land. */
  const seenRoute = useMemo(
    () =>
      routes.find(
        (route) => route.slug === routeSlug && route.kind !== 'river' && isRouteOn(route, hidden),
      ),
    [routes, routeSlug, hidden],
  );
  useEffect(() => {
    if (!ready) return;
    const sides = seenWar && inYear([seenWar], year).length ? sidesIn(seenWar, year) : null;
    // Without any of them on the map, everything would be dim.
    if (evolving) map.current?.highlight(new Map([[evolving, 0]]), true);
    else if (sides?.size) map.current?.highlight(sides);
    // The rest of the map goes behind a route, also when none of its states is there.
    else map.current?.highlight(seenRoute ? statesIn(seenRoute, year) : null);
  }, [ready, evolving, seenWar, seenRoute, year]);
  useEffect(() => {
    if (ready) map.current?.openRoute(seenRoute?.slug);
  }, [ready, seenRoute]);

  const evolve = (slug: string, periods: Period[] | null) => {
    setPlaying(false);
    setEvolution(undefined);
    if (!periods) return;
    const path = new Evolution(periods);
    // The one that is open can be its heart, which does not have all of its years.
    target.current = { slug, still: true };
    setYear(path.first);
    setEvolution({ slug, path });
    setFollowing(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    setPlaying(true);
  };

  const toggle = (layer: Layer, on: boolean) => {
    const next = LAYERS.filter((one) => (one === layer ? !on : hidden.includes(one)));
    setHidden(next);
    map.current?.toggle(layer, on);
    history.replaceState(history.state, '', writeHidden(location.search, next) + location.hash);
  };

  // The panel also follows a city, whose name can change.
  const citySlug = city?.slug;
  const cityKind = city?.kind;
  useEffect(() => {
    if (!citySlug || !cityKind) return;
    let cancelled = false;
    map.current?.findCity(citySlug, year, cityKind).then(
      (found) => !cancelled && setCity(found),
      (error) => console.error(error),
    );
    return () => {
      cancelled = true;
    };
  }, [citySlug, cityKind, year]);

  const goToCity = (slug: string, next: number, kind: PlaceKind = 'cities') => {
    setPlaying(false);
    if (hidden.includes(kind)) toggle(kind, true);
    target.current = null;
    setYear(next);
    map.current?.findCity(slug, next, kind).then(
      (found) => {
        if (!found) return;
        selectCity(found);
        map.current?.focusPoint(found);
      },
      (error) => console.error(error),
    );
  };

  const changeYear = useCallback((next: number) => {
    target.current = null;
    setPlaying(false);
    setYear(next);
  }, []);

  /** Goes to where the borders of the state that is open change or, without one, any border. */
  const jump = (direction: 1 | -1) => {
    if (ownExtents?.length) {
      return changeYear(
        loaded?.timeline.clamp(changeFrom(ownExtents, year, direction) ?? year) ?? year,
      );
    }
    map.current?.findChange(year, direction).then(
      // Someone could have moved meanwhile.
      (found) => found !== undefined && setYear((now) => (now === year ? found : now)),
      (error) => console.error(error),
    );
    setPlaying(false);
  };

  const showDay = ({ slug, events, isRoute }: March, day: number | null, next: number) => {
    map.current?.goToDay(day === null ? null : { day, slug, events, isRoute });
    if (day === null) return;
    target.current = null;
    setPlaying(false);
    setYear(loaded?.timeline.clamp(next) ?? next);
  };

  const go = (slug: string, next: number, otherwise?: number) => {
    setPlaying(false);
    target.current = otherwise === undefined ? { slug } : { slug, otherwise };
    if (next === year && territories) arrive(territories);
    else setYear(next);
  };

  if (failed) {
    return (
      <div className="atlas atlas-message">
        <div className="atlas-brand">{children}</div>
        <p role="alert">{t.failed}</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {t.retry}
        </button>
      </div>
    );
  }

  const currentDisputes = hidden.includes('disputes') ? [] : inYear(disputes, year);
  // The panel closes when the dispute ends, and before it starts.
  const openDispute = dispute && currentDisputes.find(({ slug }) => slug === dispute.slug);

  const currentPlaceNames = (['toponyms', 'ethnonyms'] as const).map((kind) => ({
    kind,
    placeNames: hidden.includes(kind) ? [] : inYear(placeNames[kind], year),
  }));
  const openPlaceName = currentPlaceNames
    .find(({ kind }) => kind === placeName?.kind)
    ?.placeNames.find(({ slug }) => slug === placeName?.slug);

  // A route without legs in this year is not on the map. A journey can stop for some years. The
  // ones of its parts count.
  const currentRoutes = inYear(routes, year).filter(
    (route) =>
      isRouteOn(route, hidden) &&
      (inYear(route.legs, year).length > 0 ||
        inYear(wholeOf(route, routes).legs, year).length > 0 ||
        (route.slug === routeSlug && wholeOf(route, routes).journey)),
  );
  const openRoute = currentRoutes.find(({ slug }) => slug === routeSlug);
  const wholeRoute = openRoute && wholeOf(openRoute, routes);
  const routeMarch = wholeRoute && marchOfRoute(wholeRoute);

  const currentEvents = hidden.includes('events') ? [] : inYear(events, year);
  const openEvent = currentEvents.find(({ slug }) => slug === eventSlug);
  const goToEvent = (event: HistoricalEvent) => {
    if (!currentEvents.includes(event))
      changeYear(loaded?.timeline.clamp(event.from) ?? event.from);
    selectEvent(event);
    map.current?.focusPoint(event);
  };
  const currentWars = hidden.includes('events') ? [] : inYear(wars, year);
  const openWar = currentWars.find(({ slug }) => slug === warSlug);
  const warCampaigns = openWar ? campaignsOf(campaigns, wars, openWar) : [];
  const warEvents = openWar ? eventsOf(events, wars, openWar, warCampaigns) : [];
  const wayOf = ({ movements }: Campaign) => movements.flatMap(({ line }) => line);
  const currentCampaigns = hidden.includes('events') ? [] : inYear(campaigns, year);
  const openCampaign = currentCampaigns.find(({ slug }) => slug === campaignSlug);
  const goToCampaign = (campaign: Campaign) => {
    if (!currentCampaigns.includes(campaign))
      changeYear(loaded?.timeline.clamp(campaign.from) ?? campaign.from);
    selectCampaign(campaign);
    map.current?.focusPoints(wayOf(campaign), coveredWidth());
  };
  const goToWar = (war: War) => {
    if (!currentWars.includes(war)) changeYear(loaded?.timeline.clamp(war.from) ?? war.from);
    closeCards();
    setWarSlug(war.slug);
    const own = campaignsOf(campaigns, wars, war);
    map.current?.focusPoints(
      [...eventsOf(events, wars, war, own).map(({ point }) => point), ...own.flatMap(wayOf)],
      coveredWidth(),
    );
  };

  const goToWarOf = (slug: string) => {
    const war = wars.find((one) => one.slug === slug);
    if (war) goToWar(war);
  };
  /** Also to one of another time, or whose layer is off. */
  const goToRoute = (route: Route) => {
    const whole = wholeOf(route, routes);
    if (!isRouteOn(route, hidden)) toggle(layerOfRoute(route.kind), true);
    if (!inYear(whole.legs, year).length) {
      const first = Math.min(...whole.legs.map(({ from }) => from), route.to);
      changeYear(loaded?.timeline.clamp(first) ?? first);
    }
    selectRoute(route);
    map.current?.focusRoute(whole, coveredWidth());
  };

  const notice = !territories
    ? undefined
    : territories.length === 0
      ? t.noData
      : year <= SCARCE_DATA_UNTIL
        ? t.scarceData
        : undefined;

  return (
    <div className="atlas">
      {welcome && <Welcome brand={children} map={ready ? map.current : null} year={START_YEAR} />}
      <div className="atlas-map" ref={container} />
      <div className="atlas-stage">
        {!ready && (
          <p className="atlas-loading" role="status">
            {t.loading}
          </p>
        )}
        <div className="atlas-panels" ref={panels}>
          <StateSearch
            brand={children}
            apiUrl={apiUrl}
            onChoose={({ kind, slug, firstYear, lastYear, largest }) => {
              if (kind === 'CITY' || kind === 'SITE') {
                const [first, last] = [firstYear ?? year, lastYear ?? year];
                const then = Math.min(Math.max(year, first), last);
                return goToCity(slug, then, kind === 'SITE' ? 'sites' : 'cities');
              }
              const peak = largest?.from ?? year;
              // Stays in this year if the state existed, or goes to its best moment.
              const alive = (firstYear ?? peak) <= year && (lastYear ?? peak) >= year;
              go(slug, alive ? year : peak, peak);
            }}
          />
          <div aria-live="polite">
            {notice && <p className="atlas-panel atlas-notice">{notice}</p>}
            {/* The card itself is too long to be read out whenever something changes in it. */}
            <p className="atlas-hidden">
              {city?.name ??
                openDispute?.name ??
                openPlaceName?.name ??
                openRoute?.name ??
                openEvent?.name ??
                openWar?.name ??
                openCampaign?.name ??
                selected?.name ??
                (selected === null && t.nothingHere)}
            </p>
          </div>
          {city && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setCity(undefined)} />
              <h2>{city.name}</h2>
              <p>{city.kind === 'sites' ? t.site : t.city}</p>
              <Suspense fallback={<p>{t.cardLoading}</p>}>
                <CityCard
                  apiUrl={apiUrl}
                  slug={city.slug}
                  year={year}
                  onGo={go}
                  onGoToCity={(slug, kind) => goToCity(slug, year, kind)}
                />
              </Suspense>
            </section>
          )}
          {openDispute && territories && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setDispute(undefined)} />
              <DisputeCard
                dispute={openDispute}
                year={year}
                states={territories}
                lastYear={loaded?.timeline.last ?? year}
                onGo={go}
              />
            </section>
          )}
          {placeName && openPlaceName && territories && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setPlaceName(undefined)} />
              <PlaceNameCard
                kind={placeName.kind}
                placeName={openPlaceName}
                year={year}
                states={territories}
                onGo={go}
                onGoToCity={(slug) => goToCity(slug, year)}
              />
            </section>
          )}
          {openRoute && wholeRoute && territories && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setRouteSlug(undefined)} />
              <RouteCard
                route={openRoute}
                whole={wholeRoute}
                routes={routes}
                year={year}
                states={territories}
                onGo={go}
                onGoToPlace={({ slug, isSite, date }) =>
                  slug && goToCity(slug, date?.year ?? year, isSite ? 'sites' : 'cities')
                }
                onGoToRoute={goToRoute}
                onGoToWar={hidden.includes('events') ? undefined : goToWarOf}
              >
                {routeMarch && (
                  <MarchBar key={openRoute.slug} march={routeMarch} year={year} onDay={showDay} />
                )}
              </RouteCard>
            </section>
          )}
          {openEvent && territories && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setEventSlug(undefined)} />
              <EventCard
                event={openEvent}
                war={wars.find(({ slug }) => slug === openEvent.war)}
                campaigns={campaigns.filter((one) => one.events.includes(openEvent.slug))}
                onGoToCampaign={goToCampaign}
                events={events}
                onGoToWar={goToWar}
                onGoToEvent={goToEvent}
                year={year}
                states={territories}
                onGo={go}
                onGoToCity={(slug) => goToCity(slug, year)}
              />
            </section>
          )}
          {openWar && territories && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setWarSlug(undefined)} />
              <WarCard
                war={openWar}
                wars={wars}
                campaigns={warCampaigns}
                onGoToCampaign={goToCampaign}
                events={warEvents}
                year={year}
                states={territories}
                onGo={go}
                onGoToWar={goToWar}
                onGoToEvent={goToEvent}
              >
                {warCampaigns.length + warEvents.length > 0 && (
                  <MarchBar
                    key={openWar.slug}
                    march={marchOf(openWar, warCampaigns, warEvents)}
                    year={year}
                    onDay={showDay}
                  />
                )}
              </WarCard>
            </section>
          )}
          {openCampaign && (
            <section className="atlas-panel atlas-selection">
              <CloseButton onClose={() => setCampaignSlug(undefined)} />
              <CampaignCard
                campaign={openCampaign}
                war={wars.find(({ slug }) => slug === openCampaign.war)}
                side={sideOf(openCampaign, wars, seenWar)}
                events={events}
                onGoToWar={goToWar}
                onGoToEvent={goToEvent}
              >
                <MarchBar
                  key={openCampaign.slug}
                  march={marchOf(
                    openCampaign,
                    [openCampaign],
                    events.filter(({ slug }) => openCampaign.events.includes(slug)),
                  )}
                  year={year}
                  onDay={showDay}
                />
              </CampaignCard>
            </section>
          )}
          {selected !== undefined && (
            <Selection
              territory={selected}
              extended={extended}
              onClose={() => setSelected(undefined)}
            >
              {selected && (
                <Suspense fallback={<p>{t.cardLoading}</p>}>
                  <StateCard
                    apiUrl={apiUrl}
                    slug={selected.cardSlug}
                    year={year}
                    onGo={go}
                    onGoToCity={(slug, kind) => goToCity(slug, year, kind)}
                    evolving={evolving === selected.cardSlug}
                    onEvolve={(periods) => evolve(selected.cardSlug, periods)}
                    extended={extended}
                    onExtend={setExtended}
                  />
                </Suspense>
              )}
            </Selection>
          )}
        </div>
        {evolving && selected && (
          <div className="atlas-panel atlas-camera">
            {following ? (
              <span>
                {t.follows} {selected.name}
              </span>
            ) : (
              <button type="button" className="atlas-follow" onClick={() => setFollowing(true)}>
                <Icon path={TARGET} />
                {t.followAgain} {selected.name}
              </button>
            )}
            <button type="button" className="atlas-link" onClick={() => evolve(evolving, null)}>
              {t.exit}
            </button>
          </div>
        )}
        {ready && (
          <Dock
            tilesUrl={tilesUrl}
            territories={territories}
            epoch={loaded?.manifest.epochs[loaded.timeline.epochOf(year)]}
            selected={selected?.slug}
            onChoose={(territory) => {
              selectState(territory);
              map.current?.focus(territory);
            }}
            others={
              <>
                <NamedList
                  title={t.disputes}
                  all={currentDisputes}
                  onChoose={(chosen) => {
                    selectDispute(chosen);
                    map.current?.focusDispute(chosen);
                  }}
                />
                <NamedList title={t.wars} all={currentWars} onChoose={goToWar} />
                <NamedList title={t.campaigns} all={currentCampaigns} onChoose={goToCampaign} />
                <NamedList title={t.events} all={currentEvents} onChoose={goToEvent} />
                <NamedList
                  title={t.routes}
                  all={currentRoutes.filter(({ kind }) => kind !== 'river')}
                  onChoose={(chosen) => {
                    selectRoute(chosen);
                    map.current?.focusRoute(wholeOf(chosen, routes), coveredWidth());
                  }}
                />
                <NamedList
                  title={t.layer.rivers}
                  all={currentRoutes.filter(({ kind }) => kind === 'river')}
                  onChoose={(chosen) => {
                    selectRoute(chosen);
                    map.current?.focusRoute(wholeOf(chosen, routes), coveredWidth());
                  }}
                />
                {currentPlaceNames.map(({ kind, placeNames: all }) => (
                  <NamedList
                    key={kind}
                    title={t.layer[kind]}
                    all={all}
                    onChoose={(chosen) => {
                      selectPlaceName(kind, chosen);
                      map.current?.focusPoint(chosen);
                    }}
                  />
                ))}
              </>
            }
            events={
              !hidden.includes('events') &&
              events.length + wars.length + campaigns.length > 0 && (
                <EventList
                  events={events}
                  wars={wars}
                  campaigns={campaigns}
                  open={(openEvent ?? openWar ?? openCampaign)?.slug}
                  onChoose={goToEvent}
                  onChooseWar={goToWar}
                  onChooseCampaign={goToCampaign}
                />
              )
            }
            hidden={hidden}
            onToggle={toggle}
            onZoom={(steps) => map.current?.zoom(steps)}
          />
        )}
      </div>
      <div className="atlas-bottom" ref={bottom}>
        {loaded && (
          <TimelineBar
            timeline={loaded.timeline}
            year={year}
            extents={ownExtents ?? []}
            onChange={changeYear}
            onJump={jump}
            playing={playing}
            onPlay={setPlaying}
            speed={speed}
            onSpeed={setSpeed}
          >
            <p className="atlas-sources">
              {t.sources}{' '}
              {[
                ...loaded.manifest.sources,
                ...(relief && !hidden.includes('relief') ? [relief.source] : []),
              ].map(({ url, attribution }, i) => (
                <span key={url}>
                  {i > 0 && ' · '}
                  <a href={url}>{attribution}</a>
                </span>
              ))}
              {' · '}
              <a href="/fuentes">{t.licences}</a>
            </p>
          </TimelineBar>
        )}
      </div>
    </div>
  );
}

function Selection({
  territory,
  extended,
  onClose,
  children,
}: {
  territory: Territory | null;
  extended: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className={`atlas-panel atlas-selection${territory && extended ? ' atlas-extended' : ''}`}
    >
      <CloseButton onClose={onClose} />
      {territory ? (
        <>
          <h2>{territory.name}</h2>
          <p>
            {formatPeriod(territory.from, territory.to)} · {formatArea(territory.areaKm2)}
          </p>
          {children}
        </>
      ) : (
        <p>{t.nothingHere}</p>
      )}
    </section>
  );
}

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <button type="button" className="atlas-close" aria-label={t.close} onClick={onClose}>
    <Icon path={CLOSE} />
  </button>
);

const byName = new Intl.Collator('es');

/** All of them, because most are only on the map for a year, and nobody would find them. */
function EventList({
  events,
  wars,
  campaigns,
  open,
  onChoose,
  onChooseWar,
  onChooseCampaign,
}: {
  events: HistoricalEvent[];
  wars: War[];
  campaigns: Campaign[];
  /** The slug of the one with its card open. */
  open: string | undefined;
  onChoose: (event: HistoricalEvent) => void;
  onChooseWar: (war: War) => void;
  onChooseCampaign: (campaign: Campaign) => void;
}) {
  return (
    <>
      <p>
        {t.allEvents} ({events.length + wars.length + campaigns.length})
      </p>
      <DatedList title={t.wars} all={wars} open={open} onChoose={onChooseWar} />
      <DatedList title={t.campaigns} all={campaigns} open={open} onChoose={onChooseCampaign} />
      <DatedList title={t.events} all={events} open={open} onChoose={onChoose} />
    </>
  );
}

function DatedList<One extends Dating & { slug: string; name: string }>({
  title,
  all,
  open,
  onChoose,
}: {
  title: string;
  all: One[];
  open: string | undefined;
  onChoose: (one: One) => void;
}) {
  if (!all.length) return null;
  return (
    <>
      <h2>{title}</h2>
      <ul>
        {all.map((one) => (
          <li key={one.slug}>
            <button
              type="button"
              aria-current={one.slug === open || undefined}
              onClick={() => onChoose(one)}
            >
              {one.name} <small>{formatDating(one)}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function NamedList<One extends { slug: string; name: string }>({
  title,
  all,
  onChoose,
}: {
  title: string;
  all: One[];
  onChoose: (one: One) => void;
}) {
  if (!all.length) return null;
  return (
    <>
      <h2>{title}</h2>
      <ul>
        {all
          .toSorted((a, b) => byName.compare(a.name, b.name))
          .map((one) => (
            <li key={one.slug}>
              <button type="button" onClick={() => onChoose(one)}>
                {one.name}
              </button>
            </li>
          ))}
      </ul>
    </>
  );
}
