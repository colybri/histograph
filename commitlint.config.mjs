// Enforces docs/quality/commits.md.
const types = [
  'feat',
  'fix',
  'data',
  'docs',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
];
const scopes = [
  'web',
  'admin',
  'api',
  'worker',
  'domain',
  'contracts',
  'map',
  'db',
  'adr',
  'costs',
];

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'data-has-source': ({ type, raw }) => [
          type !== 'data' || /^Source: \S/m.test(raw),
          'data commits need a "Source: origin, licence" footer',
        ],
      },
    },
  ],
  rules: {
    'type-enum': [2, 'always', types],
    'scope-enum': [2, 'always', scopes],
    'header-max-length': [2, 'always', 72],
    // Links do not fit in 100 columns.
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
    'data-has-source': [2, 'always'],
  },
};
