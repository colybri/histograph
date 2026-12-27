import { execSync } from 'node:child_process';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';

const PANEL = process.env.PANEL_URL ?? 'http://localhost:5173';
const ADD_ADMIN =
  process.env.ADD_ADMIN ?? 'docker compose exec -T api node apps/api/src/add-admin.ts';
const PASSWORD = 'a long password for tests';

async function choosePassword(page: Page, link: string) {
  await page.goto(link);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repite la contraseña nueva').fill(PASSWORD);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function newVisitor(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test('an administrator adds an editor, and closes their access', async ({ page, browser }) => {
  const run = Date.now().toString(36) + test.info().project.name;
  const admin = `admin-${run}@example.org`;
  const editor = `editor-${run}@example.org`;
  const name = `Editora ${run}`;

  const output = execSync(`${ADD_ADMIN} ${admin} Administradora`, { encoding: 'utf8' });
  const link = output.match(/http\S+/)?.[0] ?? '';
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Elige tu contraseña' })).toBeVisible();
  await expectAccessible(page);
  await choosePassword(page, link);
  await expect(page.getByRole('status')).toHaveText('Contraseña guardada. Ya puedes entrar.');

  await signIn(page, admin, 'not the password');
  await expect(page.getByRole('alert')).toHaveText('El correo o la contraseña no son correctos.');
  await signIn(page, admin);
  await expect(page.getByRole('heading', { name: 'Hola, Administradora' })).toBeVisible();

  await page.getByRole('link', { name: 'Personas' }).click();
  const form = page.getByRole('form', { name: 'Añadir a una persona' });
  await form.getByLabel('Nombre').fill(name);
  await form.getByLabel('Correo').fill(editor);
  await form.getByLabel('Función').selectOption('Editor');
  await form.getByRole('button', { name: 'Añadir' }).click();
  const theirs = await page.getByLabel('Enlace', { exact: true }).inputValue();
  await expect(page.getByRole('row', { name })).toContainText('Activo');
  await expectAccessible(page);

  const other = await newVisitor(browser);
  await choosePassword(other, theirs);
  await signIn(other, editor);
  await expect(other.getByText('Tu función es Editor.')).toBeVisible();
  await expect(other.getByRole('link', { name: 'Personas' })).toHaveCount(0);

  await page.getByRole('button', { name: `Cerrar acceso: ${name}` }).click();
  await expect(page.getByRole('row', { name })).toContainText('Cerrado');
  await other.reload();
  await expect(other.getByRole('form', { name: 'Entrar' })).toBeVisible();
  await signIn(other, editor);
  await expect(other.getByRole('alert')).toBeVisible();

  await page.getByRole('link', { name: 'Mi contraseña' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('form', { name: 'Entrar' })).toBeVisible();
  await page.goto(`${PANEL}/#/personas`);
  await expect(page.getByRole('form', { name: 'Entrar' })).toBeVisible();
});
