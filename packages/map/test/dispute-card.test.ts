import { expect, it } from 'vitest';
import type { Party } from '../src/data.ts';
import { partiesOf } from '../src/dispute-card.tsx';

const party = (role: Party['role'], name: string, from: number, to: number): Party => ({
  ...{ role, name, from, to, state: null },
});

it('names the parties of each year, and leaves out the roles that nobody has', () => {
  const parties = [
    party('controls', 'Reino Unido', 1962, 1965),
    party('controls', 'Guyana', 1966, 2024),
    party('claims', 'Venezuela', 1962, 2024),
  ];
  const names = (year: number) =>
    partiesOf({ parties }, year).map((group) => [group.role, ...group.parties.map((p) => p.name)]);
  expect(names(1965)).toEqual([
    ['controls', 'Reino Unido'],
    ['claims', 'Venezuela'],
  ]);
  expect(names(1966)[0]).toEqual(['controls', 'Guyana']);
  expect(partiesOf({ parties: parties.slice(2) }, 2000).map(({ role }) => role)).toEqual([
    'claims',
  ]);
});
