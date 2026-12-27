import { GraphQLError } from 'graphql';

/** The value of an argument is not allowed. */
export const BAD_INPUT = 'BAD_INPUT';
export const FORBIDDEN = 'FORBIDDEN';
export const TOO_EXPENSIVE = 'QUERY_TOO_EXPENSIVE';

export const fail = (code: string, message: string) =>
  new GraphQLError(message, { extensions: { code } });
/** `details` points at the row of a file: its column, and what is wrong there. */
export const badInput = (message: string, details: { column?: string; problem?: string } = {}) =>
  new GraphQLError(message, { extensions: { code: BAD_INPUT, ...details } });
