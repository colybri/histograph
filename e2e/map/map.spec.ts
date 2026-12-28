import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';

const year = (page: Page) => page.getByRole('status').filter({ hasText: /^\d+( a\. C\.)?$/ });
const slider = (page: Page) => page.getByRole('slider', { name: 'Año' });
const states = (page: Page) => page.getByText(/^Estados en este año/);

async function open(page: Page, address: string) {
  await page.goto(address);
  await expect(year(page)).toBeVisible();
}

test('shares a year and a place in the address', async ({ page }) => {
  await open(page, '/?year=-27#5/41/12');
  await expect(year(page)).toHaveText('27 a. C.');
  // 27 BC is followed, 27 years later, by AD 1: there is no year 0.
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '+10 años' }).click();
  for (let i = 0; i < 7; i++) await page.getByRole('button', { name: '+1 año' }).click();
  await expect(year(page)).toHaveText('1');
  await expect(page).toHaveURL(/\?year=1#5\/41\/12$/);
});

test('moves through time with the keyboard', async ({ page }) => {
  await open(page, '/?year=1492');
  await slider(page).press('ArrowRight');
  await expect(year(page)).toHaveText('1493');
  await slider(page).press('PageDown');
  await expect(year(page)).toHaveText('1393');
  await slider(page).press('Home');
  await expect(year(page)).toHaveText('4000 a. C.');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '4000 a. C.');
  await expect(page.getByText('Hay muy pocos datos de esta época')).toBeVisible();
});

test('goes to a year', async ({ page }) => {
  await open(page, '/');
  const form = page.getByRole('form', { name: 'Ir a un año' });
  await form.getByRole('spinbutton').fill('1300');
  await form.getByRole('combobox').selectOption('a. C.');
  await form.getByRole('button', { name: 'Ir' }).click();
  await expect(year(page)).toHaveText('1300 a. C.');
  await expect(page.getByText('Hay muy pocos datos de esta época')).toBeVisible();
});

test('plays and stops', async ({ page }) => {
  await open(page, '/?year=1900');
  await page.getByRole('button', { name: 'Reproducir' }).click();
  await expect(year(page)).not.toHaveText('1900');
  await page.getByRole('button', { name: 'Pausa' }).click();
  const stopped = await year(page).textContent();
  await page.waitForTimeout(700);
  await expect(year(page)).toHaveText(stopped ?? '');
});

test('says what is in a place, on the map and in the list', async ({ page }) => {
  // Far from any city, which would open instead.
  await open(page, '/?year=117#6/38.75/-2.5');
  await expect(states(page)).toBeVisible();
  const map = page.getByRole('region', { name: 'Mapa de estados e imperios' });
  const panel = page.getByRole('heading', { name: 'Imperio romano' });
  // The territories may still be on their way.
  await expect(async () => {
    await map.click();
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass();

  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(panel).toBeHidden();
  await states(page).click();
  await page.getByRole('button', { name: 'Dinastía Han' }).click();
  await expect(page.getByRole('heading', { name: 'Dinastía Han' })).toBeVisible();
  await expect(page).toHaveURL(/#[\d.]+\/3\d\.\d+\/1[01]\d/);
});

test('finds a state, goes to its time and shows where its borders come from', async ({ page }) => {
  await open(page, '/?year=1900');
  const search = page.getByRole('searchbox', { name: 'Buscar un estado o una ciudad' });
  await search.fill('aqueménida');
  await expect(
    page.getByRole('button', { name: /^Imperio aqueménida 550 – 327 a\. C\./ }),
  ).toBeVisible();
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Imperio aqueménida' })).toBeVisible();
  await expect(year(page)).toHaveText(/^\d+ a\. C\.$/);
  await page.getByText('De dónde sale esta frontera').click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Cliopatria (CC BY 4.0)' }),
  ).toBeVisible();
  await expectAccessible(page);

  await search.fill('zzyzx');
  await expect(page.getByText('No hay ningún estado ni ciudad con ese nombre')).toBeVisible();
});

test('plays the history of a state, with the rest of the map behind', async ({ page }) => {
  await open(page, '/?year=1000');
  await page.getByRole('searchbox').fill('reino de mari');
  await page.getByRole('button', { name: /^Reino de Mari/ }).click();
  const start = page.getByRole('button', { name: 'Ver su evolución' });
  await start.click();
  await expect(page.getByRole('button', { name: 'Pausa' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salir de la evolución' })).toBeVisible();
  await expectAccessible(page);
  // It has two borders, with centuries between them that are skipped. It ends by itself in its last
  // year, with its card still open.
  await expect(year(page)).toHaveText('1831 a. C.');
  await expect(start).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();

  await start.click();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
});

test('only loads the layers that are on', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  const loaded = (name: string) => asked.some((path) => path.includes(`/tiles/${name}`));
  await open(page, '/?year=2000&without=cities,relief');
  await expect(states(page)).toBeVisible();
  await expect.poll(() => loaded('disputes')).toBe(true);
  expect(loaded('cities')).toBe(false);
  expect(loaded('relief')).toBe(false);

  await page.getByText('Capas').click();
  await expect(page.getByLabel('Ciudades')).not.toBeChecked();
  await expectAccessible(page);
  await page.getByLabel('Ciudades').check();
  await expect.poll(() => loaded('cities')).toBe(true);
  await page.getByLabel('Zonas en disputa').uncheck();
  await expect(page).toHaveURL(/without=disputes,relief/);
});

test('goes from a state to the ones that it is related to', async ({ page }) => {
  await open(page, '/?year=1301');
  await page.getByRole('searchbox').fill('reino de francia');
  await page.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await page.getByRole('button', { name: 'Condado de Flandes' }).click();
  await expect(page.getByRole('heading', { name: 'Condado de Flandes' })).toBeVisible();
  await expect(year(page)).toHaveText('1301');
});

test('finds a city, and follows its name and its state through time', async ({ page }) => {
  await open(page, '/?year=1000');
  await page.getByRole('searchbox').fill('estambul');
  await page.getByRole('button', { name: /^Estambul \(ciudad\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Constantinopla' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imperio bizantino' })).toBeVisible();
  await expectAccessible(page);

  const form = page.getByRole('form', { name: 'Ir a un año' });
  await form.getByRole('spinbutton').fill('1950');
  await form.getByRole('button', { name: 'Ir' }).click();
  await expect(page.getByRole('heading', { name: 'Estambul' })).toBeVisible();
  await page.getByRole('button', { name: 'Turquía' }).click();
  await expect(page.getByRole('heading', { name: 'Turquía' })).toBeVisible();
  await page.getByRole('button', { name: 'Ankara' }).click();
  await expect(page.getByRole('heading', { name: 'Ankara' })).toBeVisible();
  await expect(year(page)).toHaveText('1950');
});

test('opens a city from the map', async ({ page }) => {
  await open(page, '/?year=1500#7/40.4168/-3.7038');
  await drawn(page);
  await page.getByRole('region', { name: 'Mapa de estados e imperios' }).click();
  await expect(page.getByRole('heading', { name: 'Madrid' })).toBeVisible();
});

test('shows an ancient state of our own, and where its extent comes from', async ({ page }) => {
  await open(page, '/?year=-2050');
  await page.getByRole('searchbox').fill('dinastía de ur');
  await page.getByRole('button', { name: /^Tercera dinastía de Ur/ }).click();
  await expect(page.getByRole('heading', { name: 'Tercera dinastía de Ur' })).toBeVisible();
  await page.getByText('De dónde sale esta frontera').click();
  await expect(page.getByRole('link', { name: 'Wikipedia' }).first()).toBeVisible();
  await expect(page.getByText('Third Dynasty of Ur')).toBeVisible();
});

test('says who holds and who claims a disputed land', async ({ page }) => {
  await open(page, '/?year=2000#6/23.5/-14.5');
  await drawn(page);
  await page.getByRole('region', { name: 'Mapa de estados e imperios' }).click();
  await expect(page.getByRole('heading', { name: 'Sahara Occidental' })).toBeVisible();
  await expect(page.getByText('Zona en disputa, desde 1976')).toBeVisible();
  await expect(page.getByText('República Árabe Saharaui Democrática')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Marruecos' }).click();
  await expect(page.getByRole('heading', { name: 'Marruecos' })).toBeVisible();

  await states(page).click();
  await page.getByRole('button', { name: 'Triángulo de Halaib' }).click();
  await expect(page.getByRole('heading', { name: 'Triángulo de Halaib' })).toBeVisible();
});

test('keeps working when the API does not answer', async ({ page }) => {
  await page.route('**/graphql/**', (route) => route.abort());
  await open(page, '/?year=117');
  await page.getByRole('searchbox').fill('roma');
  await expect(page.getByText('La búsqueda no responde')).toBeVisible();
  await states(page).click();
  await page.getByRole('button', { name: 'Dinastía Han' }).click();
  await expect(page.getByRole('heading', { name: 'Dinastía Han' })).toBeVisible();
  await expect(page.getByText('No se ha podido cargar el resto de la ficha')).toBeVisible();
});

test('is accessible', async ({ page }) => {
  await open(page, '/?year=1500');
  await states(page).click();
  await expectAccessible(page);
});

/** Everything asked for is drawn. The relief comes last, and its source is named with it. */
async function drawn(page: Page, { relief } = { relief: true }) {
  await expect(states(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mapterhorn' })).toHaveCount(relief ? 1 : 0);
  await expect(page.locator('.atlas-map')).toHaveAttribute('aria-busy', 'false');
}

// Its shadows are too soft for the screenshots below to miss them.
test('draws the relief, and works without it', async ({ page }) => {
  const address = '/?year=1500#5/46/10';
  await page.route('**/relief.json', (route) => route.abort());
  await open(page, address);
  await drawn(page, { relief: false });
  const flat = await page.locator('.atlas-map').screenshot();

  await page.unroute('**/relief.json');
  await page.reload();
  await drawn(page);
  const shaded = await page.locator('.atlas-map').screenshot();
  // The shadows are hard to compress.
  expect(shaded.length).toBeGreaterThan(flat.length * 1.2);
});

// If a change is intended: pnpm test:local --update-snapshots
for (const [name, address] of [
  ['rome-117', '/?year=117#3.5/41/18'],
  ['europe-1500', '/?year=1500#4.5/48/10'],
  ['world-1900', '/?year=1900#1.5/25/20'],
] as const) {
  test(`draws ${name}`, async ({ page }) => {
    await open(page, address);
    await drawn(page);
    await expect(page).toHaveScreenshot(`${name}.png`);
  });
}
