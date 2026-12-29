import { type LandChangeQuery, operations } from '@histograph/contracts/panel';
import { colourOf, GAINED, LOST } from '@histograph/map/editor';
import { useContext, useEffect, useMemo, useState } from 'react';
import { ask } from './api.ts';
import { type Before, BeforeContext } from './before.ts';
import { type Change, readChange } from './change.ts';
import { compare, divide, type Found, formatKm2, isSame, type Value } from './compare.ts';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { Table } from './table.tsx';
import { formatPeriod } from './years.ts';

/** Only what is not on the map yet can be compared with it. */
export async function readComparison(id: string) {
  const change = await readChange(id);
  return change && { change, found: await findOnMap(change) };
}

async function findOnMap(change: Change): Promise<Found> {
  const { slug } = change;
  if (!slug) return {};
  switch (change.__typename) {
    case 'DisputeChange':
      return ask(operations.Dispute, { slug });
    case 'PlaceNameChange':
      return ask(operations.PlaceName, { slug });
    case 'RouteChange':
      return ask(operations.Route, { slug });
    case 'ResourceChange':
      return ask(operations.Resource, { slug });
    case 'EventChange':
      return ask(operations.Event, { slug });
    case 'WarChange':
      return ask(operations.War, { slug });
    case 'CampaignChange':
      return ask(operations.Campaign, { slug });
    case 'MergeChange': {
      const [{ entity }, into] = await Promise.all([
        ask(operations.EntityCard, { slug }),
        change.intoSlug ? ask(operations.EntityCard, { slug: change.intoSlug }) : null,
      ]);
      return { entity, into: into?.entity ?? null };
    }
    default:
      return ask(operations.EntityCard, { slug });
  }
}

/** What the map beside it draws, but for the borders of a state, which depend on the year. */
function drawnBefore({ entity, dispute, placeName, route, event, campaign }: Found): Before | null {
  if (dispute) return { borders: { before: dispute.borders, gained: null, lost: null } };
  const point = placeName ?? event ?? entity?.city;
  if (point) return { place: [point.longitude, point.latitude] };
  if (route) return { lines: route.legs.map(({ line }) => line) };
  if (campaign) return { lines: campaign.movements.map(({ line }) => line) };
  return null;
}

type Compared = NonNullable<Awaited<ReturnType<typeof readComparison>>>;

/** What a change does to the map, before it gets there. */
export function Comparison({ id }: { id: string }) {
  const [compared, setCompared] = useState<Compared | null>(null);
  const { error, run } = useAction();
  useEffect(() => void run(async () => setCompared(await readComparison(id))), [id]);
  return (
    <section aria-label={t.comparison}>
      <h3>{t.comparison}</h3>
      <ErrorMessage>{error}</ErrorMessage>
      {!compared && !error && <p>{t.loading}</p>}
      {compared && <Differences {...compared} />}
    </section>
  );
}

function Differences({ change, found }: Compared) {
  const rows = useMemo(() => compare(change, found), [change, found]);
  const differ = rows.filter((row) => !isSame(row));
  const same = rows.filter(isSame);
  const isNew = !change.slug;
  const leaves = 'holds' in change && !change.holds && change.__typename !== 'RelationChange';
  const isState = change.__typename === 'StateChange';
  return (
    <>
      {isNew && <p>{t.notOnMap}</p>}
      {leaves && <p>{t.leavesMap}</p>}
      {differ.length === 0 && !isState && <p>{t.nothingChanges}</p>}
      {(differ.length > 0 || isState) && (
        <Table
          columns={[t.comparedData, ...(isNew ? [] : [t.nowOnMap]), t.withChange]}
          rows={(isState ? rows : differ).map(({ label, before, after }) => [
            label,
            ...(isNew ? [] : [<Shown key="before" value={before} />]),
            <Shown key="after" value={after} />,
          ])}
        />
      )}
      {differ.length > 0 && same.length > 0 && !isState && (
        <p>
          <small>
            {t.doNotChange} {same.map(({ label }) => label.toLowerCase()).join(', ')}.
          </small>
        </p>
      )}
      {isState ? <ComparedLand change={change} found={found} /> : <DrawnBefore found={found} />}
    </>
  );
}

function Shown({ value }: { value: Value }) {
  if (value === null) return <span className="nothing">{t.nothingThere}</span>;
  if (typeof value === 'string') return <span className="lines">{value}</span>;
  return (
    <span className="choice">
      <span className="swatch" style={{ background: colourOf(value.hue, value.shade) }} />
      {t.hues[value.hue]}, {t.shades[value.shade]?.toLowerCase()}
    </span>
  );
}

/** Draws something under the proposal while it is on the screen. */
function useDrawn(before: Before | null) {
  const [, setBefore] = useContext(BeforeContext);
  useEffect(() => {
    setBefore(before);
    return () => setBefore(null);
  }, [before]);
}

function DrawnBefore({ found }: { found: Found }) {
  const before = useMemo(() => drawnBefore(found), [found]);
  useDrawn(before);
  if (!before) return null;
  return (
    <p>
      <small>{before.place ? t.beforePlace : t.beforeShape}.</small>
    </p>
  );
}

type Land = NonNullable<
  Extract<LandChangeQuery['proposedChange'], { __typename: 'StateChange' }>['landChange']
>;
interface LandProps {
  change: Extract<Change, { __typename: 'StateChange' }>;
  found: Found;
}
/** The borders of some years at a time, because the map has other ones before and after. */
function ComparedLand({ change, found }: LandProps) {
  const { id } = change;
  const periods = divide(change, found.entity?.territories ?? []).filter(({ one }) => one);
  const [year, setYear] = useState(periods[0]?.from);
  const [land, setLand] = useState<Land | null>(null);
  const { error, run } = useAction();
  useEffect(() => {
    if (year === undefined) return;
    let isOld = false;
    setLand(null);
    run(async () => {
      const { proposedChange } = await ask(operations.LandChange, { id, year });
      if (!isOld && proposedChange?.__typename === 'StateChange')
        setLand(proposedChange.landChange);
    });
    return () => {
      isOld = true;
    };
  }, [id, year]);
  const before = useMemo(
    () => (land && year !== undefined ? { year, borders: land } : null),
    [land, year],
  );
  useDrawn(before);
  if (year === undefined) return null;
  return (
    <>
      <label className="field">
        {t.comparedYears}
        <select value={year} onChange={({ target }) => setYear(Number(target.value))}>
          {periods.map(({ from, to }) => (
            <option key={from} value={from}>
              {formatPeriod(from, to)}
            </option>
          ))}
        </select>
      </label>
      <ErrorMessage>{error}</ErrorMessage>
      <div role="status">
        {!land && !error && <p>{t.loading}</p>}
        {land && !land.gained && !land.lost && <p>{t.sameLand}</p>}
        {land?.gained && <Legend colour={GAINED} text={t.gains} km2={land.gainedKm2} />}
        {land?.lost && <Legend colour={LOST} text={t.loses} km2={land.lostKm2} />}
      </div>
      <small>
        {t.beforeShape}. {t.seaHint}
      </small>
    </>
  );
}

const Legend = ({ colour, text, km2 }: { colour: string; text: string; km2: number }) => (
  <p className="choice">
    <span className="swatch" style={{ background: colour }} />
    {text} {formatKm2(km2)}
  </p>
);
