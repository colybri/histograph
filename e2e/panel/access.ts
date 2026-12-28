import { execSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

const ADD_ADMIN =
  process.env.ADD_ADMIN ?? 'docker compose exec -T api node apps/api/src/add-admin.ts';
const PASSWORD = 'a long password for tests';

/** Adds an administrator from the console, and returns the link to choose their password. */
export function addAdmin(email: string, name: string): string {
  const output = execSync(`${ADD_ADMIN} ${email} ${name}`, { encoding: 'utf8' });
  return output.match(/http\S+/)?.[0] ?? '';
}

/** Everyone comes from another address, because the API limits the attempts of each one. */
export async function choosePassword(page: Page, link: string) {
  const address = `203.0.113.${randomInt(1, 255)}`;
  await page.route('**/auth/**', (route, request) =>
    route.continue({ headers: { ...request.headers(), 'cf-connecting-ip': address } }),
  );
  await page.goto(link);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repite la contraseña nueva').fill(PASSWORD);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Opens a form from the list of changes, which has a search of its own that looks like the form's. */
export async function openForm(page: Page, name: string) {
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}
