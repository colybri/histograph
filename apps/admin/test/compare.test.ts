import { expect, it } from 'vitest';
import type { Change } from '../src/change.ts';
import { compare, divide, type Found, isSame, join, without } from '../src/compare.ts';

const common = {
  ...{
    id: '1',
    editable: false,
    batchId: null,
    slug: 'toledo',
    name: 'Toledo',
    from: 100,
    to: 200,
  },
  ...{ sourceTitle: 'Atlas', sourceUrl: null, locator: '', note: '' },
};
/** Only with what the comparison reads. */
const rows = (change: object, found: object) =>
  compare({ ...common, ...change } as Change, found as Found).map(({ label, before, after }) => [
    ...[label, before, after],
  ]);

it('divides some years in the ones that something has and the ones that it does not', () => {
  const list = [
    { from: 50, to: 120 },
    { from: 131, to: 150 },
    { from: 151, to: 300 },
  ];
  const parts = divide({ from: 100, to: 200 }, list);
  expect(parts.map(({ from, to, one }) => [from, to, one !== null])).toEqual([
    [100, 120, true],
    [121, 130, false],
    [131, 150, true],
    [151, 200, true],
  ]);
  expect(divide({ from: 1, to: 2 }, [])).toEqual([{ from: 1, to: 2, one: null }]);
});

it('takes some years from others, and joins the ones that touch', () => {
  expect(without([{ from: 1, to: 10 }], { from: 4, to: 6 })).toEqual([
    { from: 1, to: 3 },
    { from: 7, to: 10 },
  ]);
  expect(without([{ from: 1, to: 3 }], { from: 1, to: 3 })).toEqual([]);
  expect(
    join([
      { from: 7, to: 10 },
      { from: 1, to: 6 },
      { from: 20, to: 21 },
    ]),
  ).toEqual([
    { from: 1, to: 10 },
    { from: 20, to: 21 },
  ]);
});

it('shows the names of each period, and only in the language that changes', () => {
  const change = {
    ...{ __typename: 'NameChange', newName: 'Toletum', newEnglishName: null, isGeneral: false },
  };
  const names = [
    { language: 'es', name: 'Toledo', from: null, to: 150 },
    { language: 'en', name: 'Toledo', from: null, to: null },
  ];
  expect(rows(change, { entity: { names } })).toEqual([
    ['Español, 100 – 150', 'Toledo', 'Toletum'],
    ['Español, 151 – 200', null, 'Toletum'],
  ]);
});

it('says which state loses the city that another one takes', () => {
  const relation = (slug: string, from: number, to: number) => ({
    ...{ typeCode: 'located_in', inverse: false, from, to, entity: { slug, name: slug } },
  });
  const change = {
    ...{ __typename: 'RelationChange', typeCode: 'located_in', typeName: 'Pertenece a' },
    ...{ objectSlug: 'b', objectName: 'b' },
  };
  const relations = [relation('a', 50, 150), relation('b', 201, 300), relation('c', 301, 400)];
  expect(rows({ ...change, holds: true }, { entity: { relations } })).toEqual([
    ['Pertenece a b', '201 – 300', '100 – 300'],
    ['Pertenece a a', '50 – 150', '50 – 99'],
  ]);
  // Another type does not take anything from the others.
  expect(rows({ ...change, typeCode: 'part_of', holds: true }, { entity: { relations } })).toEqual([
    ['Pertenece a b', null, '100 – 200'],
  ]);
  expect(rows({ ...change, from: 250, to: 260, holds: false }, { entity: { relations } })).toEqual([
    ['Pertenece a b', '201 – 300', '201 – 249\n261 – 300'],
  ]);
});

it('says that a route goes another way although the rest is the same', () => {
  const route = (coordinates: number[][]) => ({
    ...{ name: 'Vía', englishName: null, kind: 'ROAD', from: 100, to: 200, states: [] },
    ...{ subtypeName: 'Calzada', otherKinds: ['TRADE'], journey: false, calendar: 'GREGORIAN' },
    ...{ stops: [], goods: [], figures: [], causes: [], ofWarName: null, parentName: null },
    legs: [
      {
        ...{ line: { type: 'LineString', coordinates }, from: 100, to: 200 },
        ...{ medium: 'LAND', certainty: 'KNOWN', direction: 'BOTH', importance: 3 },
        ...{ branch: null, stage: null, departed: null, arrived: null, source: null },
      },
    ],
  });
  const change = (one: ReturnType<typeof route>, holds = true) => ({
    ...{ ...one, __typename: 'RouteChange', holds, name: 'Vía' },
    ...{ routeKind: one.kind, routeName: one.name, routeEnglishName: '' },
    ...{ routeSubtypeName: one.subtypeName, routeCalendar: one.calendar },
  });
  const [old, moved] = [
    route([
      [0, 0],
      [1, 1],
    ]),
    route([
      [0, 0],
      [2, 2],
    ]),
  ];
  const changed = (after: object) =>
    compare({ ...common, ...after } as Change, { route: old } as unknown as Found).filter(
      (row) => !isSame(row),
    );
  expect(changed(change(old))).toEqual([]);
  expect(changed(change(moved))).toEqual([
    {
      label: 'Tramos',
      before: 'Tramo 1: por tierra, conocido, los dos, principal',
      after: 'Tramo 1: por tierra, conocido, los dos, principal (con otro trazado)',
    },
  ]);
  const { legs, ...rest } = old;
  const doubtful = { ...rest, legs: legs.map((leg) => ({ ...leg, certainty: 'SUPPOSED' })) };
  expect(changed(change(doubtful as typeof old))).toEqual([
    {
      label: 'Tramos',
      before: 'Tramo 1: por tierra, conocido, los dos, principal',
      after: 'Tramo 1: por tierra, supuesto, los dos, principal',
    },
  ]);
  expect(changed(change(old, false)).every(({ after }) => after === null)).toBe(true);
});

it('joins the years of the states that merge', () => {
  const life = (from: number, to: number) => ({ territories: [{ from, to }] });
  const change = { __typename: 'MergeChange', intoSlug: 'spain', intoName: 'España' };
  expect(rows(change, { entity: life(1, 50), into: life(51, 99) })).toEqual([
    ['Toledo', '1 – 50', 'Etapa de España'],
    ['España', '51 – 99', '1 – 99'],
  ]);
});

it('compares a book with the one that the cards have, in all that it says', () => {
  const book = {
    ...{ kind: 'MONOGRAPH', title: 'Roma', url: null, authors: 'A. Autora', year: 1998 },
    ...{ language: 'es', publisher: null, minutes: null, doi: null, isbn: null, licence: null },
    ...{ position: null, from: null, to: null, entities: [{ slug: 'rome', name: 'Roma' }] },
  };
  const change = { __typename: 'ResourceChange', holds: true };
  const proposed = { ...book, language: 'en', position: 1, from: -10, to: 20 };
  const changed = rows({ ...change, proposed }, { resource: book }).filter(
    ([, before, after]) => before !== after,
  );
  expect(changed).toEqual([
    ['Idioma', 'español', 'inglés'],
    ['Años de los que trata', 'Todos los de sus fichas', '11 a. C. – 20'],
    ['Orden en su sección', null, '1'],
  ]);
  const gone = rows({ ...change, holds: false, proposed }, { resource: book });
  expect(gone).toContainEqual(['Título', 'Roma', null]);
});
