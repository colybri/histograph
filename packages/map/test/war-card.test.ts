import { expect, it } from 'vitest';
import type { War, WarMember } from '../src/data.ts';
import { partsOf, sidesIn } from '../src/war-card.tsx';

const member = (state: string | null, from: number, to: number): WarMember => ({
  ...{ name: state ?? 'Otros', state, from, to, joined: null, withdrew: null },
});

it('says the side of each member in a year, also of the ones that change sides', () => {
  const sides = [
    {
      name: 'Aliados',
      won: true,
      members: [member('uk', 1939, 1945), member('italy', 1943, 1945)],
    },
    { name: 'Eje', won: false, members: [member('italy', 1940, 1943), member(null, 1939, 1945)] },
  ];
  const all = (year: number) => Object.fromEntries(sidesIn({ sides }, year));
  expect(all(1939)).toEqual({ uk: 1 });
  expect(all(1942)).toEqual({ uk: 1, italy: 2 });
  expect(all(1943)).toEqual({ uk: 1, italy: 1 });
  expect(all(1946)).toEqual({});
  // In any order of the sides.
  expect(sidesIn({ sides: sides.toReversed() }, 1943).get('italy')).toBe(2);
});

it('finds all that is part of a war, even if they are part of each other', () => {
  const war = (slug: string, parent: string | null) => ({ slug, parent }) as War;
  const wars = [
    war('punic', null),
    war('second', 'punic'),
    war('iberia', 'second'),
    war('x', null),
  ];
  expect([...partsOf(wars, 'punic')]).toEqual(['punic', 'second', 'iberia']);
  expect([...partsOf([war('a', 'b'), war('b', 'a')], 'a')]).toEqual(['a', 'b']);
});
