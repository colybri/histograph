import { expect, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, signIn } from './access.ts';

const API = process.env.API_URL ?? 'http://localhost:3000';

test('a program proposes a city with a key, until it is revoked', async ({ page, request }) => {
  const run = Date.now().toString(36) + test.info().project.name;
  const [name, city] = [`Museo ${run}`, `Gadir ${run}`];
  const email = `keys-${run}@example.org`;
  await choosePassword(page, addAdmin(email, 'Administradora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Claves de la API' }).click();
  const form = page.getByRole('form', { name: 'Nueva clave' });
  await form.getByLabel('Nombre').fill(name);
  await form.getByRole('button', { name: 'Crear clave' }).click();
  const key = await page.getByLabel('Clave', { exact: true }).inputValue();
  await expect(page.getByRole('row', { name })).toContainText('Nunca');
  await expectAccessible(page);

  const send = () =>
    request.post(`${API}/graphql`, {
      headers: { authorization: `Bearer ${key}` },
      data: {
        query: `mutation ($change: CityChangeInput!) {
          proposeCityChange(change: $change, idempotencyKey: "gadir") { status }
        }`,
        variables: {
          change: {
            newCity: { name: city, englishName: city },
            ...{ from: -800, to: 100, longitude: -6.3, latitude: 36.53, since: 'FOUNDED' },
            source: { title: 'An atlas', locator: 'p. 3' },
          },
        },
      },
    });
  expect(await (await send()).json()).toEqual({
    data: { proposeCityChange: { status: 'REVIEW' } },
  });

  await page.getByRole('link', { name: 'Cambios' }).click();
  await expect(page.getByRole('row', { name: city })).toContainText('En revisión');
  await expect(page.getByRole('row', { name: city })).toContainText(`Con la clave ${name}`);

  await page.getByRole('link', { name: 'Claves de la API' }).click();
  await page.getByRole('button', { name: `Anular: ${name}` }).click();
  await page.getByRole('button', { name: `¿Anular del todo?: ${name}` }).click();
  await expect(page.getByRole('row', { name })).toContainText('Anulada');
  expect((await send()).status()).toBe(401);
});
