import { expect, test } from '@playwright/test';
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

test('the panel reaches the API and is accessible', async ({ page }) => {
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('status')).toHaveText('API conectada. Versión: e2e');
  await expectAccessible(page);
});

test('the panel says when the API does not answer', async ({ page }) => {
  await page.route('**/graphql', (route) => route.abort());
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('status')).toHaveText('La API no responde.');
});
