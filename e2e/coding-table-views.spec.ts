import type { Page } from '@playwright/test';

import { expect, test } from './support/overflow';

// #646: sort, filter chips, the address and the detail panel of the coding problem table (#592, #642, #644).
// The two problems are made through the API and removed again, as coding-table.spec.ts does.
const prefix = 'zz-e2e-view';
const alpha = { key: `${prefix}-a`, title: 'E2E view alpha' };
const bravo = { key: `${prefix}-b`, title: 'E2E view bravo' };

async function removeProblems(page: Page) {
  const list = await page.request.get(`/api/coding/problems?q=${prefix}`);
  const { problems } = (await list.json()) as { problems: { id: number }[] };
  for (const problem of problems) await page.request.delete(`/api/coding/problems/${problem.id}`);
}

// Alpha has a solved attempt, bravo has none.
async function seed(page: Page) {
  await removeProblems(page);
  for (const [index, { key, title }] of [alpha, bravo].entries()) {
    const made = await page.request.post('/api/coding/problems', {
      data: {
        site: 'other',
        problemKey: key,
        title,
        ...(index === 0 ? { attempt: { result: 'solved' } } : {}),
      },
    });
    expect(made.status()).toBe(201);
  }
}

const titles = (page: Page) => page.getByRole('rowheader', { name: /E2E view/ }).allTextContents();

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the sort and a status chip survive a reload, and the detail is a bottom sheet', async ({
    page,
  }) => {
    await seed(page);
    try {
      await page.goto('/coding');
      await page.getByLabel('Sort by').selectOption('-title');
      await expect(page).toHaveURL(/sort=-title/);
      expect(await titles(page)).toEqual([bravo.title, alpha.title]);
      await page.reload();
      await expect(page.getByLabel('Sort by')).toHaveValue('-title');
      expect(await titles(page)).toEqual([bravo.title, alpha.title]);

      const solved = page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', {
        name: /^O Solved alone/,
      });
      await solved.click();
      await expect(page).toHaveURL(/status=solved/);
      await expect(solved).toHaveAttribute('aria-checked', 'true');
      await page.reload();
      await expect(solved).toHaveAttribute('aria-checked', 'true');
      expect(await titles(page)).toEqual([alpha.title]);

      // The detail opens from the bottom edge of the screen and Escape closes it.
      await page.getByRole('button', { name: `${alpha.title} attempts` }).click();
      const dialog = page.getByRole('dialog', { name: alpha.title });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(box!.y + box!.height)).toBeGreaterThanOrEqual(840);
      expect(Math.round(box!.width)).toBeGreaterThanOrEqual(388);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      await removeProblems(page);
    }
  });
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a column header sorts, Clear filters restores the list, and the detail is a right-hand drawer', async ({
    page,
  }) => {
    await seed(page);
    try {
      await page.goto('/coding');
      await expect(page.getByLabel('Sort by')).toBeHidden();
      const titleHead = page.getByRole('columnheader', { name: /Title/ }).first();
      await titleHead.getByRole('button').click();
      await titleHead.getByRole('button').click();
      await expect(titleHead).toHaveAttribute('aria-sort', 'descending');
      expect(await titles(page)).toEqual([bravo.title, alpha.title]);

      // A search with no match offers one tap back to the full list.
      await page.getByPlaceholder('Number or title').fill('no such problem zz');
      await expect(page.getByText('No problems match these filters')).toBeVisible();
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(page.getByPlaceholder('Number or title')).toHaveValue('');
      expect(await titles(page)).toEqual([bravo.title, alpha.title]);

      await page.getByRole('button', { name: `${bravo.title} attempts` }).click();
      const dialog = page.getByRole('dialog', { name: bravo.title });
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(box!.x + box!.width)).toBeGreaterThanOrEqual(1438);
      expect(box!.width).toBeLessThan(700);
      // The table stays in view and usable next to the drawer.
      await expect(page.getByRole('rowheader', { name: alpha.title })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      await removeProblems(page);
    }
  });
});
