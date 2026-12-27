// Used by `make test`. Runs inside the admin container, which reaches the others.
const checks = {
  'the site opens': async () => (await fetch('http://web:4321')).ok,
  'the API reaches the database': async () => (await fetch('http://api:3000/readyz')).ok,
  'the panel reaches the API': async () => {
    const response = await fetch('http://127.0.0.1:5173/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"query":"{ version }"}',
    });
    return Boolean((await response.json()).data?.version);
  },
};

for (const [name, check] of Object.entries(checks)) {
  const passed = await check().catch(() => false);
  console.log(`${passed ? 'ok' : 'FAILED'}: ${name}`);
  if (!passed) process.exitCode = 1;
}
