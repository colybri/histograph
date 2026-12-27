import SchemaBuilder from '@pothos/core';
import ComplexityPlugin, { type ComplexityErrorFn } from '@pothos/plugin-complexity';
import { GraphQLError } from 'graphql';

export interface Context {
  version: string;
}

/**
 * What one operation may ask for. Each field costs 1, and the fields inside a list count once
 * per element: 10 unless the field says otherwise, so a list with a page size must declare it.
 */
const limits = { depth: 10, breadth: 200, complexity: 5000 };

export const TOO_EXPENSIVE = 'QUERY_TOO_EXPENSIVE';

export const complexity = {
  limit: limits,
  complexityError: ((kind, result) => {
    const measure = kind.toLowerCase() as keyof typeof limits;
    return new GraphQLError(
      `The query is too expensive: its ${measure} is ${result[measure]}, and the limit is ${limits[measure]}`,
      { extensions: { code: TOO_EXPENSIVE } },
    );
  }) satisfies ComplexityErrorFn,
};

const builder = new SchemaBuilder<{ Context: Context }>({
  plugins: [ComplexityPlugin],
  complexity,
});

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
