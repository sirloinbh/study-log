import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, useNavigate } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';

import type { TableRow } from './coding';
import { CodingProblemsPage } from './coding-problems';
import { RetrospectivesPage } from './retrospectives';
import type { Schedule } from './schedule';
import { SchedulesPage } from './schedules';
import { fakeApi } from './test/fake-api';
import { render } from './test/render';
import { TextbooksPage } from './textbooks';

// #786: a search result opens its page with the record selected and in view. The addresses are the ones
// backend/src/content-search.ts sends.
const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockClear();
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this.id);
  };
});

// Stands for a result picked in the search dialog while the page is already open: it navigates by code, not by a link.
function NextResult({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(to)}>
      Next result
    </button>
  );
}

const open = (address: string, page: ReactNode, next = '/') => {
  window.history.replaceState(null, '', address);
  render(
    <BrowserRouter>
      <NextResult to={next} />
      {page}
    </BrowserRouter>,
  );
};
const pickNext = () => fireEvent.click(screen.getByRole('button', { name: 'Next result' }));

const chapter = (id: number, title: string) => ({ id, number: '', title, children: [] });
const books = [
  { id: 1, title: 'Algebra', author: '', edition: '' },
  { id: 2, title: 'Calculus', author: '', edition: '' },
];
const exercise = (id: number, contentId: number, body: string) => ({
  id,
  textbookId: contentId < 20 ? 1 : 2,
  contentId,
  number: '1',
  body,
  important: false,
});
function textbookServer() {
  return fakeApi(({ path }) => {
    if (path === '/api/textbooks') return { body: { textbooks: books } };
    if (path === '/api/textbooks/1/contents')
      return { body: { contents: [chapter(10, 'Vectors'), chapter(11, 'Matrices')] } };
    if (path === '/api/textbooks/2/contents')
      return { body: { contents: [chapter(20, 'Limits'), chapter(21, 'Series')] } };
    const section = /\/contents\/(\d+)\/exercises$/.exec(path)?.[1];
    if (section) {
      const id = Number(section);
      return {
        body: { exercises: [exercise(id * 10, id, 'first'), exercise(id * 10 + 1, id, 'second')] },
      };
    }
    if (path.includes('/exercises?important=true')) return { body: { exercises: [] } };
    return undefined;
  });
}
const currentRecord = (id: string) => {
  const element = document.getElementById(id);
  expect(element, id).toHaveAttribute('aria-current', 'true');
  return element!;
};
const sectionPicker = () => screen.getByLabelText<HTMLSelectElement>('Section');

test('a textbook result shows that textbook', async () => {
  textbookServer();
  open('/textbooks?book=2', <TextbooksPage />);
  expect(await screen.findByRole('button', { name: 'Calculus' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await waitFor(() => expect(scrolled).toHaveBeenCalledWith('textbook-detail'));
  expect(within(document.getElementById('textbook-detail')!).getByText('Calculus')).toBeTruthy();
});

test('a section result shows its row in the contents and picks it for the exercises', async () => {
  textbookServer();
  open('/textbooks?book=2&section=21', <TextbooksPage />);
  await waitFor(() => expect(scrolled).toHaveBeenCalledWith('content-21'));
  expect(currentRecord('content-21')).toHaveTextContent('Series');
  expect(sectionPicker().value).toBe('21');
  expect(scrolled).toHaveBeenCalledTimes(1);
});

test('an exercise result shows the exercise in its section', async () => {
  textbookServer();
  open('/textbooks?book=1&section=11&exercise=111', <TextbooksPage />);
  await waitFor(() => expect(scrolled).toHaveBeenCalledWith('exercise-111'));
  expect(currentRecord('exercise-111')).toHaveTextContent('second');
  expect(sectionPicker().value).toBe('11');
  // Picking another textbook by hand leaves the result.
  fireEvent.click(screen.getByRole('button', { name: 'Calculus' }));
  await screen.findByText('Limits', { selector: '.content-label' });
  fireEvent.click(screen.getByRole('button', { name: 'Algebra' }));
  await screen.findByText('Vectors', { selector: '.content-label' });
  expect(sectionPicker().value).toBe('10');
  expect(scrolled).toHaveBeenCalledTimes(1);
});

test('a result picked on the open Textbooks page asks before it drops a typed exercise', async () => {
  textbookServer();
  open('/textbooks?book=1', <TextbooksPage />, '/textbooks?book=2&section=21');
  await screen.findByText('first');
  fireEvent.click(screen.getByRole('button', { name: /Add problem/ }));
  await waitFor(() => expect(document.getElementById('exercise-body')).toBeTruthy());
  fireEvent.change(document.getElementById('exercise-body')!, { target: { value: 'typed' } });
  pickNext();
  fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  expect(document.getElementById('exercise-body')).toHaveValue('typed');
  expect(screen.getByRole('button', { name: 'Algebra' })).toHaveAttribute('aria-current', 'true');

  pickNext();
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(scrolled).toHaveBeenCalledWith('content-21'));
  expect(screen.getByRole('button', { name: 'Calculus' })).toHaveAttribute('aria-current', 'true');
});

test('a textbook that is gone, or an address that is not an id, selects nothing', async () => {
  textbookServer();
  open('/textbooks?book=99', <TextbooksPage />, '/textbooks?book=x');
  await screen.findByRole('button', { name: 'Calculus' });
  pickNext();
  expect(screen.getByText('Choose a textbook from the list')).toBeTruthy();
  expect(scrolled).not.toHaveBeenCalled();
});

test('a schedule result shows that schedule, also on the open page', async () => {
  const schedule = (id: number, title: string): Schedule => ({
    id,
    title,
    startDate: '2026-03-02',
    endDate: '2026-03-08',
    weekdayMinutes: 120,
    restDayMinutes: 300,
    textbookId: null,
    textbookTitle: null,
    totalMinutes: 1200,
    itemCount: 7,
    currentEndDate: '2026-03-08',
    delayDays: 0,
    completedCount: 0,
    completedMinutes: 0,
    progressPercent: 0,
  });
  const all = [schedule(1, 'First'), schedule(2, 'Second'), schedule(3, 'Third')];
  fakeApi(({ path }) => {
    if (path === '/api/schedules') return { body: { schedules: all } };
    if (path === '/api/textbooks') return { body: { textbooks: [] } };
    const found = all.find((item) => path === `/api/schedules/${item.id}`);
    return found && { body: { schedule: found, items: [] } };
  });
  open('/schedules?schedule=2', <SchedulesPage today="2026-03-02" />, '/schedules?schedule=3');
  expect(await screen.findByRole('heading', { name: 'Second' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Second' })).toHaveAttribute('aria-current', 'true');
  expect(scrolled).toHaveBeenCalledWith('schedule-heading');
  pickNext();
  expect(await screen.findByRole('heading', { name: 'Third' })).toBeTruthy();
  await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2));
});

test('a retrospective result opens its period, also on the open page', async () => {
  fakeApi(({ path }) => {
    const url = new URL(path, 'http://app.test');
    if (url.pathname === '/api/retrospectives/period') {
      const monthly = url.searchParams.get('kind') === 'monthly';
      return {
        body: {
          kind: monthly ? 'monthly' : 'weekly',
          from: url.searchParams.get('date'),
          to: monthly ? '2026-02-28' : '2026-03-07',
          retrospective: null,
          summary: { totalMinutes: 0, studyDays: 0, logs: 0, goalsAchieved: 0, goalsChecked: 0 },
        },
      };
    }
    if (url.pathname === '/api/retrospectives') return { body: { retrospectives: [] } };
    return { body: { topHour: null, topWeekday: null, byHour: [], byWeekday: [] } };
  });
  open(
    '/retrospectives?kind=monthly&date=2026-02-01',
    <RetrospectivesPage today="2026-10-26" />,
    '/retrospectives?kind=weekly&date=2026-03-01',
  );
  expect(await screen.findByRole('heading', { name: /Monthly retrospective/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true');
  expect(scrolled).toHaveBeenCalledWith('retro-heading');
  pickNext();
  expect(await screen.findByRole('heading', { name: /Weekly retrospective/ })).toBeTruthy();
  await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2));
});

test('a coding result searches the table for its title, also on the open page', async () => {
  const row = (problemKey: string, title: string): TableRow => ({
    site: 'other',
    problemKey,
    title,
    url: null,
    level: null,
    order: null,
    stage: '',
    topic: '',
    whenToSolve: '',
    problemId: 1,
    attemptCount: 0,
    hasCode: false,
    status: null,
    solvedOn: null,
  });
  fakeApi(({ path }) => {
    if (path === '/api/coding/table')
      return { body: { problems: [row('a', 'A+B & C'), row('b', 'Two sum')], notes: [] } };
    return { status: 500, body: { error: 'Test server' } };
  });
  open('/coding?q=A%2BB+%26+C', <CodingProblemsPage today="2026-10-26" />, '/coding?q=Two+sum');
  expect(await screen.findByRole('rowheader', { name: 'A+B & C' })).toBeTruthy();
  expect(screen.queryByRole('rowheader', { name: 'Two sum' })).toBeNull();
  expect(scrolled).toHaveBeenCalledWith('coding-results');
  pickNext();
  expect(await screen.findByRole('rowheader', { name: 'Two sum' })).toBeTruthy();
  expect(screen.queryByRole('rowheader', { name: 'A+B & C' })).toBeNull();
});
