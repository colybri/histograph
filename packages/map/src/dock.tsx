import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { LAYERS, type Layer } from './address.ts';
import type { Epoch, Territory } from './data.ts';
import { IconButton } from './icons.tsx';
import type { Silhouette } from './silhouettes.ts';
import { colourOf } from './style.ts';
import { t } from './text.ts';

/** The same as in the styles. */
const NARROW = '(width < 700px)';

type Open = 'states' | 'events' | 'layers' | 'about';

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
        {open === 'layers' &&
          LAYERS.map((layer) => (
            <IconButton
              key={layer}
              above
              icon={layer}
              label={t.layer[layer]}
              aria-pressed={!hidden.includes(layer)}
              onClick={() => onToggle(layer, hidden.includes(layer))}
            />
          ))}
        <IconButton icon="layers" label={t.layers} {...control('layers')} />
      </div>
      <IconButton icon="info" label={t.about} {...control('about')} />
      <div className="atlas-zoom">
        <IconButton icon="plus" label={t.zoomIn} onClick={() => onZoom(1)} />
        <IconButton icon="minus" label={t.zoomOut} onClick={() => onZoom(-1)} />
      </div>
    </div>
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
