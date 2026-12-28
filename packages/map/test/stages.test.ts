import { expect, it } from 'vitest';
import { type Stage, stagesIn } from '../src/stages.tsx';

const stage = (name: string, from: number, to: number, parent: number | null = null): Stage => ({
  ...{ name, from, to, parent, description: null, citation: null },
});

it('names the stages of a year, from the widest one', () => {
  const stages = [
    stage('Dominado', 284, 476, 2),
    stage('República', -508, -27),
    stage('Imperio', -26, 476),
    stage('Principado', -26, 283, 2),
  ];
  expect(stagesIn(stages, 117)).toEqual(['Imperio', 'Principado']);
  expect(stagesIn(stages, 300)).toEqual(['Imperio', 'Dominado']);
  expect(stagesIn(stages, -100)).toEqual(['República']);
  expect(stagesIn(stages, 500)).toEqual([]);
});
