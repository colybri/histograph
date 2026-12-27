/**
 * Fails if the published GraphQL schema is out of date, or if it breaks clients
 * of the version in main. Usage: node scripts/check-schema.ts [base ref]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CriticalityLevel, diff } from '@graphql-inspector/core';
import { buildSchema } from 'graphql';

const file = 'packages/contracts/schema.graphql';
const base = process.argv[2] ?? 'origin/main';

const run = (command: string, args: string[]) => execFileSync(command, args, { encoding: 'utf8' });

const published = readFileSync(file, 'utf8');
if (run('node', ['apps/api/src/print-schema.ts']) !== published) {
  console.error(`${file} is out of date. Run: pnpm schema:write`);
  process.exit(1);
}

// Resolving the ref first tells a missing ref, an error, from a missing file.
run('git', ['rev-parse', '--verify', `${base}^{commit}`]);
if (!run('git', ['ls-tree', '--name-only', base, file])) {
  console.log(`${base} has no published schema yet`);
  process.exit(0);
}

const changes = await diff(
  buildSchema(run('git', ['show', `${base}:${file}`])),
  buildSchema(published),
);
for (const { criticality, message } of changes) console.log(`${criticality.level}: ${message}`);
if (changes.some(({ criticality }) => criticality.level === CriticalityLevel.Breaking)) {
  console.error('The change breaks API clients. Deprecate the field before removing it.');
  process.exit(1);
}
