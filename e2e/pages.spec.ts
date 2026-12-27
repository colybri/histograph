import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
}

test('the site opens and is accessible', async ({ page }) => {
  await page.goto('http://127.0.0.1:4321');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Histograph');
  await expectAccessible(page);
});

test('the panel reaches the API and is accessible', async ({ page }) => {
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('status')).toHaveText('API conectada. Versión: e2e');
  await expectAccessible(page);
});

test('the panel says when the API does not answer', async ({ page }) => {
  await page.route('**/graphql', (route) => route.abort());
  await page.goto('http://127.0.0.1:5173');
  await expect(page.getByRole('status')).toHaveText('La API no responde.');
});
