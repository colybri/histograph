import type { Database } from '@histograph/db';
import SchemaBuilder from '@pothos/core';
import ComplexityPlugin, { type ComplexityErrorFn } from '@pothos/plugin-complexity';
import { GraphQLError } from 'graphql';
import type { Auth, Viewer } from './auth.ts';
import type { Loaders } from './entities.ts';

/** Made anew for each request. */
export interface Context {
  version: string;
  database: Database;
  loaders: Loaders;
  auth: Auth;
  /** Who is asking. Always null in the persisted queries, because their answers are shared. */
  viewer: Viewer | null;
}

/**
 * What one operation may ask for. Each field costs 1, and the fields inside a list count once
 * per element: 10 unless the field says otherwise, so a list with a page size must declare it.
 */
const limits = { depth: 10, breadth: 200, complexity: 5000 };

export const TOO_EXPENSIVE = 'QUERY_TOO_EXPENSIVE';
/** The value of an argument is not allowed. */
export const BAD_INPUT = 'BAD_INPUT';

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

export const createBuilder = () =>
  new SchemaBuilder<{ Context: Context; DefaultFieldNullability: false }>({
    plugins: [ComplexityPlugin],
    complexity,
    defaultFieldNullability: false,
  });
