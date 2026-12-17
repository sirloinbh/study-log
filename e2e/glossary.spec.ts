import { expect, test } from './support/overflow';

// #723: add a term, find it by search, relate a second entry to it, then delete both.
const termTitle = 'E2E mutex';
const otherTitle = 'E2E semaphore';

async function cleanUp(page: import('@playwright/test').Page) {
  const res = await page.request.get('/api/glossary?q=E2E');
  const { entries } = (await res.json()) as { entries: { id: number; title: string }[] };
  for (const found of entries.filter((e) => e.title.startsWith('E2E ')))
    await page.request.delete(`/api/glossary/${found.id}`);
}

test('a term is added, found, related to another and deleted', async ({ page }) => {
  await cleanUp(page);
  await page.goto('/glossary');
  for (const title of [termTitle, otherTitle]) {
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByLabel(/^Description/).fill('Some text\n\n```c\nlock(&m);\n```');
    if (title === otherTitle) {
      await page.getByLabel('Related entries').click();
      await page.getByRole('option', { name: new RegExp(termTitle) }).click();
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Added')).toBeVisible();
  }
  await page.getByLabel('Search', { exact: true }).fill('semaphore');
  await expect(page.getByRole('heading', { name: otherTitle })).toBeVisible();
  await expect(page.getByRole('heading', { name: termTitle })).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(termTitle) })).toBeVisible();
  await cleanUp(page);
});
