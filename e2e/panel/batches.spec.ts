import { expect, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, openForm, signIn } from './access.ts';

const HEADER = 'name;englishName;from;to;latitude;longitude;since;sourceTitle';

test('a file says which rows are wrong and, once corrected, reaches the map', async ({ page }) => {
  // The worker rebuilds the cities.
  test.setTimeout(240_000);
  const run = Date.now().toString(36) + test.info().project.name;
  const email = `files-${run}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Cambios' }).click();

  const upload = async (since: string) => {
    const rows = [`Gadir ${run}`, `Malaka ${run}`].map(
      (name, index) => `${name};${name};800 a. C.;100;36,5;-${6 - index},3;${since};Un atlas`,
    );
    await page.getByLabel('Fichero', { exact: true }).setInputFiles({
      name: `${run}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from([HEADER, ...rows].join('\r\n')),
    });
    await page.getByRole('button', { name: 'Enviar' }).click();
  };
  await openForm(page, 'Subir un fichero');
  await page
    .getByLabel('Buscar un estado, una región, una ciudad o un yacimiento')
    .fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await expect(page.getByText('roman-empire', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await upload('built');
  await expect(page.getByRole('row', { name: '3' })).toContainText('since');
  await expect(page.getByRole('row', { name: '3' })).toContainText('valores posibles');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Subirlo corregido' }).click();
  await upload('founded');
  await expect(page.getByRole('status')).toHaveText('2 cambios, 2 en revisión');
  await expect(page.getByRole('row', { name: `Malaka ${run}` })).toContainText('Fila 3');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Publicar todos' }).click();
  await expect(page.getByRole('status')).toHaveText('2 cambios, 2 publicados');
  await expect(page.getByText('El mapa público se está actualizando.')).toHaveCount(0, {
    timeout: 100_000,
  });

  const reader = await page.context().newPage();
  await reader.goto(process.env.MAP_URL ?? 'http://localhost:4321');
  await reader.getByRole('searchbox').fill(`Malaka ${run}`);
  await expect(reader.getByRole('button', { name: new RegExp(`Malaka ${run}`) })).toBeVisible();
  await reader.close();

  await page.getByRole('button', { name: 'Quitar todos del mapa' }).click();
  await expect(page.getByRole('status')).toHaveText('2 cambios');
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(page.getByRole('row', { name: `${run}.csv` }).first()).toBeVisible();

  // Whoever looks for a city does not know that it came in a file.
  await page.getByLabel('Buscar por nombre').fill(`malaka ${run}`);
  await expect(page.getByRole('row', { name: `Malaka ${run}` })).toContainText('Deshecho');
  await expect(page.getByRole('row', { name: `Gadir ${run}` })).toHaveCount(0);
  await page.getByLabel('Situación').selectOption('Publicado');
  await expect(page.getByText('No hay ningún cambio así.')).toBeVisible();
  await expectAccessible(page);
});
