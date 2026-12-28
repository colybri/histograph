import { expect, it } from 'vitest';
import type { EventParty } from '../src/data.ts';
import { byRole } from '../src/event-card.tsx';

it('groups who took part by what they did, attackers first', () => {
  const party = (role: EventParty['role'], name: string): EventParty => ({
    ...{ role, name, state: null, leaders: null, won: false },
  });
  const parties = [
    party('defender', 'Roma'),
    party('attacker', 'Cartago'),
    party('defender', 'Capua'),
  ];
  expect(byRole(parties).map(({ role, parties }) => [role, ...parties.map((p) => p.name)])).toEqual(
    [
      ['attacker', 'Cartago'],
      ['defender', 'Roma', 'Capua'],
    ],
  );
  expect(byRole([])).toEqual([]);
});
