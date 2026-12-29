import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';

const year = (page: Page) => page.getByRole('status').filter({ hasText: /^\d+( a\. C\.)?$/ });
const slider = (page: Page) => page.getByRole('slider', { name: 'Año' });
const states = (page: Page) => page.getByRole('button', { name: /^Estados en este año/ });
/** Goes to the year that is written in its place. */
async function goTo(page: Page, chosen: string) {
  const field = page.getByRole('textbox', { name: 'Ir a un año' });
  await field.fill(chosen);
  await field.press('Enter');
}
/** The place of the map in the address, which the timeline does not cover. */
async function pressCentre(page: Page) {
  const map = page.getByRole('region', { name: 'Mapa de estados e imperios' });
  const [whole, bar] = await Promise.all([
    map.boundingBox(),
    page.locator('.atlas-bottom').boundingBox(),
  ]);
  if (!whole || !bar) throw new Error('The map is not there');
  await map.click({ position: { x: whole.width / 2, y: (whole.height - bar.height) / 2 } });
}

async function open(page: Page, address: string) {
  await page.goto(address);
  await expect(year(page)).toBeVisible();
}

test('shares a year and a place in the address', async ({ page }) => {
  await open(page, '/?year=-27#5/41/12');
  await expect(year(page)).toHaveText('27 a. C.');
  // 1 BC is followed by AD 1: there is no year 0.
  await goTo(page, '2');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Un año adelante' }).click();
  await expect(year(page)).toHaveText('1');
  await expect(page).toHaveURL(/\?year=1#5\/41\/12$/);
});

test('moves through time with the keyboard, and goes to a year', async ({ page }) => {
  await open(page, '/?year=1492');
  await slider(page).press('ArrowRight');
  await expect(year(page)).toHaveText('1493');
  await slider(page).press('PageDown');
  await expect(year(page)).toHaveText('1393');
  await slider(page).press('Home');
  await expect(year(page)).toHaveText('4000 a. C.');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '4000 a. C.');
  await expect(page.getByText('Hay muy pocos datos de esta época')).toBeVisible();

  await goTo(page, '1300');
  await expect(year(page)).toHaveText('1300 a. C.');
  await page.getByRole('button', { name: 'a. C.', exact: true }).click();
  await expect(year(page)).toHaveText('1300');
});

test('goes from one change of a border to the next one', async ({ page }) => {
  await open(page, '/?year=117');
  await drawn(page);
  await states(page).click();
  await page.getByRole('button', { name: 'Imperio romano', exact: true }).click();
  // The ones of the state that is open, which are behind the ruler.
  await expect(page.locator('.atlas-ruler rect')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Siguiente cambio de frontera' }).click();
  await expect(year(page)).toHaveText('127');
  await page.getByRole('button', { name: 'Cambio de frontera anterior' }).click();
  await expect(year(page)).toHaveText('117');
  // Without any state open, the ones of all of them.
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Siguiente cambio de frontera' }).click();
  await expect(year(page)).not.toHaveText('117');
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
  const panel = page.getByRole('heading', { name: 'Imperio romano' });
  // Before that there would be nothing to press, and the card that says so covers the map.
  await drawn(page);
  await pressCentre(page);
  await expect(panel).toBeVisible();

  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(panel).toBeHidden();
  await states(page).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Dinastía Han' }).click();
  await expect(page.getByRole('heading', { name: 'Dinastía Han' })).toBeVisible();
  // On a phone, the list where it was chosen does not stay over its card.
  await page.getByRole('button', { name: 'Ver su evolución' }).click({ trial: true });
  await expect(page).toHaveURL(/#[\d.]+\/3\d\.\d+\/1[01]\d/);
});

test('keeps what was typed before the page came to life', async ({ page }) => {
  await page.route('**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto('/?year=1500', { waitUntil: 'commit' });
  await page.getByRole('searchbox').fill('imperio inca');
  await expect(page.getByRole('button', { name: /^Imperio inca/ })).toBeVisible();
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
  await page.getByRole('button', { name: 'Ficha completa' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Cliopatria (CC BY 4.0)' }),
  ).toBeVisible();
  await expectAccessible(page);

  await search.fill('zzyzx');
  await expect(page.getByText('No hay ningún estado ni ciudad con ese nombre')).toBeVisible();
});

test('shows all that is known of a state in its extended card', async ({ page }) => {
  await open(page, '/?year=117');
  await states(page).click();
  await page.getByRole('button', { name: 'Imperio romano', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ciudades' })).toBeHidden();
  await page.getByRole('button', { name: 'Ficha completa' }).click();
  const parts = page.getByRole('navigation', { name: 'Partes de la ficha' });
  await parts.getByRole('button', { name: /^Ciudades \d+$/ }).click();
  const cities = page.getByRole('heading', { name: 'Ciudades' });
  await expect(cities).toBeFocused();
  await expect(cities).toBeInViewport();
  await expectAccessible(page);
  // Not even the last one takes the name and the buttons of the card away.
  await parts.getByRole('button', { name: 'Fuentes' }).click();
  await expect(page.getByRole('heading', { name: 'Fuentes' })).toBeInViewport();
  await expect(parts).toBeInViewport({ ratio: 1 });
  await parts.getByRole('button', { name: /^Ciudades \d+$/ }).click();

  // They stay while the years go by: the card does not jump.
  await page.getByRole('button', { name: 'Ver su evolución' }).click();
  await expect(year(page)).not.toHaveText('117');
  const isGone = page.waitForFunction(`!document.querySelector('.atlas-places')`, null, {
    timeout: 4000,
  });
  await expect(isGone).rejects.toThrow('Timeout');
  await page.getByRole('button', { name: 'Reducir la ficha' }).click();
  await expect(cities).toBeHidden();
});

test('plays the history of a state, with the rest of the map behind', async ({ page }) => {
  await open(page, '/?year=1000');
  await page.getByRole('searchbox').fill('reino de mari');
  await page.getByRole('button', { name: /^Reino de Mari/ }).click();
  // One of the states of our own, which come from other sources.
  await page.getByRole('button', { name: 'Ficha completa' }).click();
  await expect(page.getByRole('link', { name: 'Wikipedia' }).first()).toBeVisible();
  await expect(page.getByText('Mari, Syria')).toBeVisible();
  await page.getByRole('button', { name: 'Reducir la ficha' }).click();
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

  // Leaving it stops it, and so does closing the card.
  await start.click();
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  await start.click();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
});

test.describe('without the density of a phone', () => {
  // Seven times fewer points to draw, in a journey in which each step waits for the map.
  test.use({ deviceScaleFactor: 1 });

  test('follows a state through its evolution, until someone moves the map', async ({ page }) => {
    // With less to draw, because each step waits for a map that does not stop.
    await open(page, '/?year=117&without=cities,relief#4/20/-60');
    await drawn(page, { relief: false });
    await states(page).click();
    await page.getByRole('button', { name: 'Imperio romano', exact: true }).click();
    await page.getByRole('button', { name: `Velocidad ¼` }).click();
    await page.getByRole('button', { name: 'Ver su evolución' }).click();
    await expect(page.getByText('El mapa sigue a Imperio romano')).toBeVisible();
    // To the Mediterranean, from America.
    await expect(page).toHaveURL(/#[\d.]+\/[34]\d[\d.]*\/[12]?\d(\.|$)/);

    const again = page.getByRole('button', { name: 'Volver a seguir a Imperio romano' });
    await expect(again).toBeHidden();
    await page.getByRole('button', { name: 'Alejar' }).click();
    await expect(again).toBeVisible();
    // Moving the map does not stop the evolution. The rest does not need it to go on, and without a
    // graphics card each step waits for a map that never stops drawing.
    await page.getByRole('button', { name: 'Pausa' }).click();
    await again.click();
    await expect(page.getByText('El mapa sigue a Imperio romano')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(page.getByText('El mapa sigue a Imperio romano')).toBeHidden();
    await expect(again).toBeHidden();
  });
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

  await page.getByRole('button', { name: 'Capas' }).click();
  const cities = page.getByRole('button', { name: 'Ciudades' });
  await expect(cities).toHaveAttribute('aria-pressed', 'false');
  await expectAccessible(page);
  await cities.click();
  await expect.poll(() => loaded('cities')).toBe(true);
  await page.getByRole('button', { name: 'Zonas en disputa' }).click();
  await expect(page).toHaveURL(/without=disputes,relief/);
});

test('finds a city, and follows its name and its state through time', async ({ page }) => {
  await open(page, '/?year=1000');
  await page.getByRole('searchbox').fill('estambul');
  await page.getByRole('button', { name: /^Estambul \(ciudad\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Constantinopla' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Imperio bizantino' })).toBeVisible();
  await expectAccessible(page);

  await goTo(page, '1950');
  await expect(page.getByRole('heading', { name: 'Estambul' })).toBeVisible();
  await page.getByRole('button', { name: 'Turquía' }).click();
  await expect(page.getByRole('heading', { name: 'Turquía' })).toBeVisible();
  await page.getByRole('button', { name: 'Ficha completa' }).click();
  await page.getByRole('button', { name: 'Ankara' }).click();
  await expect(page.getByRole('heading', { name: 'Ankara' })).toBeVisible();
  await expect(year(page)).toHaveText('1950');
});

test('opens a city from the map', async ({ page }) => {
  await open(page, '/?year=1500#7/40.4168/-3.7038');
  await drawn(page);
  await pressCentre(page);
  await expect(page.getByRole('heading', { name: 'Madrid' })).toBeVisible();
});

test('says who holds and who claims a disputed land', async ({ page }) => {
  await open(page, '/?year=2000#6/23.5/-14.5');
  await drawn(page);
  await pressCentre(page);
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

test('changes the theme without loading the map again', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, '/?year=117#3.5/41/18');
  await page.getByRole('button', { name: 'Pasar al tema claro' }).click();
  await drawn(page);
  // The same picture that whoever arrives with the light theme sees.
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot('rome-117.png');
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

test('draws the dark theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, '/?year=117#3.5/41/18');
  await drawn(page);
  await expectAccessible(page);
  await expect(page).toHaveScreenshot('rome-117-dark.png');
});

test('welcomes whoever comes for the first time, and only then', async ({ page }) => {
  await page.goto('/');
  const skip = page.getByRole('button', { name: 'Saltar' });
  await expect(skip).toBeVisible();
  // It ends by itself, over a map that can already be used.
  await expect(skip).toBeHidden({ timeout: 15_000 });
  await expect(year(page)).toHaveText('117');
  await page.goto('/');
  await expect(year(page)).toBeVisible();
  await expect(skip).toBeHidden();

  await page.evaluate('localStorage.clear()');
  await page.goto('/');
  await skip.click();
  await expect(skip).toBeHidden();
  await expect(year(page)).toBeVisible();
});

test('goes straight to what an address shows', async ({ page }) => {
  await open(page, '/?year=1000');
  await expect(page.getByRole('button', { name: 'Saltar' })).toBeHidden();
});
