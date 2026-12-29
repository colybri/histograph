import type { RouteQuery, RoutesQuery } from '@histograph/contracts/panel';
import type { Entity } from './entity-picker.tsx';
import { Field, Fold } from './form.tsx';
import t from './i18n/es.json';
import { type OwnSource, OwnSourceFields, readOwnSource } from './own-source.tsx';
import { type Leg, newKey, partOf } from './route-parts.tsx';
import { SomeYears, toSome, type Years } from './some-years.tsx';
import { formatYear } from './years.ts';

type Found = Pick<NonNullable<RouteQuery['route']>, 'from' | 'to' | 'goods' | 'figures' | 'causes'>;
type Direction = Found['goods'][number]['direction'];
export type Cause = Found['causes'][number];
export const CAUSES = Object.keys(t.causes) as Cause[];

export interface Good {
  key: number;
  name: string;
  direction: Direction;
  /** The key of the only leg that it went along. Nothing for all of them. */
  leg: number | null;
}
export const readGoods = ({ goods }: Found, legs: readonly Leg[]): Good[] =>
  goods.map(({ name, direction, leg }) => ({
    ...{ key: newKey(), name, direction },
    leg: leg === null ? null : (legs[leg - 1]?.key ?? null),
  }));
/** The place of its leg changes when someone moves it or takes away another. */
export const writeGoods = (goods: readonly Good[], legs: readonly Leg[]) =>
  goods.map(({ name, direction, leg }) => {
    const place = legs.findIndex(({ key }) => key === leg);
    return { name, direction, leg: place < 0 ? null : place + 1 };
  });

interface GoodsProps {
  goods: Good[];
  legs: readonly Leg[];
  onGoods: (goods: Good[]) => void;
}
/** What was taken along the route, and which way. */
export function GoodsFields({ goods, legs, onGoods }: GoodsProps) {
  const edit = (key: number, edited: Partial<Good>) =>
    onGoods(goods.map((one) => (one.key === key ? { ...one, ...edited } : one)));
  return (
    <Fold title={t.goods} summary={goods.map(({ name }) => name).join(', ') || null}>
      <small>{t.goodsHint}</small>
      {goods.map(({ key, name, direction, leg }, i) => (
        <fieldset key={key}>
          <legend>{`${t.good} ${i + 1}`}</legend>
          <Field
            label={t.goodName}
            name={`good${key}`}
            maxLength={300}
            value={name}
            onChange={({ target }) => edit(key, { name: target.value })}
          />
          <label className="field">
            {t.goodDirection}
            <select
              value={direction}
              onChange={({ target }) => edit(key, { direction: target.value as Direction })}
            >
              {(Object.keys(t.goodDirections) as Direction[]).map((one) => (
                <option key={one} value={one}>
                  {t.goodDirections[one]}
                </option>
              ))}
            </select>
          </label>
          {legs.length > 1 && (
            <label className="field">
              {t.goodLeg}
              <select
                value={leg ?? ''}
                onChange={({ target }) =>
                  edit(key, { leg: target.value ? Number(target.value) : null })
                }
              >
                <option value="">{t.allLegs}</option>
                {legs.map((one, place) => (
                  <option key={one.key} value={one.key}>
                    {`${t.leg} ${place + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => onGoods(goods.filter((one) => one.key !== key))}
          >
            {`${t.remove} ${t.good.toLowerCase()} ${i + 1}`}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() =>
          onGoods([...goods, { key: newKey(), name: '', direction: 'NONE', leg: null }])
        }
      >
        {t.addGood}
      </button>
    </Fold>
  );
}

export interface Figure {
  key: number;
  /** As it is typed. */
  quantity: string;
  unit: string;
  years: Years | null;
  source: OwnSource | null;
}
export const readFigures = (route: Found): Figure[] =>
  route.figures.map(({ quantity, unit, source, ...years }) => ({
    ...{ key: newKey(), quantity: String(quantity), unit, years: toSome(years, route) },
    source: readOwnSource(source),
  }));

interface FiguresProps {
  figures: Figure[];
  whole: Years;
  onFigures: (figures: Figure[]) => void;
}
/** How many went along the route, or how much, with their years and their source. */
export function FiguresFields({ figures, whole, onFigures }: FiguresProps) {
  const edit = (key: number, edited: Partial<Figure>) =>
    onFigures(figures.map((one) => (one.key === key ? { ...one, ...edited } : one)));
  return (
    <Fold
      title={t.figures}
      summary={figures.map(({ quantity, unit }) => `${quantity} ${unit}`).join(', ') || null}
    >
      <small>{t.figuresHint}</small>
      {figures.map(({ key, quantity, unit, years, source }, i) => (
        <fieldset key={key}>
          <legend>
            {`${t.figure} ${i + 1}`}
            {years && ` (${partOf(years)})`}
          </legend>
          <Field
            label={t.quantity}
            name={`quantity${key}`}
            type="number"
            min={0}
            step="any"
            value={quantity}
            onChange={({ target }) => edit(key, { quantity: target.value })}
          />
          <Field
            label={t.unit}
            name={`unit${key}`}
            hint={t.unitHint}
            maxLength={100}
            value={unit}
            onChange={({ target }) => edit(key, { unit: target.value })}
          />
          <SomeYears
            label={t.routeAllYears}
            years={years}
            whole={whole}
            onYears={(chosen) => edit(key, { years: chosen })}
          />
          <OwnSourceFields
            label={t.sameRouteSource}
            name={`figure${key}`}
            source={source}
            onSource={(chosen) => edit(key, { source: chosen })}
          />
          <button
            type="button"
            className="secondary"
            onClick={() => onFigures(figures.filter((one) => one.key !== key))}
          >
            {`${t.remove} ${t.figure.toLowerCase()} ${i + 1}`}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() =>
          onFigures([
            ...figures,
            { key: newKey(), quantity: '', unit: '', years: null, source: null },
          ])
        }
      >
        {t.addFigure}
      </button>
    </Fold>
  );
}

interface ParentProps {
  routes: RoutesQuery['routes'];
  /** Its own address, because it cannot be part of itself. */
  own: string;
  parent: Entity | null;
  onChoose: (parent: Entity | null) => void;
}
/** The larger route that it is part of. */
export function ParentPicker({ routes, own, parent, onChoose }: ParentProps) {
  const others = routes.filter(({ slug, kind }) => slug !== own && kind !== 'RIVER');
  return (
    <label className="field">
      {t.parentRoute}
      <select
        value={parent?.slug ?? ''}
        onChange={({ target }) => {
          const chosen = others.find(({ slug }) => slug === target.value);
          onChoose(chosen ? { slug: chosen.slug, name: chosen.name } : null);
        }}
      >
        <option value="">{t.noParentRoute}</option>
        {/* The one of an old change may no longer be on the map. */}
        {parent && !others.some(({ slug }) => slug === parent.slug) && (
          <option value={parent.slug}>{parent.name}</option>
        )}
        {others.map(({ slug, name, from, to }) => (
          <option key={slug} value={slug}>
            {`${name} (${formatYear(from)} – ${formatYear(to)})`}
          </option>
        ))}
      </select>
      <small>{t.parentRouteHint}</small>
    </label>
  );
}
