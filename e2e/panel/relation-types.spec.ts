import { expect, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, signIn } from './access.ts';

test('adds a type of relation, uses it, and sees it on the map', async ({ page }, info) => {
  // The worker applies the change.
  test.setTimeout(120_000);
  const unique = `${Date.now().toString(36)}${info.project.name}`;
  const email = `types-${unique}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Tipos de relación' }).click();
  await expect(page.getByRole('row', { name: /^Vasallo de/ })).toContainText('Sus vasallos');

  const add = page.getByRole('button', { name: 'Añadir' });
  const name = `Aduana ${unique} de`;
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Hasta').selectOption('Ciudad');
  await add.click();
  await expect(page.getByRole('alert')).toContainText('Escribe cómo se dice al revés');
  await page.getByLabel('Hasta').selectOption('Estado');
  await page.getByLabel('Al revés').fill(`Aduanas ${unique}`);
  await add.click();
  const row = page.getByRole('row', { name });
  await expect(row).toContainText('Estado → Estado');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Cambios' }).click();
  await page.getByRole('link', { name: 'Cambiar una relación' }).click();
  await page.getByLabel('Tipo de relación').selectOption(name);
  await page.getByLabel('Buscar un estado').fill('condado de flandes');
  await page
    .getByRole('button', { name: /^Condado de Flandes/ })
    .first()
    .click();
  await page.getByLabel(`${name} (estado)`).fill('reino de francia');
  await page.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await page.getByLabel('Primer año', { exact: true }).fill('1200');
  await page.getByLabel('Último año', { exact: true }).fill('1400');
  await page.getByLabel('Título').fill('Un atlas');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  const change = page.getByRole('row', { name: /^Condado de Flandes/ }).filter({ hasText: name });
  await change.getByRole('link').click();
  await page.getByRole('button', { name: 'Publicar en el mapa' }).click();
  await expect(change).toContainText('Publicado');
  await expect(change).not.toContainText('actualizando', { timeout: 60_000 });

  const reader = await page.context().newPage();
  await reader.goto(`${process.env.MAP_URL ?? 'http://localhost:4321'}/?year=1301`);
  await reader.getByRole('searchbox').fill('reino de francia');
  await reader.getByRole('button', { name: /^Reino de Francia 990/ }).click();
  await expect(reader.getByText(`Aduanas ${unique}`)).toBeVisible();
  await reader.close();

  await change.getByRole('link').click();
  await page.getByRole('button', { name: 'Quitar del mapa' }).click();
  await expect(change).toContainText('Deshecho');
  // The history keeps the change, so its type stays.
  await page.getByRole('link', { name: 'Tipos de relación' }).click();
  await row.getByRole('button', { name: /^Borrar/ }).click();
  await expect(page.getByRole('alert')).toContainText('Hay cambios que usan este tipo');
});

test('deletes a type that nobody has used', async ({ page }, info) => {
  const unique = `${Date.now().toString(36)}${info.project.name}`;
  const email = `unused-${unique}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Tipos de relación' }).click();
  await page.getByLabel('Nombre').fill(`Sobrante ${unique}`);
  await page.getByRole('button', { name: 'Añadir' }).click();
  const row = page.getByRole('row', { name: `Sobrante ${unique}` });
  await row.getByRole('button', { name: /^Borrar/ }).click();
  await expect(row).toHaveCount(0);
});
