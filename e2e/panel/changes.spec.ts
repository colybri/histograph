import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, openForm, signIn } from './access.ts';

const PANEL = process.env.PANEL_URL ?? 'http://localhost:5173';
const map = (page: Page) => page.getByRole('region', { name: 'Mapa de estados e imperios' });
const drawn = (page: Page) => page.getByText('Hay fronteras dibujadas.');
const row = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(`^${name}`) });

/** Opens a part of a form that begins folded. */
const unfold = (part: Locator) => part.locator('summary').first().click();
const fold = (page: Page, name: string) => page.getByRole('group', { name, exact: true });

const comparison = (page: Page) => page.getByRole('region', { name: 'Antes y después' });

test.beforeEach(async ({ page }, { project, testId }) => {
  const email = `${Date.now().toString(36)}-${testId}-${project.name}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Cambios' }).click();
  // The page before has the same finder.
  await expect(page.getByRole('heading', { name: 'Cambios', exact: true })).toBeVisible();
});

async function open(page: Page, name: string) {
  await openForm(page, name);
  await mapReady(page);
}
async function mapReady(page: Page) {
  await expect(page.locator('.editor-map[data-ready=true][aria-busy=false]')).toBeVisible();
}

/** A triangle around the middle of the map. */
async function drawTriangle(page: Page) {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('There is no map');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  for (const [right, down] of [
    [0, -70],
    [70, 50],
    [-70, 50],
    [0, -70],
  ] as const) {
    await page.mouse.move(x + right, y + down);
    await page.mouse.click(x + right, y + down);
  }
}

test('changes the borders of a state, starting from the ones it has', async ({ page }) => {
  await open(page, 'Cambiar un estado');
  await page.getByLabel('Buscar un estado').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await page.getByLabel('Primer año', { exact: true }).fill('117');
  await page.getByLabel('Último año', { exact: true }).fill('120');
  await page.getByRole('button', { name: 'Copiar las fronteras de Imperio romano en 117' }).click();
  await expect(drawn(page)).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByLabel('Título')).toBeFocused();
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Imperio romano' })).toBeVisible();
  await expect(page.getByLabel('Último año', { exact: true })).toHaveValue('120');
  await expect(drawn(page)).toBeVisible();
});

test('goes to the state that someone looks for, and asks before losing it', async ({ page }) => {
  await open(page, 'Cambiar un estado');
  await page.getByLabel('Buscar un estado').fill('imperio inca');
  await page
    .getByRole('button', { name: /^Imperio inca/ })
    .first()
    .click();
  // It was not there in the year that the page opens with.
  await expect(page.getByLabel('Primer año', { exact: true })).not.toHaveValue('1');
  await page.getByRole('button', { name: /^Copiar las fronteras de Imperio inca/ }).click();
  await expect(drawn(page)).toBeVisible();

  const leave = page.getByRole('link', { name: 'Volver a los cambios' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await leave.click();
  await expect(drawn(page)).toBeVisible();
  await expect(page).toHaveURL(/cambios\/estado$/);
  page.once('dialog', (dialog) => dialog.accept());
  await leave.click();
  await expect(page.getByRole('heading', { name: 'Cambios', exact: true })).toBeVisible();
});

test('does not change the years under the hands of whoever writes them', async ({ page }) => {
  // The panel takes a while to know which years to propose.
  let answer = () => {};
  const asked = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/graphql', async (route, request) => {
    if (request.postData()?.includes('largest')) await asked;
    await route.continue();
  });
  await open(page, 'Cambiar un estado');
  await page.getByLabel('Buscar un estado').fill('reino de francia');
  const question = page.waitForRequest((request) => !!request.postData()?.includes('largest'));
  await page.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await question;
  const first = page.getByLabel('Primer año', { exact: true });
  await first.selectText();
  const answered = page.waitForResponse(
    (response) => !!response.request().postData()?.includes('largest'),
  );
  answer();
  await answered;
  // It asks for the borders of the years that it would propose once it has them.
  await page.waitForLoadState('networkidle');
  await first.pressSequentially('1010');
  await expect(first).toHaveValue('1010');
});

test('changes the borders and the relations of a state from its card', async ({ page }) => {
  await page
    .getByLabel('Buscar un estado, una región, una ciudad o un yacimiento')
    .fill('reino de francia');
  await page.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await expect(page.getByRole('heading', { name: 'Reino de Francia' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nombres' })).toContainText('Kingdom of France');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Editar: Formado por Condado de Champaña' }).click();
  await expect(page.getByText('Has elegido Condado de Champaña')).toBeVisible();
  await expect(page.getByText('Has elegido Reino de Francia')).toBeVisible();
  await expect(page.getByLabel('Primer año', { exact: true })).toHaveValue('990');
  // Nobody has written anything yet, so it does not ask.
  await page.getByRole('link', { name: 'Volver a la ficha' }).click();
  await expect(page.getByRole('heading', { name: 'Reino de Francia' })).toBeVisible();

  await page.getByRole('link', { name: 'Editar: 1010 – 1017' }).click();
  await expect(drawn(page)).toBeVisible();
  await expect(page.getByLabel('Último año', { exact: true })).toHaveValue('1017');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  // It says so when what someone has saved is what the map already has.
  await expect(comparison(page)).toContainText('En esos años es el mismo terreno.');
  await page.reload();
  await page.getByRole('link', { name: 'Ficha de Reino de Francia' }).click();
  await expect(page.getByRole('region', { name: 'Cambios' })).toContainText('1010 – 1017');
  const parts = page.getByRole('navigation', { name: 'Partes de la ficha' });
  await parts.getByRole('button', { name: 'Relaciones' }).click();
  await expect(page.getByRole('heading', { name: 'Relaciones' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Relaciones' })).toBeInViewport();
});

test('compares what a change does with what the map has', async ({ page }) => {
  await open(page, 'Cambiar un estado');
  await page.getByLabel('Buscar un estado').fill('reino de francia');
  await page.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await page.getByLabel('Primer año', { exact: true }).fill('1010');
  await page.getByLabel('Último año', { exact: true }).fill('1020');
  await page.getByText('Pegar un GeoJSON').click();
  const square = '[[[0,44],[8,44],[8,48],[0,48],[0,44]]]';
  await page
    .getByLabel('GeoJSON', { exact: true })
    .fill(`{"type":"Polygon","coordinates":${square}}`);
  await page.getByRole('button', { name: 'Usar este GeoJSON' }).click();
  await expect(drawn(page)).toBeVisible();
  const source = `Un atlas ${Date.now().toString(36)}`;
  await page.getByLabel('Título').fill(source);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(comparison(page)).toContainText(/Gana [\d.]+ km²/);
  const address = page.url();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, 'Reino de Francia').first()).toBeVisible();

  // Not from the list, where the other tests also change this state.
  await page.goto(address);
  await expect(page.getByLabel('Título')).toHaveValue(source);
  await expect(comparison(page).getByRole('row')).toHaveCount(3);
  await expect(comparison(page)).toContainText(/Pierde [\d.]+ km²/);
  await comparison(page).getByRole('combobox').selectOption('1018 – 1020');
  await expect(comparison(page)).toContainText(/Gana [\d.]+ km²/);
  await expectAccessible(page);
  await page.getByLabel('Comentario').fill('Solo era una prueba');
  await page.getByRole('button', { name: 'Rechazar' }).click();
  await expect(row(page, 'Reino de Francia').first()).toBeVisible();
});

test('draws a new state, and deletes the draft', async ({ page }) => {
  // Without a graphics card the map draws each click slowly, and more so on a busy machine.
  test.setTimeout(120_000);
  await open(page, 'Cambiar un estado');
  const name = `Tartessos ${Date.now().toString(36)}`;
  await page.getByLabel('Uno nuevo').check();
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Nombre en inglés').fill('Tartessos');
  await page.getByLabel('Primer año', { exact: true }).fill('900');
  await page.getByLabel('Era: Primer año').selectOption('a. C.');
  await page.getByLabel('Último año', { exact: true }).fill('550');
  await page.getByLabel('Era: Último año').selectOption('a. C.');
  await page.getByLabel('Título').fill('Un atlas');

  await page.getByLabel('Añadir terreno').check();
  await map(page).scrollIntoViewIfNeeded();
  await drawTriangle(page);
  await expect(drawn(page)).toBeVisible();
  await page.getByLabel('Quitar terreno').check();
  await map(page).scrollIntoViewIfNeeded();
  await drawTriangle(page);
  await expect(page.getByText('Todavía no hay fronteras.')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(drawn(page)).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();

  await page.goto(`${PANEL}/#/cambios`);
  await expect(row(page, name)).toContainText('900 a. C. – 550 a. C.');
  await expect(row(page, name)).toContainText('Borrador');
  await expectAccessible(page);
  await page.getByRole('button', { name: `Borrar: ${name}` }).click();
  await page.getByRole('button', { name: `¿Borrar del todo?: ${name}` }).click();
  await expect(row(page, name)).toHaveCount(0);
});

test('proposes a region and chooses the state that had it', async ({ page }) => {
  await open(page, 'Cambiar una región');
  const name = `Blois ${Date.now().toString(36)}`;
  await page.getByLabel('Una nueva').check();
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Nombre en inglés').fill('Blois');
  await page.getByText('Pegar un GeoJSON').click();
  const ring = '[[1,47],[2,47],[2,48],[1,48],[1,47]]';
  await page
    .getByLabel('GeoJSON', { exact: true })
    .fill(`{"type":"Polygon","coordinates":[${ring}]}`);
  await page.getByRole('button', { name: 'Usar este GeoJSON' }).click();
  await expect(drawn(page)).toBeVisible();
  await page.getByLabel('Título').fill('Un atlas');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(row(page, name)).toContainText('Región nueva');

  await openForm(page, 'Cambiar una relación');
  await page.getByLabel('Tipo de relación').selectOption('Controlada de hecho por');
  await expect(page.getByLabel('Buscar una región')).toBeVisible();
  await expect(page.getByLabel('Controlada de hecho por (estado)')).toBeVisible();
});

test('turns a state into a region', async ({ page }) => {
  await openForm(page, 'Convertir en estado, región o cultura arqueológica');
  await page.getByLabel('Buscar un estado o una región').fill('condado de blois');
  await page.getByRole('button', { name: /^Condado de Blois/ }).click();
  await expect(page.getByRole('radio', { name: 'Región' })).toBeChecked();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Región' })).toBeChecked();
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(row(page, 'Condado de Blois').first()).toContainText('Pasa a ser región');
});

test('passes a region to another state, with the borders of both', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Both would change the same county at once');
  // The worker has to turn the county into a region first.
  test.setTimeout(240_000);
  const COUNTY = 'Condado de Anjou';
  // The transfer is also in the page, in the list of the ones that go together.
  const turned = row(page, COUNTY).filter({ hasText: 'Pasa a ser región' }).first();
  const published = page.getByText('Publicado', { exact: true });
  await openForm(page, 'Convertir en estado, región o cultura arqueológica');
  await page.getByLabel('Buscar un estado o una región').fill(COUNTY);
  await page.getByRole('button', { name: new RegExp(`^${COUNTY}`) }).click();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  const conversion = page.url();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(turned).toContainText('En revisión');
  await page.goto(conversion);
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(turned).toContainText('Publicado');
  await expect(turned).not.toContainText('actualizando', { timeout: 100_000 });

  await openForm(page, 'Pasar una región a otro estado');
  await page.getByLabel('Buscar una región').fill(COUNTY);
  await page.getByRole('button', { name: new RegExp(`^${COUNTY}`) }).click();
  await page.getByLabel('Buscar el estado al que pasa').fill('reino de inglaterra');
  await page
    .getByRole('button', { name: /^Reino de Inglaterra/ })
    .first()
    .click();
  await page.getByLabel('Primer año', { exact: true }).fill('1095');
  await page.getByLabel('Último año', { exact: true }).fill('1110');
  await page.getByLabel('Título').fill('Un atlas');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Preparar los cambios' }).click();

  await expect(
    page.getByRole('heading', { name: `${COUNTY} → Reino de Inglaterra` }),
  ).toBeVisible();
  await expect(row(page, COUNTY)).toHaveCount(2);
  await expect(row(page, 'Reino de Francia').first()).toContainText('Borrador');
  await expect(row(page, 'Reino de Inglaterra').first()).toContainText('Borrador');
  await expectAccessible(page);
  await page
    .getByRole('link', { name: /^Editar: Reino de Inglaterra/ })
    .first()
    .click();
  await expect(drawn(page)).toBeVisible();
  await expect(page.getByText('No coincide con las regiones del mapa')).toHaveCount(0);
  await page.getByRole('link', { name: 'Volver a todos los que van con este' }).click();
  await page.getByRole('button', { name: 'Enviar todos a revisión' }).click();
  await expect(page.getByRole('button', { name: 'Publicar todos' })).toBeVisible();
  await page.getByLabel('Comentario (obligatorio para rechazar)').fill('Era una prueba');
  await page.getByRole('button', { name: 'Rechazar todos' }).click();
  await expect(row(page, COUNTY).first()).toContainText('Rechazado');

  await page.goto(conversion);
  await expect(published).toBeVisible();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(turned).toContainText('Deshecho');
});

test('moves a city that is on the map, and places a new one', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'Cambiar una ciudad');
  await page.getByLabel('Buscar una ciudad').fill('toledo');
  await page
    .getByRole('button', { name: /^Toledo/ })
    .first()
    .click();
  await expect(page.getByLabel('Latitud')).toHaveValue(/^39\.8/);
  await expect(page.getByLabel('Situar la ciudad')).toBeChecked();
  const longitude = await page.getByLabel('Longitud').inputValue();
  await mapReady(page);
  await map(page).click({ position: { x: 60, y: 60 } });
  await expect(page.getByLabel('Longitud')).not.toHaveValue(longitude);
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await expect(comparison(page).getByRole('row', { name: /^Situación 39,8/ })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await open(page, 'Cambiar una ciudad');
  const name = `Gadir ${Date.now().toString(36)}`;
  await page.getByLabel('Una nueva').check();
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Nombre en inglés').fill('Gades');
  await page.getByLabel('Latitud').fill('36.53');
  await page.getByLabel('Longitud').fill('-6.3');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Nombre en español')).toHaveValue(name);
  await expect(page.getByLabel('Latitud')).toHaveValue('36.53');
});

test('publishes a site with its description, sees it on its layer, and takes it off', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const name = `Mina de prueba ${info.project.name} ${Date.now().toString(36)}`;
  await open(page, 'Cambiar un yacimiento');
  await page.getByLabel('Uno nuevo').check();
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Nombre en inglés').fill(name);
  await page.getByRole('textbox', { name: 'Descripción' }).fill('Una mina de cobre.');
  await page.getByLabel('Primer año', { exact: true }).fill('100');
  await page.getByLabel('Último año', { exact: true }).fill('200');
  await page.getByLabel('Latitud').fill('37.5');
  await page.getByLabel('Longitud').fill('-3.5');
  await page.getByLabel('Título').fill('Un atlas');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  const change = page.url();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name).first()).toContainText('Yacimiento nuevo');
  await page.goto(change);
  await expect(comparison(page)).toContainText('Una mina de cobre.');
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name).first()).toContainText('Publicado');
  await expect(row(page, name).first()).not.toContainText('actualizando', { timeout: 100_000 });

  await page.goto(`${process.env.MAP_URL ?? 'http://localhost:4321'}/?year=150`);
  await page.getByLabel('Buscar').fill(name);
  await page.getByRole('button', { name: new RegExp(`^${name} \\(yacimiento\\)`) }).click();
  await expect(page.getByText('Una mina de cobre.')).toBeVisible();
  await expect(page.getByText('Pertenecía a')).toBeVisible();

  await page.goto(change);
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name).first()).toContainText('Deshecho');
});

test('puts an article on a card, corrects it from there, and takes it off', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const title = `Artículo de prueba ${info.project.name} ${Date.now().toString(36)}`;
  await openForm(page, 'Cambiar un vídeo, un artículo, una monografía o un 3D');
  await page.getByLabel('Tipo').selectOption('Artículo');
  await page.getByLabel('Título').fill(title);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toContainText('Añade al menos una ficha');
  await page.getByLabel('Buscar una ficha').fill('imperio inca');
  await page
    .getByRole('button', { name: /^Imperio inca/ })
    .first()
    .click();
  await expect(page.getByRole('button', { name: /^Quitar Imperio inca/ })).toBeVisible();
  await page.getByLabel('DOI').fill('182');
  await page.getByLabel('Idioma').selectOption('español');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toContainText('El DOI no es válido');
  await page.getByLabel('DOI').fill('10.1000/182');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  const change = page.url();
  await page.reload();
  await expect(page.getByLabel('DOI')).toHaveValue('10.1000/182');
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, title).first()).toContainText('Artículo (nuevo en las fichas)');
  await page.goto(change);
  await expect(comparison(page)).toContainText('Imperio inca');
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, title).first()).toContainText('Publicado');
  await expect(row(page, title).first()).not.toContainText('actualizando', { timeout: 100_000 });

  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  // Both pages have the same search.
  await expect(page.getByRole('heading', { name: /^Hola/ })).toBeVisible();
  await page.getByLabel('Buscar un estado, una región').fill('imperio inca');
  await page
    .getByRole('button', { name: /^Imperio inca/ })
    .first()
    .click();
  const parts = page.getByRole('navigation', { name: 'Partes de la ficha' });
  await parts.getByRole('button', { name: 'Vídeos, artículos, monografías y 3D' }).click();
  await expect(
    page.getByRole('heading', { name: 'Vídeos, artículos, monografías y 3D' }),
  ).toBeInViewport();
  await page.getByRole('link', { name: `Editar: ${title}` }).click();
  await expect(page.getByLabel('Título')).toHaveValue(title);
  await expect(page.getByLabel('Tipo')).toHaveValue('ARTICLE');
  await expect(page.getByLabel('Cambiar sus datos')).toBeChecked();
  await expect(page.getByRole('button', { name: /^Quitar Imperio inca/ })).toBeVisible();

  await page.goto(`${process.env.MAP_URL ?? 'http://localhost:4321'}/?year=1500`);
  await page.getByLabel('Buscar').fill('imperio inca');
  await page.getByRole('button', { name: /^Imperio inca/ }).click();
  await page.getByRole('button', { name: 'Ficha completa' }).click();
  await page.getByRole('button', { name: /^Artículos \d+$/ }).click();
  await expect(page.getByRole('heading', { name: 'Artículos' })).toBeInViewport();
  await expect(page.getByRole('link', { name: title })).toHaveAttribute(
    'href',
    'https://doi.org/10.1000/182',
  );
  await expectAccessible(page);

  await page.goto(change);
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, title).first()).toContainText('Deshecho');
});

test('describes a state, and says that it is an archaeological culture', async ({ page }) => {
  await openForm(page, 'Cambiar una descripción');
  await page.getByLabel(/^Buscar un estado, una región, una ciudad/).fill('imperio inca');
  let answer = () => {};
  const asked = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/graphql', async (route, request) => {
    if (request.postData()?.includes('query Entity(')) await asked;
    await route.continue();
  });
  await page
    .getByRole('button', { name: /^Imperio inca/ })
    .first()
    .click();
  // What the map says would replace what someone writes before it arrives.
  await expect(page.getByRole('textbox', { name: 'Descripción' })).toBeDisabled();
  answer();
  await page.getByRole('textbox', { name: 'Descripción' }).fill('Tenía 40.000 km de caminos.');
  await page.getByLabel('Título').fill('Un atlas');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Descripción' })).toHaveValue(
    'Tenía 40.000 km de caminos.',
  );

  await page.getByRole('link', { name: 'Cambios', exact: true }).click();
  await openForm(page, 'Convertir en estado, región o cultura arqueológica');
  await page.getByLabel('Buscar un estado o una región').fill('imperio inca');
  await page
    .getByRole('button', { name: /^Imperio inca/ })
    .first()
    .click();
  await page.getByRole('radio', { name: 'Cultura arqueológica' }).check();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Cultura arqueológica' })).toBeChecked();
});

test('says that a relation did not exist', async ({ page }) => {
  await openForm(page, 'Cambiar una relación');
  await page.getByLabel('Tipo de relación').selectOption('Capital de');
  await page.getByLabel('Buscar una ciudad').fill('toledo');
  await page
    .getByRole('button', { name: /^Toledo/ })
    .first()
    .click();
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText('Elige los dos extremos de la relación.');

  await page.getByLabel('Capital de (estado)').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await page.getByLabel('No existió en esos años').check();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();

  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(row(page, 'Toledo').first()).toContainText('No existió: Capital de Imperio romano');
});

test('changes a name and a colour', async ({ page }) => {
  await openForm(page, 'Cambiar un nombre');
  await page
    .getByLabel('Buscar un estado, una región, una ciudad o un yacimiento')
    .fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await expect(page.getByText('Ahora se llama Imperio romano')).toBeVisible();
  await expect(page.getByLabel('Primer año', { exact: true })).toHaveValue('31');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText('Escribe al menos uno de los dos nombres.');
  const name = `Roma ${Date.now().toString(36)}`;
  await page.getByLabel('Nombre en español').fill(name);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Nombre en español')).toHaveValue(name);
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(row(page, `Imperio romano\\s*Cambiar un nombre: ${name}`)).toBeVisible();

  await openForm(page, 'Cambiar un nombre');
  await page
    .getByLabel('Buscar un estado, una región, una ciudad o un yacimiento')
    .fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Es el nombre general, sin años').check();
  await expect(page.getByLabel('Primer año', { exact: true })).toBeHidden();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Es el nombre general, sin años')).toBeChecked();
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(row(page, `Imperio romano\\s*Cambiar el nombre general: ${name}`)).toBeVisible();

  await openForm(page, 'Cambiar un color');
  await page.getByLabel('Buscar un estado').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await expect(page.getByText('Has elegido Imperio romano')).toBeVisible();
  await page.getByLabel('Turquesa').check();
  await page.getByLabel('Claro').check();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Turquesa')).toBeChecked();
  await expect(page.getByLabel('Claro')).toBeChecked();
});

test('divides the history of a state in stages', async ({ page }) => {
  await openForm(page, 'Cambiar las etapas de un estado');
  await page.getByLabel('Buscar un estado').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await page.getByRole('button', { name: 'Añadir una etapa' }).click();
  const [first, second] = [1, 2].map((i) => page.getByRole('group', { name: `Etapa ${i}` }));
  if (!first || !second) throw new Error('There are two');
  // It starts with the years of the state.
  await expect(first.getByLabel('Primer año', { exact: true })).toHaveValue('31');
  await first.getByLabel('Nombre en español').fill('Imperio');
  await first.getByLabel('Nombre en inglés').fill('Empire');
  await page.getByRole('button', { name: 'Añadir una etapa' }).click();
  await second.getByLabel('Nombre en español').fill('Dominado');
  await second.getByLabel('Nombre en inglés').fill('Dominate');
  await second.getByLabel('Primer año', { exact: true }).fill('284');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText(/comparten años/);
  await second.getByLabel('Dentro de').selectOption({ index: 1 });
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(second.getByLabel('Nombre en español')).toHaveValue('Dominado');
  await expect(second.getByLabel('Dentro de')).toHaveValue(/./);
});

test('merges several states into one, with their names as stages', async ({ page }) => {
  await openForm(page, 'Unir varios estados en uno');
  await page.getByLabel('Buscar el estado que se queda').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  const others = page.getByLabel('Buscar los que se unen a él');
  await others.fill('república romana');
  await page.getByRole('button', { name: /^República romana/ }).click();
  await page.getByRole('button', { name: 'República romana Quitar de la lista' }).click();
  await expect(page.getByRole('list', { name: 'Se unen a él' })).toHaveCount(0);
  await others.fill('república romana');
  await page.getByRole('button', { name: /^República romana/ }).click();
  await page.getByLabel('Título').fill('Un atlas');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Preparar los cambios' }).click();

  await expect(
    page.getByRole('heading', { name: 'República romana → Imperio romano' }),
  ).toBeVisible();
  await expect(row(page, 'República romana')).toContainText('Se une a Imperio romano');
  await expect(row(page, 'Imperio romano')).toContainText('Borrador');
  await expectAccessible(page);
  await page.getByRole('link', { name: /^Editar: Imperio romano/ }).click();
  const [first, second] = [1, 2].map((i) => page.getByRole('group', { name: `Etapa ${i}` }));
  if (!first || !second) throw new Error('There are two');
  await expect(first.getByLabel('Nombre en español')).toHaveValue('República romana');
  await expect(second.getByLabel('Primer año', { exact: true })).toHaveValue('31');
  await page.getByRole('link', { name: 'Volver a todos los que van con este' }).click();
  await page.getByRole('link', { name: /^Editar: República romana/ }).click();
  await expect(page.getByText('roman-empire')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
});

test('changes a disputed land, starting from what the map has', async ({ page }) => {
  await open(page, 'Cambiar una zona en disputa');
  await page.getByLabel('Qué zona').selectOption('Abjasia');
  await expect(page.getByLabel('Nombre en inglés')).toHaveValue('Abkhazia');
  await expect(drawn(page)).toBeVisible();
  const georgia = page.getByRole('group', { name: 'Parte 2' });
  await expect(georgia.getByLabel('Nombre', { exact: true })).toHaveValue('Georgia');
  await expect(georgia.locator('summary')).toContainText('Georgia');
  await unfold(georgia);
  await georgia.getByLabel('Durante toda la disputa').uncheck();
  await georgia.getByLabel('Primer año', { exact: true }).fill('1900');
  await page.getByRole('button', { name: 'Añadir otra parte' }).click();
  const third = page.getByRole('group', { name: 'Parte 3' });
  await third.getByLabel('Nombre', { exact: true }).fill('Otra');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText(/tienen que estar dentro/);

  await georgia.getByLabel('Primer año', { exact: true }).fill('1995');
  await third.getByRole('button', { name: 'Quitar la parte 3' }).click();
  await expect(third).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Abjasia' })).toBeVisible();
  await expect(georgia.getByLabel('Primer año', { exact: true })).toHaveValue('1995');
  await expect(drawn(page)).toBeVisible();
});

test('publishes a name of a place, sees it on its layer, and takes it off', async ({ page }) => {
  // The worker takes a while to update the map.
  test.setTimeout(240_000);
  await open(page, 'Cambiar un topónimo o un etnónimo');
  const name = `Bética ${Date.now().toString(36)}`;
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Primer año', { exact: true }).fill('100');
  await page.getByLabel('Último año', { exact: true }).fill('200');
  await page.getByLabel('Título').fill('Un atlas');
  await map(page).click();
  await expect(page.getByLabel('Latitud')).not.toHaveValue('');
  await page.getByLabel('Latitud').fill('37.5');
  await page.getByLabel('Longitud').fill('-5');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText('Elige el estado que usaba el nombre.');
  await page.getByLabel('Buscar el estado que usaba').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await page.getByLabel('Buscar la ciudad o la región').fill('córdoba');
  await page
    .getByRole('button', { name: /^Córdoba/ })
    .first()
    .click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Longitud')).toHaveValue('-5');
  await expect(page.getByText('Has elegido Imperio romano')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name)).toContainText('Topónimo nuevo');
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Rechazar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Escribe por qué lo rechazas.');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=150#6/37.5/-5`);
  await reader.getByRole('button', { name: 'Capas' }).click();
  const layer = reader.getByRole('button', { name: 'Topónimos' });
  await expect(layer).toHaveAttribute('aria-pressed', 'false');
  await layer.click();
  await expect(reader).toHaveURL(/with=toponyms/);
  await reader.getByRole('button', { name: /^Estados en este año/ }).click();
  await reader.getByRole('button', { name }).click();
  await expect(reader.getByText('Topónimo, 100 – 200')).toBeVisible();
  await expectAccessible(reader);
  await reader.getByRole('button', { name: 'Imperio romano' }).first().click();
  await expect(reader.getByRole('heading', { name: 'Imperio romano' })).toBeVisible();
  await reader.close();

  await see.click();
  await expect(page.getByRole('list', { name: 'Historial' })).toContainText(
    'Publicado por Editora',
  );
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});

test('publishes a road with two legs, sees it on its layer, and takes it off', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'Cambiar una ruta');
  const name = `Vía Apia ${Date.now().toString(36)}`;
  await page.getByLabel('Qué es').selectOption('Transporte y comunicación');
  await page.getByLabel('Subtipo (opcional)').selectOption('Calzada');
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Primer año', { exact: true }).fill('100');
  await page.getByLabel('Último año', { exact: true }).fill('200');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText('Dibuja al menos un tramo en el mapa.');

  await map(page).scrollIntoViewIfNeeded();
  const box = await map(page).boundingBox();
  if (!box) throw new Error('There is no map');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // Pressing the last point again ends the line.
  for (const [right, down] of [
    [-60, 0],
    [0, -40],
    [60, 0],
    [60, 0],
  ] as const) {
    await page.mouse.move(x + right, y + down);
    await page.mouse.click(x + right, y + down);
  }
  await expect(page.getByText('Tramos dibujados: 1.')).toBeVisible();
  await unfold(fold(page, 'Tramo 1'));
  await page.getByRole('button', { name: 'Quitar tramo 1' }).click();
  await expect(page.getByText('Todavía no hay tramos.')).toBeVisible();

  await page.getByText('Pegar un GeoJSON').click();
  const legs = '[[[12.5,41.9],[14.2,41.1]],[[14.2,41.1],[17.9,40.6]]]';
  await page
    .getByLabel('GeoJSON', { exact: true })
    .fill(`{"type":"MultiLineString","coordinates":${legs}}`);
  await page.getByRole('button', { name: 'Usar este GeoJSON' }).click();
  await expect(page.getByText('Tramos dibujados: 2.')).toBeVisible();
  const second = page.getByRole('group', { name: 'Tramo 2' });
  await unfold(second);
  await second.getByLabel('Durante todos los años').uncheck();
  await second.getByLabel('Primer año', { exact: true }).fill('150');
  await second.getByLabel('Su trazado').selectOption('Conocido');
  await second.getByLabel('Sentido').selectOption('Los dos');
  await second.getByLabel('Importancia').selectOption('Principal');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toContainText('Añade al menos un participante');
  await page.getByLabel('Buscar un estado para añadirlo').fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await unfold(fold(page, 'Mercancías'));
  await page.getByRole('button', { name: 'Añadir una mercancía' }).click();
  await page.getByLabel('Qué se llevaba').fill('Trigo');
  await page.getByLabel('Hacia dónde').selectOption('A la vuelta');
  await page.getByRole('combobox', { name: 'Por dónde', exact: true }).selectOption('Tramo 2');
  await unfold(fold(page, 'Cifras'));
  await page.getByRole('button', { name: 'Añadir una cifra' }).click();
  await page.getByLabel('Cantidad').fill('1500');
  await page.getByLabel('Unidad').fill('carros al año');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(second.getByLabel('Primer año', { exact: true })).toHaveValue('150');
  await expect(second.getByLabel('Sentido')).toHaveValue('BOTH');
  // Folded, it says which years it has.
  await expect(second.locator('summary')).toContainText('150 – 200');
  await expect(page.getByRole('group', { name: 'Imperio romano' })).toBeVisible();
  await expect(fold(page, 'Mercancías').locator('summary')).toContainText('Trigo');
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name)).toContainText('Transporte y comunicación (ruta nueva)');
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=160#6/41/15`);
  await reader.getByRole('button', { name: 'Capas' }).click();
  await reader.getByRole('button', { name: 'Rutas' }).click();
  const layer = reader.getByRole('button', { name: 'Transporte y comunicación' });
  await expectAccessible(reader);
  await expect(layer).toHaveAttribute('aria-pressed', 'false');
  await layer.click();
  await expect(reader).toHaveURL(/with=routes-road/);
  await reader.getByRole('button', { name: /^Estados en este año/ }).click();
  await reader.getByRole('button', { name }).click();
  await expect(
    reader.getByText('Ruta de transporte y comunicación · Calzada, 100 – 200'),
  ).toBeVisible();
  await expect(reader.getByText('Trigo tramo 2, a la vuelta')).toBeVisible();
  await expect(reader.getByText('1.500 carros al año')).toBeVisible();
  await expectAccessible(reader);
  await reader.getByRole('button', { name: 'Imperio romano' }).first().click();
  await expect(reader.getByRole('heading', { name: 'Imperio romano' })).toBeVisible();
  await reader.close();

  await see.click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});

test('keeps a draft of a route that gathers others, with its causes', async ({ page }) => {
  await open(page, 'Cambiar una ruta');
  await page.getByLabel('Qué es').selectOption('Migratoria y demográfica');
  await page.getByLabel('Reúne otras rutas').check();
  await expect(page.getByText('Pegar un GeoJSON')).toBeHidden();
  await page.getByLabel('Nombre en español').fill('Invasiones bárbaras');
  await page.getByLabel('Primer año', { exact: true }).fill('376');
  await page.getByLabel('Último año', { exact: true }).fill('568');
  await page.getByLabel('Título').fill('Una crónica');
  await page.getByLabel('Climática').check();
  await page.getByLabel('Bélica').check();
  await page.getByLabel('O una persona o un pueblo sin estado').fill('Los godos');
  await page.getByRole('button', { name: 'Añadir por su nombre' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Reúne otras rutas')).toBeChecked();
  await expect(page.getByLabel('Climática')).toBeChecked();
  await expect(page.getByLabel('Bélica')).toBeChecked();
  await expect(page.getByLabel('Forzosa')).not.toBeChecked();
});

test('publishes a voyage with its stages and its stops, plays it, and takes it off', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await open(page, 'Cambiar una ruta');
  const name = `Viaje a la India ${Date.now().toString(36)}`;
  await page.getByLabel('Qué es').selectOption('Exploración y descubrimiento');
  await page.getByLabel('Es un recorrido que avanza').check();
  await page.getByLabel('Nombre en español').first().fill(name);
  await page.getByLabel('Primer año', { exact: true }).fill('1497');
  await page.getByLabel('Último año', { exact: true }).fill('1498');
  await page.getByLabel('Título').first().fill('Una crónica');
  await page.getByText('Pegar un GeoJSON').click();
  const legs = '[[[-9.2,38.7],[-20,0],[18.4,-34]],[[18.4,-34],[40,-5],[75.8,11.2]]]';
  await page
    .getByLabel('GeoJSON', { exact: true })
    .fill(`{"type":"MultiLineString","coordinates":${legs}}`);
  await page.getByRole('button', { name: 'Usar este GeoJSON' }).click();
  await expect(page.getByText('Tramos dibujados: 2.')).toBeVisible();
  for (const [tramo, stage, [left, arrived], month] of [
    ['Tramo 1', 'Atlántico', ['1497', '1497'], 'julio'],
    ['Tramo 2', 'Índico', ['1498', '1498'], 'mayo'],
  ] as const) {
    const leg = fold(page, tramo);
    await unfold(leg);
    await leg.getByLabel('Por dónde va').selectOption('Por mar');
    await leg.getByLabel('Etapa (opcional)').fill(stage);
    const [start, end] = ['Cuándo salió', 'Cuándo llegó'].map((one) =>
      leg.getByRole('group', { name: one }),
    );
    await start?.getByLabel('Año', { exact: true }).fill(left);
    await end?.getByLabel('Año', { exact: true }).fill(arrived);
    await end?.getByLabel('Mes (opcional)').selectOption(month);
  }
  await page.getByLabel('O una persona o un pueblo sin estado').fill('Vasco da Gama');
  await page.getByRole('button', { name: 'Añadir por su nombre' }).click();
  const captain = fold(page, 'Vasco da Gama');
  await unfold(captain);
  await captain.getByLabel('Qué hizo').selectOption('La recorrió');
  await page.getByRole('button', { name: 'Añadir otro lugar' }).click();
  const stop = fold(page, 'Parada 1');
  await stop.getByLabel('Nombre en español').fill('Calicut');
  await stop.getByLabel('Colocarla en').selectOption('Final del tramo 2');
  await stop.getByLabel('Qué es').selectOption('Destino');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(fold(page, 'Tramo 2').locator('summary')).toContainText('Índico, 1498');
  await expect(captain.locator('summary')).toContainText('La recorrió');
  await expect(stop.locator('summary')).toContainText('Calicut, destino');
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=1497&with=routes-exploration#2/0/20`);
  await reader.getByRole('button', { name: /^Estados en este año/ }).click();
  await reader.getByRole('button', { name }).click();
  for (const part of ['Vasco da Gama', 'La recorrió', 'Atlántico', 'Índico', 'Calicut']) {
    await expect(reader.getByText(part).first()).toBeVisible();
  }
  await expectAccessible(reader);
  await reader.getByRole('button', { name: '+1 mes' }).click();
  // From December: playing it whole takes minutes in a slow machine without a graphics card.
  const day = reader.getByRole('region', { name: 'Paso a paso' }).getByRole('slider');
  await day.fill(String(Number(await day.getAttribute('max')) - 170));
  await expect(reader).toHaveURL(/year=1497/);
  // It stays open when it goes on to another year.
  await reader.getByRole('button', { name: 'Ver avance' }).click();
  await expect(reader).toHaveURL(/year=1498/, { timeout: 60_000 });
  await expect(reader.getByRole('heading', { name })).toBeVisible();
  await reader.close();

  await see.click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});

test('publishes a battle with its date, finds it on its layer, and takes it off', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await open(page, 'Cambiar un suceso');
  // However long the form is.
  await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeInViewport();
  const name = `Batalla de Cannas ${Date.now().toString(36)}`;
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Año', { exact: true }).fill('216');
  await page.getByLabel('Era: Año').selectOption('a. C.');
  await page.getByLabel('Mes (opcional)').selectOption('febrero');
  await page.getByLabel('Día (opcional)').fill('30');
  await unfold(fold(page, 'Sobre la fecha'));
  await expect(page.getByLabel('Calendario de la fuente')).toHaveValue('julian');
  await page.getByLabel('Terrestre').check();
  await page.getByLabel('Latitud').fill('41.3');
  await page.getByLabel('Longitud').fill('16.15');
  const first = page.getByRole('group', { name: 'Participante 1' });
  await first.getByLabel('Nombre', { exact: true }).fill('Cartago');
  await first.getByLabel('Al mando (opcional)').fill('Aníbal Barca');
  await first.getByLabel('Venció').check();
  const second = page.getByRole('group', { name: 'Participante 2' });
  await second.getByLabel('Su estado o su región en el mapa (opcional)').fill('república romana');
  await second
    .getByRole('button', { name: /^República romana/ })
    .first()
    .click();
  await expect(second.getByLabel('Nombre', { exact: true })).toHaveValue('República romana');
  await unfold(fold(page, 'Resultado'));
  await page.getByLabel('Cómo acabó (opcional)').fill('Victoria cartaginesa');
  await page.getByLabel('Título').fill('Polibio');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toContainText('Esa fecha no existe');
  await page.getByLabel('Mes (opcional)').selectOption('agosto');
  await page.getByLabel('Día (opcional)').fill('2');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Mes (opcional)')).toHaveValue('8');
  await expect(first.locator('summary')).toContainText('Cartago, atacante');
  await expect(first.getByLabel('Venció')).toBeChecked();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name)).toContainText('Batalla (suceso nuevo)');
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=117`);
  await reader.getByRole('button', { name: 'Capas' }).click();
  const layer = reader.getByRole('button', { name: /sucesos$/ });
  await expect(layer).toHaveAttribute('aria-pressed', 'false');
  await layer.click();
  await expect(reader).toHaveURL(/with=events/);
  await reader.getByRole('button', { name: /sucesos de todos los años$/ }).click();
  // It goes to its year.
  await reader.getByRole('button', { name }).click();
  await expect(reader).toHaveURL(/year=-216/);
  await expect(reader.getByRole('heading', { name })).toBeVisible();
  await expect(reader.getByText('Batalla terrestre, 2 de agosto de 216 a. C.')).toBeVisible();
  await expect(reader.getByText('Cartago (venció)')).toBeVisible();
  await expectAccessible(reader);
  // Its own page, whose ground is tested in e2e/pages.spec.ts.
  await reader.getByRole('link', { name: 'Ver el lugar en detalle' }).click();
  await expect(reader.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(reader.getByText('Al mando: Aníbal Barca')).toBeVisible();
  await reader.getByRole('link', { name: 'Volver al mapa' }).click();
  await expect(reader).toHaveURL(/year=-216#/);
  await reader.close();

  await see.click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});

test('publishes a war with its sides, sees them on the map, and takes it off', async ({ page }) => {
  test.setTimeout(240_000);
  await openForm(page, 'Cambiar una guerra');
  const name = `Guerra de Aníbal ${Date.now().toString(36)}`;
  await page.getByLabel('Nombre en español').fill(name);
  await page.getByLabel('Año', { exact: true }).first().fill('218');
  await page.getByLabel('Era: Año').first().selectOption('a. C.');
  await page.getByLabel('Año', { exact: true }).nth(1).fill('201');
  await page.getByLabel('Era: Año').nth(1).selectOption('a. C.');
  const side = (number: number) => page.getByRole('group', { name: `Bando ${number}` });
  await side(1).getByLabel('Nombre del bando').fill('Cartagineses');
  await side(1).getByLabel('Nombre', { exact: true }).fill('Cartago');
  await side(2).getByLabel('Nombre del bando').fill('Romanos');
  await side(2).getByLabel('Venció').check();
  const romans = page.getByRole('group', { name: 'Miembro 2.1' });
  await romans.getByLabel('Su estado o su región en el mapa (opcional)').fill('república romana');
  await romans
    .getByRole('button', { name: /^República romana/ })
    .first()
    .click();
  // One that came later.
  await page.getByRole('button', { name: 'Añadir otro miembro al bando 2' }).click();
  const late = page.getByRole('group', { name: 'Miembro 2.2' });
  await late.getByLabel('Nombre', { exact: true }).fill('Masinisa');
  await late.getByLabel('Estuvo desde el principio').uncheck();
  await late.getByLabel('Año', { exact: true }).fill('230');
  await page.getByLabel('Título').fill('Polibio');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toContainText('dentro de las de la guerra');
  await late.getByLabel('Año', { exact: true }).fill('206');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await unfold(side(2));
  await expect(late.getByLabel('Año', { exact: true })).toHaveValue('206');
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name)).toContainText('Guerra (guerra nueva)');
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=117&with=events`);
  await reader.getByRole('button', { name: /sucesos de todos los años$/ }).click();
  // It goes to its first year.
  await reader.getByRole('button', { name }).click();
  await expect(reader).toHaveURL(/year=-218/);
  await expect(reader.getByRole('heading', { name })).toBeVisible();
  await expect(reader.getByText('Romanos (venció)')).toBeVisible();
  await expect(reader.getByText('Masinisa (desde 206 a. C.)')).toBeVisible();
  await expectAccessible(reader);
  await reader.close();

  await see.click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});

test('publishes a campaign, plays it on the map by months, and takes it off', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'Cambiar una campaña');
  const name = `Cruce del Rubicón ${Date.now().toString(36)}`;
  await page.getByLabel('Nombre en español').fill(name);
  const year = page.getByLabel('Año', { exact: true });
  for (const [i, value] of [
    [0, '49'],
    [1, '48'],
  ] as const) {
    await year.nth(i).fill(value);
    await page.getByLabel('Era: Año').nth(i).selectOption('a. C.');
  }
  await page.getByLabel('De quién era el ejército').fill('Los de César');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('alert')).toHaveText('Dibuja al menos un movimiento en el mapa.');

  await page.getByText('Pegar un GeoJSON').click();
  const lines = '[[[12.2,44.4],[12.4,44.1]],[[12.4,44.1],[13.5,43.6],[17.9,40.6]]]';
  await page
    .getByLabel('GeoJSON', { exact: true })
    .fill(`{"type":"MultiLineString","coordinates":${lines}}`);
  await page.getByRole('button', { name: 'Usar este GeoJSON' }).click();
  await expect(page.getByText('Movimientos dibujados: 2.')).toBeVisible();
  const movement = (number: number) => page.getByRole('group', { name: `Movimiento ${number}` });
  const month = (number: number, i: number) => movement(number).getByLabel('Mes (opcional)').nth(i);
  for (const number of [1, 2]) await unfold(movement(number));
  await movement(1).getByLabel('Qué hizo (opcional)').fill('Paso del río');
  for (const i of [0, 1]) await month(1, i).selectOption('marzo');
  for (const i of [0, 1]) await month(2, i).selectOption('enero');
  await movement(2).getByLabel('Tiene la misma fuente que la campaña').uncheck();
  // What is missing shows, even if it was folded.
  await unfold(movement(2));
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(movement(2).getByLabel('Título')).toBeFocused();
  await movement(2).getByLabel('Título').fill('Una crónica');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  // The second one leaves before the first one.
  await expect(page.getByRole('alert')).toContainText('Los movimientos tienen que ir en orden');
  for (const i of [0, 1]) await month(1, i).selectOption('enero');
  for (const i of [0, 1]) await month(2, i).selectOption('marzo');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.')).toBeVisible();
  await page.reload();
  await expect(movement(2).getByLabel('Título')).toHaveValue('Una crónica');
  await expect(month(2, 0)).toHaveValue('3');
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(row(page, name)).toContainText('Campaña nueva: Los de César');
  const see = page.getByRole('link', { name: `Ver: ${name}` });
  await see.click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(row(page, name)).toContainText('Publicado');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });

  const reader = await page.context().newPage();
  const site = process.env.MAP_URL ?? 'http://localhost:4321';
  await reader.goto(`${site}/?year=117&with=events`);
  const all = reader.getByRole('button', { name: /sucesos de todos los años$/ });
  await all.click();
  await reader.getByRole('button', { name }).click();
  await all.click();
  await expect(reader).toHaveURL(/year=-49/);
  await expect(reader.getByRole('heading', { name })).toBeVisible();
  await expect(reader.getByText('Paso del río, enero de 49 a. C.')).toBeVisible();
  await expect(reader.getByText('Una crónica')).toBeVisible();
  const march = reader.getByRole('region', { name: 'Paso a paso' });
  await march.getByRole('button', { name: '+1 mes' }).click();
  await expect(march.getByRole('status')).toHaveText('febrero de 49 a. C.');
  await expectAccessible(reader);
  // To the end, with the year of the map.
  await march.getByRole('button', { name: 'Ver avance' }).click();
  await expect(march.getByRole('status')).toHaveText('diciembre de 48 a. C.', { timeout: 60_000 });
  await expect(reader).toHaveURL(/year=-48/);
  await expect(march.getByRole('button', { name: 'Ver avance' })).toBeVisible();
  // Going to another year of it shows that year whole.
  await reader.getByRole('button', { name: 'Un año atrás' }).click();
  await expect(march.getByRole('status')).toHaveText('Todo el año');
  await reader.close();

  await see.click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(row(page, name)).toContainText('Deshecho');
  await expect(row(page, name)).not.toContainText('actualizando', { timeout: 100_000 });
});
