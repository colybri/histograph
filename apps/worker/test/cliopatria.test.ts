import { expect, it } from 'vitest';
import {
  CliopatriaReader,
  type CliopatriaRules,
  readRecords,
  readYear,
  toSlug,
} from '../src/import/cliopatria.ts';
import { sourceFile } from './source-file.ts';

const rules: CliopatriaRules = {
  groups: ['(Warring States China)'],
  namesakes: [{ name: 'Wei', from: -208, rename: 'Wei (Eighteen Kingdoms)' }],
};

function read(...records: Parameters<typeof sourceFile>[0]) {
  const reader = new CliopatriaReader(rules);
  const territories = [...readRecords(sourceFile(records))].flatMap((r) => reader.add(r) ?? []);
  return { territories, entities: reader.entities(), relations: reader.relations() };
}

it.each([
  [-3400, -3399],
  [-1, 0],
  [0, 0],
  [1, 1],
  [2024, 2024],
])('reads the source year %i as %i', (source, astronomical) => {
  expect(readYear(source)).toBe(astronomical);
});

it('writes simple addresses', () => {
  expect(toSlug("Kingdom of Hawaï'i")).toBe('kingdom-of-hawaii');
  expect(toSlug('Abbasid Caliphate/Buyid Dynasty')).toBe('abbasid-caliphate-buyid-dynasty');
});

it('joins the periods of an empire with its members', () => {
  const { territories, relations } = read(
    { name: '(Kalmar Union)', from: 1397, to: 1400, components: 'Denmark;Norway' },
    { name: '(Kalmar Union)', from: 1401, to: 1450, components: 'Denmark' },
    { name: 'Denmark', from: 1397, to: 1450 },
    { name: 'Norway', from: 1397, to: 1400 },
  );
  expect(territories.map((t) => [t.entity, t.composed])).toEqual([
    ['(Kalmar Union)', true],
    ['(Kalmar Union)', true],
    ['Denmark', false],
    ['Norway', false],
  ]);
  const type = 'part_of';
  const object = '(Kalmar Union)';
  expect(relations).toMatchObject([
    { subject: 'Denmark', object, type, from: 1397, to: 1450 },
    { subject: 'Norway', object, type, from: 1397, to: 1400 },
  ]);
});

it('gives the simple address to the empire, and another to its core', () => {
  const { entities } = read(
    { name: 'British Empire', from: 1800, to: 1900 },
    { name: '(British Empire)', from: 1800, to: 1900, components: 'British Empire' },
  );
  expect(entities).toMatchObject([
    { key: '(British Empire)', name: 'British Empire', slug: 'british-empire' },
    { key: 'British Empire', name: 'British Empire', slug: 'british-empire-proper' },
  ]);
});

it('does not take a group of independent states for a state', () => {
  const { entities, relations } = read(
    { name: '(Warring States China)', from: -400, to: -300, components: 'Wei' },
    { name: 'Wei', from: -400, to: -300 },
  );
  expect(entities[0]).toMatchObject({ kind: 'group' });
  expect(relations).toMatchObject([{ subject: 'Wei', type: 'belongs_to_group' }]);
});

it('tells apart two states with the same name', () => {
  const { entities } = read(
    { name: 'Wei', from: -404, to: -223, wikidata: 'Q1' },
    { name: 'Wei', from: -208, to: -204, wikidata: 'Q2' },
  );
  expect(entities).toMatchObject([
    { name: 'Wei', slug: 'wei', wikidataId: 'Q1' },
    { name: 'Wei (Eighteen Kingdoms)', slug: 'wei-eighteen-kingdoms', wikidataId: 'Q2' },
  ]);
});

it('turns the records of relations into relations without territory', () => {
  const { territories, relations } = read(
    { name: 'Joseon', from: 1400, to: 1600 },
    { name: '(Ming Dynasty)', from: 1400, to: 1600, components: 'Joseon' },
    { name: '(Joseon nominally subject to Ming Dynasty)', from: 1400, to: 1500, relation: true },
  );
  expect(territories).toHaveLength(2);
  expect(relations).toContainEqual(
    expect.objectContaining({
      subject: 'Joseon',
      object: '(Ming Dynasty)',
      type: 'nominal_vassal_of',
      from: 1400,
      to: 1500,
    }),
  );
});

it('stops at a relation that it does not understand', () => {
  expect(() => read({ name: '(Truce of A and B)', from: 1, to: 2, relation: true })).toThrow(
    'Unknown kind of relation',
  );
});

it('stops if the source changes the way it writes the file', () => {
  expect(() => [...readRecords(Buffer.from('{"type":"Feature"}'))]).toThrow('Unexpected line');
});
