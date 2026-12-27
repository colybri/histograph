import SchemaBuilder from '@pothos/core';

export interface Context {
  version: string;
}

const builder = new SchemaBuilder<{ Context: Context }>({});

builder.queryType({
  fields: (t) => ({
    version: t.string({
      nullable: false,
      description: 'Commit that this API was built from, or "development".',
      resolve: (_root, _args, context) => context.version,
    }),
  }),
});

export const schema = builder.toSchema();
