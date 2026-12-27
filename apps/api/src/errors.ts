import { GraphQLError } from 'graphql';

/** The value of an argument is not allowed. */
export const BAD_INPUT = 'BAD_INPUT';
export const FORBIDDEN = 'FORBIDDEN';
export const TOO_EXPENSIVE = 'QUERY_TOO_EXPENSIVE';

export const fail = (code: string, message: string) =>
  new GraphQLError(message, { extensions: { code } });
export const badInput = (message: string) => fail(BAD_INPUT, message);
