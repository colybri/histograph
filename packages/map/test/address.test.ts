import { expect, it } from 'vitest';
import { battleAddress, mapAddress, readBattle, readHidden, readYear } from '../src/address.ts';

it('goes from the map to the page of a battle, and back to its year and its place', () => {
  const page = new URL(battleAddress('batalla-de-cannas'), 'https://example.org');
  expect(page.pathname).toBe('/batalla');
  expect(readBattle(page.search)).toBe('batalla-de-cannas');
  expect(readBattle('')).toBeNull();

  const map = new URL(mapAddress({ from: -215, point: [16.15, 41.3] }), 'https://example.org');
  expect(map.href).toBe('https://example.org/?with=events&year=-216#6/41.3/16.15');
  expect(readYear(map.search)).toBe(-215);
  expect(readHidden(map.search)).not.toContain('events');
});
