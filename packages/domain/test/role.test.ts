import { expect, it } from 'vitest';
import { hasRole, ROLES } from '../src/index.ts';

it('gives each role what the ones before it have', () => {
  const allowed = ROLES.map((role) => ROLES.filter((needed) => hasRole(role, needed)));
  expect(allowed).toEqual([['reader'], ['reader', 'editor'], ['reader', 'editor', 'admin']]);
});
