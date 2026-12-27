// Checks production the way a visitor reaches it. Usage: check.mjs <domain> [expected version]
const [domain, version] = process.argv.slice(2);
if (!domain) throw new Error('Usage: check.mjs <domain> [expected version]');

const request = async (url, options) => {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  return response;
};

const checks = {
  site: () => request(`https://${domain}/`),
  panel: () => request(`https://admin.${domain}/`),
  'API and database': () => request(`https://api.${domain}/readyz`),
  'API through the panel': async () => {
    const response = await request(`https://admin.${domain}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ version }' }),
    });
    const { data } = await response.json();
    if (version && data.version !== version) throw new Error(`it runs ${data.version}`);
  },
};

const ATTEMPTS = 6;
for (const [name, check] of Object.entries(checks)) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await check();
      console.log(`ok: ${name}`);
      break;
    } catch (error) {
      if (attempt === ATTEMPTS) {
        console.error(`FAILED: ${name}: ${error.cause?.message ?? error.message}`);
        process.exitCode = 1;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
}
