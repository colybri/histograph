import { gzipSync } from 'node:zlib';
import { expect, type Route, test } from '@playwright/test';
import { expectAccessible } from './accessible.ts';

// The map itself is tested with the real data, in e2e/map.
test('the site says when the map does not load, and lets try again', async ({ page }) => {
  let attempts = 0;
  await page.route('**/manifest.json', (route) => {
    attempts += 1;
    return route.abort();
  });
  await page.goto('http://127.0.0.1:4321');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Histograph');
  await expect(page.getByRole('alert')).toContainText('No se ha podido cargar el mapa');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect.poll(() => attempts).toBe(2);
});

test('the site follows the theme of the system until the visitor chooses one', async ({ page }) => {
  await page.route('**/manifest.json', (route) => route.abort());
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('http://127.0.0.1:4321');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('alert')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Pasar al tema claro' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Pasar al tema oscuro' })).toBeVisible();

  // The choice also holds in the rest of the pages.
  await page.goto('http://127.0.0.1:4321/fuentes');
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('the site names its sources with the notices that they ask for', async ({ page }) => {
  await page.goto('http://127.0.0.1:4321/fuentes');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fuentes y licencias');
  for (const notice of ['CC BY 4.0', 'produced using Copernicus WorldDEM-30', 'R 8JHs 131']) {
    await expect(page.getByRole('main')).toContainText(notice, { ignoreCase: true });
  }
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Volver al mapa' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Histograph');
});

test('the page of a battle draws its ground in 3D, and also works without it', async ({ page }) => {
  const point = [16.15, 41.3];
  const date = { year: -215, month: 8, day: 2 };
  const party = { state: null, leaders: null, won: false };
  const events = [
    {
      ...{ slug: 'cannas', name: 'Batalla de Cannas', kind: 'battle', forms: ['land'], point },
      ...{ first: date, last: date, approximate: false, calendar: 'julian', from: -215, to: -215 },
      ...{ place: null, result: 'Victoria cartaginesa', war: null, siege: null },
      parties: [{ ...party, role: 'attacker', name: 'Cartago', won: true }],
      ...{ source: 'Polibio', reference: null },
    },
  ];
  const source = { title: 'Mapterhorn', url: 'https://example.org', license: '', attribution: '' };
  const ground = { tiles: 'terrain/1.pmtiles', low: 0, high: 400, sea: false };
  const terrain = { minZoom: 9, maxZoom: 12, source, places: { '16.15,41.3': ground } };
  await page.route('**/tiles/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/manifest.json'))
      return route.fulfill({ json: { events: 'events/1.json' } });
    if (path.endsWith('/events/1.json')) return route.fulfill({ json: events });
    return route.fulfill({ status: 404 });
  });
  await page.goto('http://127.0.0.1:4321/batalla?event=cannas');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batalla de Cannas');
  await expect(page).toHaveTitle('Batalla de Cannas · Histograph');
  await expect(page.getByText('Batalla terrestre, 2 de agosto de 216 a. C.')).toBeVisible();
  await expect(page.getByText('todavía no está preparado')).toBeVisible();

  await page.route('**/terrain.json', (route) => route.fulfill({ json: terrain }));
  // An empty archive: the ground is flat, but all of it is drawn.
  await page.route('**/terrain/1.pmtiles', (route) => fulfillRange(route, emptyArchive()));
  await page.reload();
  const map = page.getByRole('region', { name: 'Terreno alrededor del lugar' });
  await expect(map).toBeVisible();
  const in3d = page.getByRole('button', { name: 'En 3D' });
  await expect(in3d).toBeEnabled();
  await in3d.click();
  await expect(in3d).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Girar a la derecha' }).click();
  await expectAccessible(page);

  await page.goto('http://127.0.0.1:4321/batalla?event=nothing');
  await expect(page.getByText('No hay ninguna batalla ni asedio')).toBeVisible();
});

/** A PMTiles file with no tiles. */
function emptyArchive(): Buffer {
  const [directory, metadata] = [gzipSync(Uint8Array.of(0)), gzipSync('{}')];
  const header = Buffer.alloc(127);
  header.write('PMTiles', 'latin1');
  header.writeUInt8(3, 7);
  const end = header.length + directory.length + metadata.length;
  const sizes = [127, directory.length, 127 + directory.length, metadata.length, end, 0, end, 0];
  for (const [i, size] of sizes.entries()) header.writeBigUInt64LE(BigInt(size), 8 + i * 8);
  // Clustered, with its directories in gzip and its tiles in WebP, from zoom 0 to 12.
  header.set([1, 2, 1, 4, 0, 12], 96);
  return Buffer.concat([header, directory, metadata]);
}

function fulfillRange(route: Route, file: Buffer) {
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range ?? '') ?? [];
  const body = file.subarray(Number(from ?? 0), Number(to ?? file.length) + 1);
  return route.fulfill({
    status: 206,
    headers: { etag: '"1"', 'access-control-allow-origin': '*' },
    contentType: 'application/vnd.pmtiles',
    body,
  });
}

// Everything behind the door is tested with a database, in e2e/panel.
test('the panel asks who you are and is accessible', async ({ page }) => {
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('form', { name: 'Entrar' })).toBeVisible();
  await expectAccessible(page);
});

test('the panel has the same two themes as the site', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('http://127.0.0.1:5173');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('form', { name: 'Entrar' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Pasar al tema claro' }).click();
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('the panel says when the API does not answer, and lets try again', async ({ page }) => {
  await page.route('**/graphql', (route) => route.abort());
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('alert')).toContainText('La API no responde.');
  await page.unroute('**/graphql');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('form', { name: 'Entrar' })).toBeVisible();
});
