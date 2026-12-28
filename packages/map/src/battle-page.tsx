import './theme.ts';
import './battle.css';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { battleAddress, mapAddress, readBattle } from './address.ts';
import {
  type Campaign,
  fetchCampaigns,
  fetchEvents,
  fetchManifest,
  fetchTerrain,
  fetchWars,
  type HistoricalEvent,
  type Terrain,
  type War,
} from './data.ts';
import { byRole, hasPage, kindOf } from './event-card.tsx';
import { sideOf } from './march.ts';
import { sideColour } from './style.ts';
import type { TerrainMap } from './terrain-map.ts';
import { formatDating, t } from './text.ts';

const words = t.battlePage;

interface Loaded {
  events: HistoricalEvent[];
  wars: War[];
  campaigns: Campaign[];
  /** Missing if nobody has prepared it yet. */
  terrain: Terrain | undefined;
}

/** A battle or a siege, with the ground where it was. The address of the page says which one. */
export function BattlePage({ tilesUrl }: { tilesUrl: string }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    load(tilesUrl).then(
      (all) => !cancelled && setLoaded(all),
      (error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [tilesUrl, attempt]);

  const slug = typeof location === 'undefined' ? null : readBattle(location.search);
  const event = loaded?.events.find((one) => one.slug === slug && hasPage(one));
  useEffect(() => {
    if (event) document.title = `${event.name} · Histograph`;
  }, [event]);

  if (failed) {
    return (
      <div className="battle battle-message" role="alert">
        <p>{words.failed}</p>
        <button type="button" onClick={() => setAttempt(attempt + 1)}>
          {t.retry}
        </button>
      </div>
    );
  }
  if (!loaded) {
    return (
      <p className="battle battle-message" role="status">
        {words.loading}
      </p>
    );
  }
  if (!event) {
    return (
      <div className="battle battle-message">
        <p>{words.missing}</p>
        <a href="/">{words.back}</a>
      </div>
    );
  }
  return <Battle event={event} loaded={loaded} tilesUrl={tilesUrl} />;
}

async function load(tilesUrl: string): Promise<Loaded> {
  const manifest = await fetchManifest(tilesUrl);
  const [events, wars, campaigns, terrain] = await Promise.all([
    fetchEvents(tilesUrl, manifest),
    fetchWars(tilesUrl, manifest),
    fetchCampaigns(tilesUrl, manifest),
    // The rest of the page also works without it.
    fetchTerrain(tilesUrl).catch(() => undefined),
  ]);
  return { events, wars, campaigns, terrain };
}

function Battle({
  event,
  loaded: { events, wars, campaigns, terrain },
  tilesUrl,
}: {
  event: HistoricalEvent;
  loaded: Loaded;
  tilesUrl: string;
}) {
  const { name, first, last, calendar, place, parties, result, source, reference } = event;
  const war = wars.find(({ slug }) => slug === event.war);
  const own = campaigns.filter((campaign) => campaign.events.includes(event.slug));
  const ways = own.map((campaign) => ({ campaign, side: sideOf(campaign, wars, war) }));
  const siege = events.find(({ slug }) => slug === event.siege);
  const fights = events.filter((one) => one.siege === event.slug);
  const nearby = [...(siege ? [siege] : []), ...fights];
  const ground = terrain?.places[String(event.point)];
  const hasDay = first.day !== null || last.day !== null;
  const linked = (one: HistoricalEvent) =>
    hasPage(one) ? <a href={battleAddress(one.slug)}>{one.name}</a> : one.name;
  return (
    <div className="battle">
      <article>
        <p>
          <a href={mapAddress(event)}>{words.back}</a>
        </p>
        <h1>{name}</h1>
        <p>
          {kindOf(event)}, {formatDating(event)}
        </p>
        <dl>
          {war && (
            <Fact name={t.eventWar}>
              <dd>
                {war.name} <small>{formatDating(war)}</small>
              </dd>
            </Fact>
          )}
          {siege && (
            <Fact name={t.eventSiege}>
              <dd>{linked(siege)}</dd>
            </Fact>
          )}
          {byRole(parties).map((group) => (
            <Fact key={group.role} name={t.eventRole[group.role]}>
              {group.parties.map(({ name: party, leaders, won }) => (
                <dd key={party}>
                  {party}
                  {won && ` (${t.won})`}
                  {leaders && (
                    <small>
                      <br />
                      {t.ledBy} {leaders}
                    </small>
                  )}
                </dd>
              ))}
            </Fact>
          ))}
          {result && (
            <Fact name={t.result}>
              <dd>{result}</dd>
            </Fact>
          )}
          {ways.length > 0 && (
            <Fact name={t.eventCampaigns}>
              {ways.map(({ campaign, side }) => (
                <dd key={campaign.slug}>
                  {side > 0 && (
                    <span className="battle-side" style={{ background: sideColour(side) }} />
                  )}
                  {campaign.name}{' '}
                  <small>
                    {campaign.sideName}, {formatDating(campaign)}
                  </small>
                </dd>
              ))}
            </Fact>
          )}
          {fights.length > 0 && (
            <Fact name={t.siegeEvents}>
              {fights.map((fight) => (
                <dd key={fight.slug}>
                  {linked(fight)} <small>{formatDating(fight)}</small>
                </dd>
              ))}
            </Fact>
          )}
          {place && (
            <Fact name={t.eventPlace}>
              <dd>{place.name}</dd>
            </Fact>
          )}
        </dl>
        <p>
          {t.approximatePoint} {hasDay && calendar === 'julian' && t.julian}
        </p>
        <p>
          {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
        </p>
      </article>
      <section aria-labelledby="terrain">
        <h2 id="terrain">{words.terrain}</h2>
        {terrain && ground ? (
          <>
            <Ground3d options={{ tilesUrl, terrain, ground, event, nearby, ways }} />
            <p>
              {words.exaggerated} {words.today} {ways.length > 0 && words.ways} {words.heightsFrom}{' '}
              <a href={terrain.source.url}>{terrain.source.title}</a>.{' '}
              <a href="/fuentes">{t.licences}</a>
            </p>
          </>
        ) : (
          <p className="battle-empty">{ground === null ? words.noTerrain : words.pending}</p>
        )}
      </section>
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    {children}
  </div>
);

type Options = Omit<Parameters<typeof TerrainMap.create>[0], 'container'>;

function Ground3d({ options }: { options: Options }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<TerrainMap>();
  const [failed, setFailed] = useState(false);
  const [in3d, setIn3d] = useState(true);
  // What is on the page does not change while it is open.
  const first = useRef(options);

  useEffect(() => {
    let cancelled = false;
    let created: TerrainMap | undefined;
    (async () => {
      // The rest of the page can already be read while it arrives.
      const { TerrainMap: Engine } = await import('./engines.ts');
      if (cancelled || !container.current) return;
      created = await Engine.create({ container: container.current, ...first.current });
      if (cancelled) created.remove();
      else setMap(created);
    })().catch((error) => {
      console.error(error);
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      created?.remove();
    };
  }, []);

  if (failed) return <p role="alert">{words.drawFailed}</p>;
  return (
    <>
      <div className="battle-tools">
        <button
          type="button"
          aria-pressed={in3d}
          disabled={!map}
          onClick={() => {
            map?.tilt(!in3d);
            setIn3d(!in3d);
          }}
        >
          {words.in3d}
        </button>
        <button type="button" disabled={!map} onClick={() => map?.turn(-1)}>
          {words.turnLeft}
        </button>
        <button type="button" disabled={!map} onClick={() => map?.turn(1)}>
          {words.turnRight}
        </button>
        <button type="button" disabled={!map} onClick={() => map?.centre()}>
          {words.centre}
        </button>
      </div>
      <div className="battle-map" ref={container} aria-busy={!map} />
    </>
  );
}
