import { expect, test } from './support/overflow';

// #778: after a review is completed, the Undo message stays clear of the phone's bottom tabs.
test('the undo message sits above the bottom tabs, and Undo takes the completion back', async ({
  page,
}) => {
  const memo = 'E2E undo toast';
  const studied = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  const made = await page.request.post('/api/study-logs', {
    data: { studyDate: studied, startTime: '09:00', endTime: '10:00', memo, status: 'done' },
  });
  expect(made.status()).toBe(201);
  const { studyLog } = (await made.json()) as { studyLog: { id: number } };
  try {
    await page.goto('/reviews');
    const row = page.getByRole('listitem').filter({ hasText: memo });
    const complete = row.getByRole('button', { name: /^Complete review/ });
    await complete.click();
    const toast = page.getByRole('status').filter({ hasText: 'Review completed' });
    await expect(toast).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Main tabs' });
    if ((page.viewportSize()?.width ?? 1280) < 768) {
      const above = (await toast.boundingBox())!;
      const below = (await tabs.boundingBox())!;
      expect(above.y + above.height).toBeLessThanOrEqual(below.y);
    } else {
      await expect(tabs).toBeHidden();
    }
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(complete).toBeVisible();
  } finally {
    await page.request.delete(`/api/study-logs/${studyLog.id}`);
  }
});
