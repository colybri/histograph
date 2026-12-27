import { type Browser, expect, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, signIn } from './access.ts';

const PANEL = process.env.PANEL_URL ?? 'http://localhost:5173';

async function newVisitor(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test('an administrator adds an editor, and closes their access', async ({ page, browser }) => {
  const run = Date.now().toString(36) + test.info().project.name;
  const admin = `admin-${run}@example.org`;
  const editor = `editor-${run}@example.org`;
  const name = `Editora ${run}`;

  const link = addAdmin(admin, 'Administradora');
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
