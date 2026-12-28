import { expect, it } from 'vitest';
import { mergeStages } from '../src/merges.ts';
import type { Stage } from '../src/stages.ts';

const names = new Map(
  ['Kingdom', 'Republic', 'Empire'].map((name) => [name, { name, englishName: name }]),
);
const piece = (state: string, from: number, to: number) => ({ state, from, to });
const stage = (name: string, from: number, to: number, parent: number | null = null): Stage => ({
  ...{ name, englishName: name, from, to, parent, description: null, citation: null },
});
const summary = (...input: Parameters<typeof mergeStages>) =>
  mergeStages(...input).map(({ name, from, to, parent }) =>
    [name, from, to, ...(parent === null ? [] : [`in ${parent}`])].join(' '),
  );

it('gives one stage to each state, also to the one that stays', () => {
  const drawn = [
    ...[piece('Kingdom', 1, 40), piece('Kingdom', 51, 100), piece('Republic', 101, 200)],
    // The first one came back.
    ...[piece('Kingdom', 201, 210), piece('Empire', 211, 300)],
  ];
  expect(summary('Empire', drawn, names, new Map())).toEqual([
    ...['Kingdom 1 100', 'Republic 101 200', 'Kingdom 201 210', 'Empire 211 300'],
  ]);
});

it('keeps the stages that they had', () => {
  const drawn = [piece('Republic', 1, 100), piece('Empire', 101, 300)];
  const stages = new Map([
    ['Empire', [stage('Early', 91, 200), stage('Late', 201, 300)]],
    // Written with the inner one first, and one that no longer fits.
    ['Republic', [stage('War', 5, 6, 1), stage('Old', 1, 50), stage('New', 51, 100)]],
  ]);
  expect(summary('Empire', drawn, names, stages)).toEqual([
    ...['Early 91 200', 'Late 201 300', 'Republic 1 90'],
    ...['Old 1 50 in 2', 'War 5 6 in 3'],
  ]);
});

it('has one stage for two states in a row with the same name, and none if there is only one', () => {
  const same = new Map([...names, ['Realm', { name: 'Kingdom', englishName: 'Realm' }]]);
  const drawn = [piece('Kingdom', 1, 40), piece('Realm', 51, 100)];
  expect(summary('Realm', drawn, same, new Map())).toEqual([]);
  const longer = [...drawn, piece('Republic', 101, 200)];
  expect(summary('Realm', longer, same, new Map())).toEqual(['Kingdom 1 100', 'Republic 101 200']);
});

it('adds nothing for a state that has no years of its own', () => {
  const drawn = [piece('Empire', 1, 300), { state: 'Kingdom', from: 1, to: 0 }];
  expect(summary('Empire', drawn, names, new Map())).toEqual([]);
});
