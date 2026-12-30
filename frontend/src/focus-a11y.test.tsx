import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { Exercises } from './exercises';
import { Memo } from './memo';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';
import { StudyLogScreen } from './test/study-log-screen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('Edit on a study log moves focus to the date field', async () => {
  const studyLog = {
    id: 1,
    studyDate: '2026-10-21',
    startTime: '09:00',
    endTime: '10:30',
    durationMinutes: 90,
    memo: 'matrix',
    status: 'done',
    textbookId: null,
    textbookTitle: null,
    contentId: null,
    contentNumber: null,
    contentTitle: null,
    finishedContentIds: [],
    understanding: null,
    goalAchieved: null,
    studyType: 'new',
  };
  fakeApi({
    'GET /api/study-logs/1': { body: { studyLog } },
    'GET /api/textbooks': { body: { textbooks: [] } },
    'GET /api/study-logs/calendar': { body: { month: '2026-10', days: [] } },
    'GET /api/study-logs': {
      body: {
        studyLogs: [studyLog],
      },
    },
  });
  render(<StudyLogScreen today="2026-10-23" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /Edit log/ }))[0]!);
  await waitFor(() => expect(document.activeElement?.id).toBe('study-log-date'));
});

test('closing the extraction panel returns focus to "Read from file"', async () => {
  fakeApi({ 'GET /api/textbooks/1/contents/10/exercises': { body: { exercises: [] } } });
  render(
    <Exercises
      textbook={{ id: 1, title: 'Linear algebra', author: '', edition: '' }}
      tree={[{ id: 10, number: '1', title: 'Vectors', children: [] }]}
      onDirty={() => {}}
    />,
  );
  const open = await screen.findByRole('button', { name: 'Read from file' });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Read from file' })),
  );
});

test('a clamped memo takes its cut-off links out of the tab order', () => {
  // jsdom has no layout: the box is 60px tall, the second link sits below it.
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(60);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.textContent === 'hidden' ? 120 : 10;
  });
  render(<Memo clamp text={'[shown](https://a.example)\n\n[hidden](https://b.example)'} />);
  expect(screen.getByRole('link', { name: 'shown' })).not.toHaveAttribute('tabindex');
  expect(screen.getByRole('link', { name: 'hidden' })).toHaveAttribute('tabindex', '-1');
});

test('an unclamped memo keeps all its links tabbable', () => {
  render(<Memo text={'[one](https://a.example)'} />);
  expect(screen.getByRole('link', { name: 'one' })).not.toHaveAttribute('tabindex');
});

// #776: a parent that renders again, such as a list with one changed row.
test('a memo keeps its link elements, their tabindex and the focus when the page renders again', () => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(60);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.textContent === 'hidden' ? 120 : 10;
  });
  const text = '[shown](https://a.example)\n\n[hidden](https://b.example)';
  const page = (count: number, memoText = text) => (
    <div>
      <p>{count}</p>
      <Memo clamp text={memoText} />
    </div>
  );
  const { rerender } = render(page(1));
  const shown = screen.getByRole('link', { name: 'shown' });
  shown.focus();
  rerender(page(2));
  expect(screen.getByRole('link', { name: 'shown' })).toBe(shown);
  expect(shown).toHaveFocus();
  expect(screen.getByRole('link', { name: 'hidden' })).toHaveAttribute('tabindex', '-1');
  // Even a changed memo keeps the links it still has.
  rerender(page(3, `${text} more`));
  expect(screen.getByRole('link', { name: 'shown' })).toBe(shown);
  expect(shown).toHaveFocus();
});
