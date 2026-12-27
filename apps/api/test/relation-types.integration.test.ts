import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
let admin: string;
let editor: string;

beforeAll(async () => {
  panel = await startPanel();
  admin = (await panel.enter('grace', 'admin')).cookie;
  editor = (await panel.enter('emma', 'editor')).cookie;
  await panel.database
    .insertInto('entity')
    .values(
      ['rome', 'carthage'].map((slug) => ({
        ...{ id: crypto.randomUUID(), kind: 'polity', slug, status: 'published' as const },
      })),
    )
    .execute();
});
afterAll(() => panel?.close());

const add = async (cookie: string, variables: object) => {
  const answer = await panel.ask(
    `mutation ($name: String!, $inverse: String, $subject: EntityKind!, $object: EntityKind!) {
      addRelationType(name: $name, inverse: $inverse, subject: $subject, object: $object) {
        code name inverse custom type
      }
    }`,
    cookie,
    {},
    { subject: 'POLITY', object: 'POLITY', ...variables },
  );
  return answer.data?.addRelationType ?? code(answer);
};
const remove = async (type: string) => {
  const answer = await panel.ask(`mutation { deleteRelationType(code: "${type}") }`, admin);
  return answer.data?.deleteRelationType ?? code(answer);
};

it('lets administrators add types, with a code of their own', async () => {
  const name = ' Comerció  con ';
  expect(await add(editor, { name })).toBe('FORBIDDEN');
  expect(await add(admin, { name })).toEqual({
    ...{ code: 'comercio_con', name: 'Comerció con', inverse: 'Comerció con' },
    ...{ custom: true, type: 'OTHER' },
  });
  expect(await add(admin, { name: 'Comercio con' })).toBe('TYPE_EXISTS');
  expect(await add(admin, { name: '…' })).toBe('BAD_INPUT');
  expect(await add(admin, { name: 'Sede de', object: 'CITY' })).toBe('BAD_INPUT');
  expect(
    await add(admin, { name: 'Sede de', inverse: 'Sus sedes', subject: 'CITY' }),
  ).toMatchObject({ code: 'sede_de', inverse: 'Sus sedes' });
  const { data } = await panel.ask('{ relationTypes { code custom name } }');
  expect(data.relationTypes).toHaveLength(10);
  expect(data.relationTypes[0]).toMatchObject({ custom: false, name: 'Aliado de' });
});

it('uses them in changes, and then they cannot be deleted', async () => {
  expect(await add(admin, { name: 'Tributario de', inverse: 'Sus tributarios' })).toBeTruthy();
  const save = async (type: object) => {
    const answer = await panel.ask(
      `mutation ($change: RelationChangeInput!) {
        saveRelationChange(change: $change) {
          ... on RelationChange { type typeCode typeName }
        }
      }`,
      editor,
      {},
      {
        change: {
          ...{ subject: 'carthage', object: 'rome', from: 1, to: 2, holds: true, ...type },
          source: { title: 'An atlas', locator: '' },
        },
      },
    );
    return answer.data?.saveRelationChange ?? code(answer);
  };
  expect(await save({ typeCode: 'tributario_de' })).toEqual({
    ...{ type: 'OTHER', typeCode: 'tributario_de', typeName: 'Tributario de' },
  });
  // The clients from before the codes still work.
  expect(await save({ type: 'VASSAL_OF' })).toMatchObject({ typeCode: 'vassal_of' });
  expect(await save({ type: 'OTHER' })).toBe('BAD_INPUT');
  expect(await save({})).toBe('BAD_INPUT');

  expect(await remove('tributario_de')).toBe('TYPE_IN_USE');
  expect(await remove('part_of')).toBe('BAD_INPUT');
  expect(await remove('sede_de')).toBe('sede_de');
});
