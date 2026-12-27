import type { StateCardQuery } from '@histograph/contracts';
import { expect, it } from 'vitest';
import { groupRelations } from '../src/relations.tsx';

type Relation = NonNullable<StateCardQuery['entity']>['relations'][number];
const relation = (name: string, changes: Partial<Relation> = {}): Relation => ({
  ...{ typeCode: 'part_of', label: 'Formado por', from: 1, to: 100 },
  entity: { slug: name, name, kind: 'POLITY' },
  ...changes,
});

it('groups the relations of a year by what they mean', () => {
  const relations = [
    relation('Provincia'),
    relation('Otra provincia'),
    relation('Señor', { typeCode: 'vassal_of', label: 'Vasallo de' }),
    relation('Vasallo', { typeCode: 'vassal_of', label: 'Sus vasallos' }),
    relation('Imperio'),
    relation('Después', { from: 101, to: 200 }),
  ];
  const groups = groupRelations({ name: 'Imperio', relations }, 100);
  expect(groups.map(({ label, relations: r }) => [label, r.map((x) => x.entity.name)])).toEqual([
    ['Formado por', ['Provincia', 'Otra provincia']],
    ['Vasallo de', ['Señor']],
    ['Sus vasallos', ['Vasallo']],
  ]);
});
