import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { LAYERS, type Layer, layerOfRoute, ROUTE_CLASSES } from './address.ts';
import type { Epoch, Territory } from './data.ts';
import { Icon, IconButton, LAYER_PATHS, PATHS } from './icons.tsx';
import type { Silhouette } from './silhouettes.ts';
import { colourOf } from './style.ts';
import { t } from './text.ts';

/** The same as in the styles. */
const NARROW = '(width < 700px)';

type Open = 'states' | 'events' | 'layers' | 'routes' | 'about';
const ROUTES: readonly Layer[] = ROUTE_CLASSES.map(layerOfRoute);
/** What has its own icon. The classes of routes share one. */
const ALONE = LAYERS.filter((layer) => !ROUTES.includes(layer));

interface Props {
  tilesUrl: string;
  /** Nothing while they load. */
  territories: Territory[] | undefined;
  epoch: Epoch | undefined;
  /** The slug of the one with its card open. */
  selected: string | undefined;
  onChoose: (territory: Territory) => void;
  /** The rest of what is on the map this year. */
  others: ReactNode;
  /** Of all of history, and nothing if there are none. */
  events: ReactNode;
  hidden: readonly Layer[];
  onToggle: (layer: Layer, on: boolean) => void;
  onZoom: (steps: 1 | -1) => void;
}

/** The icons over the map. Each one unfolds what it is about, one at a time. */
export function Dock(props: Props) {
  const { territories, events, hidden, onToggle, onZoom } = props;
  const [open, setOpen] = useState<Open>();
  const control = (id: Open) => ({
    'aria-expanded': open === id,
    onClick: () => setOpen(open === id ? undefined : id),
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(undefined);
  };
  // On a narrow screen the list would cover the card of what has just been chosen in it.
  const onChosen = ({ target }: MouseEvent) => {
    const isChoice = target instanceof Element && target.closest('button');
    if (isChoice && matchMedia(NARROW).matches) setOpen(undefined);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only to close what its buttons open
    <div className="atlas-dock" onKeyDown={onKeyDown}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: its buttons already have both */}
      <div className="atlas-unfolded" onClick={onChosen}>
        {open === 'states' && territories && <States {...props} territories={territories} />}
        {open === 'events' && <div className="atlas-panel atlas-pop">{events}</div>}
      </div>
      {open === 'routes' && <RouteLayers {...props} onBack={() => setOpen('layers')} />}
      {open === 'about' && <p className="atlas-panel atlas-pop">{t.approximate}</p>}
      {territories && territories.length > 0 && (
        <IconButton
          icon="states"
          label={`${t.states} (${territories.length})`}
          {...control('states')}
        />
      )}
      {events && <IconButton icon="history" label={t.allEvents} {...control('events')} />}
      <div className="atlas-layers">
        {open === 'layers' && (
          <>
            {ALONE.map((layer) => (
              <IconButton
                key={layer}
                above
                icon={layer}
                label={t.layer[layer]}
                aria-pressed={!hidden.includes(layer)}
                onClick={() => onToggle(layer, hidden.includes(layer))}
              />
            ))}
            <IconButton
              icon="routes"
              above
              label={t.routes}
              aria-expanded={false}
              onClick={() => setOpen('routes')}
            />
          </>
        )}
        <IconButton
          icon="layers"
          label={t.layers}
          aria-expanded={open === 'layers' || open === 'routes'}
          onClick={() => setOpen(open === 'layers' || open === 'routes' ? undefined : 'layers')}
        />
      </div>
      <IconButton icon="info" label={t.about} {...control('about')} />
      <div className="atlas-zoom">
        <IconButton icon="plus" label={t.zoomIn} onClick={() => onZoom(1)} />
        <IconButton icon="minus" label={t.zoomOut} onClick={() => onZoom(-1)} />
      </div>
    </div>
  );
}

/** The classes of routes, and what their lines mean. */
function RouteLayers({ hidden, onToggle, onBack }: Props & { onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  // What opened it is no longer there.
  useEffect(() => back.current?.focus(), []);
  const button = (layer: Layer) => (
    <button
      type="button"
      aria-pressed={!hidden.includes(layer)}
      onClick={() => onToggle(layer, hidden.includes(layer))}
    >
      <Icon path={LAYER_PATHS[layer]} />
      {t.layer[layer]}
    </button>
  );
  return (
    <section className="atlas-panel atlas-pop atlas-routes" aria-label={t.routes}>
      <button type="button" className="atlas-back" ref={back} onClick={onBack}>
        <Icon path={PATHS.back} />
        {t.layers}
      </button>
      <ul>
        {ROUTE_CLASSES.map((kind) => (
          <li key={kind}>{button(layerOfRoute(kind))}</li>
        ))}
      </ul>
      {/* The way of an army is a campaign, and is with its war. */}
      <p>{t.armies}</p>
      {button('events')}
      <ul className="atlas-legend">
        {(['land', 'water', 'vague', 'way', 'thick'] as const).map((line) => (
          <li key={line}>
            <LegendLine line={line} />
            {t.routeLegend[line]}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LegendLine({ line }: { line: keyof typeof t.routeLegend }) {
  const width = line === 'thick' ? 5 : 2.4;
  return (
    <svg viewBox="0 0 40 12" width="40" height="12" aria-hidden="true" stroke="currentColor">
      {line === 'vague' && (
        <path d="M4 6h32" strokeWidth="9" strokeLinecap="round" opacity="0.25" />
      )}
      <path
        d={line === 'way' ? 'M2 6h30' : 'M2 6h36'}
        strokeWidth={width}
        strokeDasharray={line === 'water' ? '6 3.5' : undefined}
        opacity={line === 'vague' ? 0.6 : 1}
      />
      {line === 'way' && <path d="M29 1.5l9 4.5-9 4.5z" fill="currentColor" stroke="none" />}
    </svg>
  );
}

const byName = new Intl.Collator('es');
/** Without accents, so that whoever does not write them also finds it. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The same content as the map, for those who cannot see it or use a pointer. */
function States({
  tilesUrl,
  territories,
  epoch,
  selected,
  onChoose,
  others,
}: Props & { territories: Territory[] }) {
  const [text, setText] = useState('');
  const [pointed, setPointed] = useState<Territory>();
  const shapes = useSilhouettes(tilesUrl, epoch);
  const shown = territories
    .filter(({ name, realm }) => plain(`${name} ${realm ?? ''}`).includes(plain(text.trim())))
    .toSorted((a, b) => byName.compare(a.name, b.name));
  const named = pointed ?? territories.find(({ slug }) => slug === selected);
  return (
    <section className="atlas-panel atlas-pop" aria-label={t.states}>
      <input
        type="search"
        aria-label={t.filterStates}
        placeholder={t.filterStates}
        value={text}
        onChange={({ target }) => setText(target.value)}
      />
      {/* The buttons already say it to whoever cannot see it. */}
      <p className="atlas-pointed" aria-hidden="true">
        {named ? named.name : t.pointAtOne}
        {named && realmOf(named) && <small> {realmOf(named)}</small>}
      </p>
      <ul className="atlas-shapes">
        {shown.map((territory) => {
          const shape = shapes?.get(territory.id);
          const realm = realmOf(territory);
          return (
            <li key={territory.id}>
              <button
                type="button"
                aria-label={realm ? `${territory.name}, ${realm}` : territory.name}
                aria-current={territory.slug === selected || undefined}
                onClick={() => onChoose(territory)}
                onPointerEnter={() => setPointed(territory)}
                onPointerLeave={() => setPointed(undefined)}
                onFocus={() => setPointed(territory)}
                onBlur={() => setPointed(undefined)}
              >
                {shape ? (
                  <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
                    <path d={shape.path} fill={colourOf(shape.hue, shape.shade)} />
                  </svg>
                ) : (
                  territory.name.slice(0, 2)
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!text && others}
    </section>
  );
}

const realmOf = ({ name, realm, region }: Territory) =>
  realm && (region || realm !== name) ? realm : undefined;

/** Nothing until they arrive. Without them, the buttons have the start of their names. */
function useSilhouettes(tilesUrl: string, epoch: Epoch | undefined) {
  const [loaded, setLoaded] = useState<{ epoch: Epoch; shapes: Map<number, Silhouette> }>();
  useEffect(() => {
    if (!epoch) return;
    let cancelled = false;
    import('./silhouettes.ts')
      .then(({ fetchSilhouettes }) => fetchSilhouettes(tilesUrl, epoch))
      .then(
        (shapes) => !cancelled && setLoaded({ epoch, shapes }),
        (error) => console.warn(error),
      );
    return () => {
      cancelled = true;
    };
  }, [tilesUrl, epoch]);
  return loaded?.epoch === epoch ? loaded?.shapes : undefined;
}
