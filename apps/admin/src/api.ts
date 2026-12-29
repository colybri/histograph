import type { Operation } from '@histograph/contracts/panel';

/** A refusal of the API, with the code that says why. */
export class ApiError extends Error {
  readonly code: string;
  /** Which field is wrong, if it is only one. */
  readonly column: string | undefined;
  constructor(code: string, message: string, column?: string) {
    super(message);
    this.code = code;
    this.column = column;
  }
}

async function post(path: string, body: object, signal?: AbortSignal) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal ?? null,
  });
  const answer = await response.json().catch(() => ({}));
  if (response.status === 429) throw new ApiError('TOO_MANY_REQUESTS', 'Too many requests');
  return { ok: response.ok, answer };
}

export async function ask<Result, Variables>(
  operation: Operation<Result, Variables>,
  variables: Variables,
  signal?: AbortSignal,
): Promise<Result> {
  const { ok, answer } = await post('/graphql', { query: operation, variables }, signal);
  const [error] = answer.errors ?? [];
  if (error) {
    const { code = 'UNKNOWN', column } = error.extensions ?? {};
    throw new ApiError(code, error.message, column);
  }
  if (!ok || !answer.data) throw new ApiError('UNKNOWN', 'The API did not answer');
  return answer.data;
}

/** Signing in and out, and passwords, which are not part of GraphQL. */
export async function authenticate(
  action: 'sign-in/email' | 'sign-out' | 'reset-password' | 'change-password',
  body: object = {},
): Promise<void> {
  const { ok, answer } = await post(`/auth/${action}`, body);
  if (!ok) throw new ApiError(answer.code ?? 'UNKNOWN', answer.message ?? 'The API did not answer');
}

/** A file with many changes. Returns the id to ask what has happened with it. */
export async function sendFile(file: File): Promise<string> {
  const type = /\.csv$/i.test(file.name) ? 'text/csv' : 'application/geo+json';
  const response = await fetch(`/batches?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': type },
    body: file,
  });
  const answer = await response.json().catch(() => ({}));
  if (response.status === 413) throw new ApiError('TOO_BIG', 'The file is too big');
  if (!response.ok || !answer.id) {
    throw new ApiError(answer.code ?? 'UNKNOWN', answer.message ?? 'The API did not answer');
  }
  return answer.id;
}
