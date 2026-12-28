import { expect, it } from 'vitest';
import { readStages } from '../src/stages.ts';

const stage = (name: string, from: number, to: number, parent?: number) => ({
  ...{ name, englishName: name, from, to, parent },
});

it('takes stages inside others, and the same years at different levels', () => {
  const stages = [stage('Empire', 1, 100), stage('Early', 1, 50, 0), stage('Late', 51, 100, 0)];
  expect(readStages(stages).map(({ parent }) => parent)).toEqual([null, 0, 0]);
});

it.each([
  ['shares years', [stage('A', 1, 50), stage('B', 50, 100)]],
  ['shares years', [stage('A', 1, 100), stage('B', 1, 60, 0), stage('C', 60, 90, 0)]],
  ['goes out of', [stage('A', 1, 50), stage('B', 40, 51, 0)]],
  ['is inside itself', [stage('A', 1, 50, 1), stage('B', 1, 50, 0)]],
  ['not in the list', [stage('A', 1, 50, 3)]],
  ['ends before', [stage('A', 50, 1)]],
  ['needs both names', [stage(' ', 1, 50)]],
])('rejects one that %s', (why, stages) => {
  expect(() => readStages(stages)).toThrow(why);
});
