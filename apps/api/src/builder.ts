import type { Database } from '@histograph/db';
import SchemaBuilder from '@pothos/core';
import ComplexityPlugin, { type ComplexityErrorFn } from '@pothos/plugin-complexity';
import type { Program } from './api-keys.ts';
import type { Auth, Viewer } from './auth.ts';
import type { MultiPolygon } from './borders.ts';
import type { Loaders } from './entities.ts';
import { fail, TOO_EXPENSIVE } from './errors.ts';
import type { LineString } from './routes.ts';

/** Made anew for each request. */
export interface Context {
  version: string;
  database: Database;
  loaders: Loaders;
  auth: Auth;
  /** Who is asking. Always null in the persisted queries, because their answers are shared. */
  viewer: Viewer | null;
  /** The program that is asking, if it sends a key. Then there is no viewer. */
  program: Program | null;
}

/**
 * What one operation may ask for. Each field costs 1, and the fields inside a list count once
 * per element: 10 unless the field says otherwise, so a list with a page size must declare it.
 * The breadth counts the fields of every type of change, although each one is only of one.
 */
const limits = { depth: 10, breadth: 300, complexity: 5000 };

export const complexity = {
  limit: limits,
  complexityError: ((kind, result) => {
    const measure = kind.toLowerCase() as keyof typeof limits;
    return fail(
      TOO_EXPENSIVE,
      `The query is too expensive: its ${measure} is ${result[measure]}, and the limit is ${limits[measure]}`,
    );
  }) satisfies ComplexityErrorFn,
};

export const createBuilder = () =>
  new SchemaBuilder<{
    Context: Context;
    DefaultFieldNullability: false;
    // What a client sends is checked where it is used.
    Scalars: {
      MultiPolygon: { Input: unknown; Output: MultiPolygon };
      LineString: { Input: unknown; Output: LineString };
    };
  }>({
    plugins: [ComplexityPlugin],
    complexity,
    defaultFieldNullability: false,
  });
