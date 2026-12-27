import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, signIn } from './access.ts';

const PANEL = process.env.PANEL_URL ?? 'http://localhost:5173';
const map = (page: Page) => page.getByRole('region', { name: 'Mapa de estados e imperios' });
const drawn = (page: Page) => page.getByText('Hay fronteras dibujadas.');
const row = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(`^${name}`) });

test.beforeEach(async ({ page }, { project, testId }) => {
  const email = `${Date.now().toString(36)}-${testId}-${project.name}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Cambios' }).click();
  await page.getByRole('link', { name: 'Nuevo cambio' }).click();
  await expect(page.locator('.border-map[data-ready=true][aria-busy=false]')).toBeVisible();
});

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

test('draws a new state, and deletes the draft', async ({ page }) => {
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
