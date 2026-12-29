import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { type TableRow, tierGroupOf } from './coding';
import { CodingProblems } from './coding-problems';
import { findAlert } from './test/alert';
import { type Answer, fakeApi, type Sent } from './test/fake-api';
import { render } from './test/render';

// jsdom has no ResizeObserver; the Radix controls measure themselves with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const today = '2026-12-01';

const row = (n: number, extra: Partial<TableRow> = {}): TableRow => ({
  site: 'baekjoon',
  problemKey: String(1000 + n),
  title: `Problem ${n}`,
  url: null,
  level: 1,
  order: n,
  stage: 'Stage 1',
  topic: 'Math',
  problemId: null,
  attemptCount: 0,
  hasCode: false,
  whenToSolve: '',
  status: null,
  solvedOn: null,
  ...extra,
});

function server(problems: TableRow[], notes: unknown[] = []) {
  return fakeApi(({ path, method }: Sent): Answer | undefined => {
    if (path === '/api/coding/table') return { body: { problems, notes } };
    if (path === '/api/coding/goals') return { body: { lists: [] } };
    if (path.startsWith('/api/coding/goals/today')) return { body: { date: today, lists: [] } };
    if (method === 'POST') return { status: 201, body: { attempt: {} } };
    return undefined;
  });
}

beforeEach(() => window.history.replaceState(null, '', '/coding'));

describe('problem tables by difficulty', () => {
  test('a level belongs to one tier table', () => {
    expect([null, 0, 1, 5, 6, 10, 11, 16, 21, 26, 30, 31].map(tierGroupOf)).toEqual([
      'Unrated',
      'Unrated',
      'Bronze',
      'Bronze',
      'Silver',
      'Silver',
      'Gold',
      'Platinum',
      'Diamond',
      'Ruby',
      'Ruby',
      'Unrated',
    ]);
  });

  test('problems land in the right tier table in curriculum order, with the exact tier', async () => {
    server([
      row(1, { level: 1 }),
      row(2, { level: 8 }),
      row(3, { level: 5 }),
      row(4, { level: null }),
      row(5, { level: 12 }),
    ]);
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: 'Bronze problems' });
    const tables = screen.getAllByRole('table').map((table) => table.getAttribute('aria-label'));
    expect(tables).toEqual([
      'Bronze problems',
      'Silver problems',
      'Gold problems',
      'Unrated problems',
    ]);
    const bronze = within(screen.getByRole('table', { name: 'Bronze problems' }));
    const titles = bronze.getAllByRole('rowheader').map((cell) => cell.textContent);
    expect(titles).toEqual(['Problem 1', 'Problem 3']);
    expect(bronze.getByText('Bronze V')).toBeTruthy();
    expect(bronze.getByText('Bronze I')).toBeTruthy();
    expect(
      within(screen.getByRole('table', { name: 'Silver problems' })).getByText('Silver III'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('table', { name: 'Unrated problems' })).getByText('Unrated'),
    ).toBeTruthy();
  });

  test('a row links to the problem in a new tab and shows the solve date', async () => {
    server([
      row(1, {
        url: 'https://www.acmicpc.net/problem/1001',
        problemId: 7,
        status: 'solved',
        solvedOn: '2026-11-30',
        attemptCount: 2,
      }),
    ]);
    render(<CodingProblems today={today} />);
    const link = await screen.findByRole('link', { name: 'Open Baekjoon 1001 Problem 1' });
    expect(link.getAttribute('href')).toBe('https://www.acmicpc.net/problem/1001');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByText('2026-11-30')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Solved alone: Problem 1' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  test('O, △ and X save an attempt dated today on a problem that is in the log', async () => {
    const api = server([row(1, { problemId: 7, status: 'failed', attemptCount: 1 })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Solved alone: Problem 1' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toMatchObject({
      method: 'POST',
      path: '/api/coding/problems/7/attempts',
      body: { date: today, result: 'solved' },
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Problem 1: Solved'));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Solved after reading a solution, solve again: Problem 1',
      }),
    );
    await waitFor(() => expect(api.sent.length).toBe(2));
    expect(api.sent[1]?.body).toEqual({ date: today, result: 'partial' });
  });

  test('a problem that is not in the log yet is added with its first attempt', async () => {
    const api = server([row(1, { level: 7 })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not solved: Problem 1' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toMatchObject({
      method: 'POST',
      path: '/api/coding/problems',
      body: {
        site: 'baekjoon',
        problemKey: '1001',
        title: 'Problem 1',
        level: 7,
        attempt: { date: today, result: 'failed' },
      },
    });
  });

  test('the status that is already set is not saved again', async () => {
    const api = server([row(1, { problemId: 7, status: 'solved', attemptCount: 1 })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Solved alone: Problem 1' }));
    expect(api.sent).toEqual([]);
  });

  test('filters by stage, topic and status, and searches by number or title', async () => {
    server([
      row(1, { stage: 'Stage 1', topic: 'Math', status: 'solved', problemId: 1 }),
      row(2, { stage: 'Stage 1', topic: 'Loops', status: 'partial', problemId: 2 }),
      row(3, { stage: 'Stage 2', topic: 'Math', status: 'failed', problemId: 3 }),
      row(4, { stage: 'Stage 2', topic: 'Sorting' }),
    ]);
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: 'Bronze problems' });
    const shown = () =>
      within(screen.getByRole('table', { name: 'Bronze problems' }))
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent);
    expect(shown()).toHaveLength(4);

    fireEvent.change(screen.getByLabelText('Stage'), { target: { value: 'Stage 2' } });
    expect(shown()).toEqual(['Problem 3', 'Problem 4']);
    const chip = (group: string, name: RegExp) =>
      within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });
    fireEvent.click(chip('Tag', /^Math/));
    expect(shown()).toEqual(['Problem 3']);
    fireEvent.click(chip('Tag', /^Math/));
    fireEvent.change(screen.getByLabelText('Stage'), { target: { value: '' } });
    fireEvent.click(chip('Status', /^Not tried/));
    expect(shown()).toEqual(['Problem 4']);
    fireEvent.click(chip('Status', /^△/));
    expect(shown()).toEqual(['Problem 2']);
    fireEvent.click(chip('Status', /^△/));
    expect(chip('Status', /^△/).getAttribute('aria-checked')).toBe('false');
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: '1003' } });
    expect(shown()).toEqual(['Problem 3']);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'problem 1' } });
    expect(shown()).toEqual(['Problem 1']);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'nothing' } });
    expect(await screen.findByText('No problems match these filters')).toBeTruthy();
    // One tap clears the filters and the address.
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(shown()).toHaveLength(4);
    expect(window.location.search).toBe('');
  });

  test('filters and sort live in the address and are read back after a reload', async () => {
    window.history.replaceState(null, '', '/coding?tier=Bronze&status=none&sort=-title');
    server([row(1, { status: 'solved', problemId: 1 }), row(2), row(3), row(4, { level: 12 })]);
    render(<CodingProblems today={today} />);
    const bronze = await screen.findByRole('table', { name: 'Bronze problems' });
    const titles = () =>
      within(bronze)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent);
    expect(titles()).toEqual(['Problem 3', 'Problem 2']);
    expect(screen.queryByRole('table', { name: 'Gold problems' })).toBeNull();
    expect(within(bronze).getByRole('columnheader', { name: /Title/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    // Clicking the sorted column again returns to the curriculum order and drops the parameter.
    fireEvent.click(within(bronze).getByRole('button', { name: /Title/ }));
    expect(titles()).toEqual(['Problem 2', 'Problem 3']);
    expect(window.location.search).toBe('?tier=Bronze&status=none');
  });

  test('the Sort by select, for phones, sorts the tables and keeps the sort in the address', async () => {
    server([row(1), row(2), row(3)]);
    render(<CodingProblems today={today} />);
    const bronze = await screen.findByRole('table', { name: 'Bronze problems' });
    const titles = () =>
      within(bronze)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent);
    expect(titles()).toEqual(['Problem 1', 'Problem 2', 'Problem 3']);
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: '-title' } });
    expect(titles()).toEqual(['Problem 3', 'Problem 2', 'Problem 1']);
    expect(window.location.search).toBe('?sort=-title');
    expect(within(bronze).getByRole('columnheader', { name: /Title/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: '' } });
    expect(titles()).toEqual(['Problem 1', 'Problem 2', 'Problem 3']);
    expect(window.location.search).toBe('');
  });

  test('many tags are folded behind Show all, and a chosen tag stays visible', async () => {
    const topics = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    server(topics.map((topic, index) => row(index + 1, { topic })));
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: 'Bronze problems' });
    const tags = () => within(screen.getByRole('radiogroup', { name: 'Tag' }));
    const names = () =>
      tags()
        .getAllByRole('radio', { checked: false })
        .map((button) => button.textContent?.[0]);
    expect(names().slice(0, 6)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(tags().queryByRole('radio', { name: /^G/ })).toBeNull();
    const more = screen.getByRole('button', { name: 'Show all 8 tags' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(tags().getByRole('radio', { name: /^H/ })).toBeTruthy();
    fireEvent.click(tags().getByRole('radio', { name: /^H/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer tags' }));
    // The chosen tag H is kept although it is past the sixth.
    expect(tags().getByRole('radio', { name: /^H/ })).toHaveAttribute('aria-checked', 'true');
    expect(tags().queryByRole('radio', { name: /^G/ })).toBeNull();
  });

  test('the status chips count what they would show and the result count follows the filters', async () => {
    server([row(1, { status: 'solved', problemId: 1 }), row(2), row(3)]);
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: 'Bronze problems' });
    expect(screen.getByText('3 problems')).toBeTruthy();
    const status = within(screen.getByRole('radiogroup', { name: 'Status' }));
    expect(status.getByRole('radio', { name: /^Not tried/ }).textContent).toContain('2');
    fireEvent.click(status.getByRole('radio', { name: /^Not tried/ }));
    expect(screen.getByText('2 of 3 problems')).toBeTruthy();
  });

  test('an open row of a problem not in the log says there are no attempts yet', async () => {
    server([row(1)]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    expect(await screen.findByText(/No attempts yet/)).toBeTruthy();
  });

  test('500 problems are shown in their tables', async () => {
    const levels = [3, 8, 13, 18, 23];
    const problems = Array.from({ length: 500 }, (_, i) =>
      row(i + 1, { level: levels[i % levels.length]! }),
    );
    server(problems);
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: 'Bronze problems' });
    for (const [name, count] of [
      ['Bronze', 100],
      ['Silver', 100],
      ['Gold', 100],
      ['Platinum', 100],
      ['Diamond', 100],
    ] as const) {
      const table = screen.getByRole('table', { name: `${name} problems` });
      expect(within(table).getAllByRole('rowheader')).toHaveLength(count);
    }
    // In curriculum order inside a table: 1, 6, 11 ...
    const bronze = within(screen.getByRole('table', { name: 'Bronze problems' }));
    expect(
      bronze
        .getAllByRole('rowheader')
        .slice(0, 3)
        .map((cell) => cell.textContent),
    ).toEqual(['Problem 1', 'Problem 6', 'Problem 11']);
  });
});

const answer = [
  '## Approach',
  '',
  '1. Read `n`',
  '2. Sum the digits',
  '',
  '```python',
  'def solve(n):',
  '\tif n < 10:',
  '\t\treturn n',
  '',
  '    return sum(map(int, str(n)))',
  '```',
].join('\n');

describe('problem memo', () => {
  function memoServer(memo: string, problems: TableRow[]) {
    return fakeApi(({ path, method }: Sent): Answer | undefined => {
      if (path === '/api/coding/table') return { body: { problems } };
      if (path === '/api/coding/goals') return { body: { lists: [] } };
      if (path.startsWith('/api/coding/goals/today')) return { body: { date: today, lists: [] } };
      if (path === '/api/coding/problems/7' && method === 'GET')
        return { body: { problem: { id: 7, memo }, attempts: [] } };
      if (path === '/api/coding/problems/7/memo' && method === 'PUT')
        return { body: { problem: { id: 7, memo: 'saved' } } };
      if (method === 'POST') return { status: 201, body: { problem: {}, attempts: [] } };
      return undefined;
    });
  }

  test('a memo shows its heading, list and code block the way a study log memo does', async () => {
    memoServer(answer, [row(1, { problemId: 7, attemptCount: 1, status: 'solved' })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    const memo = await screen.findByLabelText('Memo for Problem 1');
    expect(within(memo).getByRole('heading', { name: 'Approach' })).toBeTruthy();
    expect(within(memo).getAllByRole('listitem')).toHaveLength(2);
    const code = memo.querySelector('pre code');
    expect(code?.textContent).toContain('\tif n < 10:');
    expect(code?.textContent).toContain('    return sum(map(int, str(n)))');
  });

  test('editing keeps the pasted text as it is and saves it whole', async () => {
    const api = memoServer('', [row(1, { problemId: 7, attemptCount: 1, status: 'solved' })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    expect(await screen.findByText('No memo yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Problem 1 edit memo' }));
    const box = screen.getByLabelText<HTMLTextAreaElement>('Memo (Markdown)');
    expect(box.maxLength).toBe(50000);
    fireEvent.change(box, { target: { value: answer } });
    expect(box.value).toBe(answer);
    fireEvent.click(screen.getByRole('button', { name: 'Save memo' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toMatchObject({
      method: 'PUT',
      path: '/api/coding/problems/7/memo',
      body: { memo: answer },
    });
    // The message is in the drawer, not on the page behind it.
    const drawer = within(screen.getByRole('dialog', { name: 'Problem 1' }));
    expect(await drawer.findByText('Memo saved')).toBeTruthy();
    expect(screen.getAllByText('Memo saved')).toHaveLength(1);
  });

  test('cancel leaves the memo as it was', async () => {
    const api = memoServer('old', [row(1, { problemId: 7, attemptCount: 1 })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit memo' }));
    fireEvent.change(screen.getByLabelText('Memo (Markdown)'), { target: { value: 'new' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('old')).toBeTruthy();
    expect(api.sent).toEqual([]);
  });

  test('a memo on a problem that is not in the log yet adds the problem with it', async () => {
    const api = memoServer('', [row(1, { level: 7 })]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit memo' }));
    fireEvent.change(screen.getByLabelText('Memo (Markdown)'), { target: { value: answer } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memo' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toMatchObject({
      method: 'POST',
      path: '/api/coding/problems',
      body: { site: 'baekjoon', problemKey: '1001', title: 'Problem 1', level: 7, memo: answer },
    });
  });
});

describe('answer code', () => {
  const code = 'def solve(n):\n\tif n < 10:\n\t\treturn n\n\n    return n % 9   \n';
  const attempts = [
    { id: 22, date: '2026-11-30', result: 'solved', language: 'Python', notes: 'n2', code },
    {
      id: 21,
      date: '2026-11-20',
      result: 'failed',
      language: 'C++',
      notes: '',
      code: 'int main() {}',
    },
    { id: 20, date: '2026-11-10', result: 'failed', language: 'Python', notes: '', code: '' },
  ];
  function codeServer(list = attempts) {
    return fakeApi(({ path, method }: Sent): Answer | undefined => {
      if (path === '/api/coding/table')
        return {
          body: {
            problems: [
              row(1, { problemId: 7, attemptCount: list.length, hasCode: true, status: 'solved' }),
            ],
          },
        };
      if (path === '/api/coding/goals') return { body: { lists: [] } };
      if (path.startsWith('/api/coding/goals/today')) return { body: { date: today, lists: [] } };
      if (path === '/api/coding/problems/7' && method === 'GET')
        return { body: { problem: { id: 7, memo: '' }, attempts: list } };
      if (path === '/api/coding/attempts/22' && method === 'PUT') return { body: { attempt: {} } };
      return undefined;
    });
  }

  test('the table says which problems have code', async () => {
    codeServer();
    render(<CodingProblems today={today} />);
    const attemptsButton = await screen.findByRole('button', { name: 'Problem 1 attempts' });
    expect(attemptsButton.parentElement?.textContent).toContain('Code');
  });

  test('the latest code is shown as a block that keeps its tabs, and earlier code is listed under it', async () => {
    codeServer();
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    const panel = await screen.findByLabelText('Answer code for Problem 1');
    const blocks = panel.querySelectorAll('pre code');
    expect(blocks[0]?.textContent).toBe(code);
    expect(blocks).toHaveLength(2);
    expect(blocks[1]?.textContent).toBe('int main() {}');
    const earlier = within(panel).getByRole('list');
    expect(earlier.textContent).toContain('2026-11-20');
    expect(earlier.textContent).toContain('C++');
    // An earlier attempt without code is not listed.
    expect(earlier.textContent).not.toContain('2026-11-10');
  });

  test('editing saves the latest attempt with its other fields and the code unchanged', async () => {
    const api = codeServer();
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit code' }));
    const box = screen.getByLabelText<HTMLTextAreaElement>('Code');
    expect(box.value).toBe(code);
    const edited = `${code}\n\tprint(1)\n`;
    fireEvent.change(box, { target: { value: edited } });
    fireEvent.click(screen.getByRole('button', { name: 'Save code' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]).toMatchObject({
      method: 'PUT',
      path: '/api/coding/attempts/22',
      body: { date: '2026-11-30', result: 'solved', language: 'Python', notes: 'n2', code: edited },
    });
  });

  test('code over the limit is refused with a message and not sent', async () => {
    const api = codeServer();
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit code' }));
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'x'.repeat(20001) } });
    expect((await findAlert()).textContent).toBe(
      'The code must be at most 20000 characters (now 20001)',
    );
    expect(screen.getByRole('button', { name: 'Save code' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'x'.repeat(20000) } });
    expect(screen.getByRole('button', { name: 'Save code' }).hasAttribute('disabled')).toBe(false);
    expect(api.sent).toEqual([]);
  });

  test('clearing the code sends an empty string, and a problem without attempts says to set a status first', async () => {
    const api = codeServer();
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit code' }));
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save code' }));
    await waitFor(() => expect(api.sent.length).toBe(1));
    expect(api.sent[0]?.body).toMatchObject({ code: '' });
  });

  test('without attempts the panel asks for a status first', async () => {
    codeServer([]);
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    expect(await screen.findByText(/Set a status first/)).toBeTruthy();
  });

  test('the copy button puts the code on the clipboard', async () => {
    codeServer();
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (written.push(text), Promise.resolve()) },
    });
    render(<CodingProblems today={today} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 attempts' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy the code of the latest attempt' }),
    );
    await waitFor(() => expect(written).toEqual([code]));
    expect(await screen.findByText('Code copied')).toBeTruthy();
  });
});

// #766: what is typed in the drawer is not lost without a question.
describe('drafts in the drawer', () => {
  const attempt = (id: number, date: string, code = '') => ({
    id,
    date,
    result: 'solved',
    language: 'Python',
    notes: '',
    code,
  });
  // A small server that keeps the attempts and can be told to fail. Problem 1 is in the log unless `added` is false.
  function draftServer({ added = true } = {}) {
    const state = {
      failWrites: false,
      failReads: false,
      added,
      attempts: [attempt(21, '2026-11-20', 'old')],
    };
    const failure = { status: 503, body: { error: 'The server is busy' } };
    const api = fakeApi(({ path, method, body }: Sent): Answer | undefined => {
      if (path === '/api/coding/table')
        return {
          body: { problems: [row(1, { problemId: state.added ? 7 : null }), row(2)] },
        };
      if (path === '/api/coding/goals') return { body: { lists: [] } };
      if (method === 'GET' && path === '/api/coding/problems/7')
        return state.failReads
          ? failure
          : { body: { problem: { id: 7, memo: 'saved memo' }, attempts: state.attempts } };
      if (method === 'GET') return undefined;
      if (state.failWrites) return failure;
      if (method === 'POST' && path === '/api/coding/problems') state.added = true;
      if (method === 'POST' && path.endsWith('/attempts'))
        state.attempts = [attempt(22, (body as { date: string }).date), ...state.attempts];
      if (method === 'DELETE') state.added = false;
      return { body: {} };
    });
    return { api, state };
  }
  const drawer = (name = 'Problem 1') => within(screen.getByRole('dialog', { name }));
  const open = async (name = 'Problem 1') =>
    fireEvent.click(await screen.findByRole('button', { name: `${name} attempts` }));
  const typeMemo = async (text: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit memo' }));
    fireEvent.change(screen.getByLabelText('Memo (Markdown)'), { target: { value: text } });
  };
  const typeCode = async (text: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 edit code' }));
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: text } });
  };
  const escape = () =>
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Problem 1' }), { key: 'Escape' });
  const question = () => screen.findByRole('dialog', { name: 'Discard your changes?' });
  const answerWith = async (name: string) =>
    fireEvent.click(within(await question()).getByRole('button', { name }));

  afterEach(() => {
    // @ts-expect-error -- jsdom has no matchMedia; remove the test double again.
    delete window.matchMedia;
  });

  test.each([
    ['the sheet on a phone', true],
    ['the drawer on a wide screen', false],
  ])('a failed save and a failed reload keep the memo, and %s says so', async (_, phone) => {
    window.matchMedia = ((query: string) => ({
      matches: phone && query === '(max-width: 767px)',
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    const { state } = draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await typeMemo('typed for an hour');
    state.failWrites = true;
    state.failReads = true;
    fireEvent.click(screen.getByRole('button', { name: 'Save memo' }));
    expect(await drawer().findByText('The server is busy')).toHaveAttribute('role', 'alert');
    expect(
      await drawer().findByText('Could not load the memo: The server is busy'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Memo (Markdown)')).toHaveValue('typed for an hour');

    // It can still be saved once the server is back.
    state.failWrites = false;
    state.failReads = false;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save memo' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save memo' }));
    expect(await drawer().findByText('Memo saved')).toBeInTheDocument();
  });

  test.each([
    ['memo', typeMemo, 'Memo (Markdown)'],
    ['code', typeCode, 'Code'],
  ] as const)('closing with an unsaved %s asks first', async (_, type, label) => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await type('typed');
    screen.getByLabelText(label).focus();
    escape();
    await answerWith('Keep editing');
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
    expect(screen.getByLabelText(label)).toHaveValue('typed');

    escape();
    await answerWith('Discard');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test.each([
    ['memo', typeMemo, 'Memo (Markdown)', 'saved memo'],
    ['code', typeCode, 'Code', 'old'],
  ] as const)('Cancel on a changed %s asks first', async (name, type, label, saved) => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await type('typed');
    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    await answerWith('Keep editing');
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
    expect(screen.getByLabelText(label)).toHaveValue('typed');

    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    await answerWith('Discard');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Problem 1 edit ${name}` })).toHaveFocus(),
    );
    expect(screen.queryByLabelText(label)).toBeNull();

    // Back to the saved text: nothing to lose, so Cancel closes at once.
    await type('typed');
    fireEvent.change(screen.getByLabelText(label), { target: { value: saved } });
    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(label)).toBeNull();
  });

  // #810: the page has one guard for the Add a problem form and the drawer.
  const leave = () => screen.findByRole('dialog', { name: 'Leave without saving?' });
  const typeProblem = (value: string) =>
    fireEvent.change(screen.getByLabelText('Problem ID'), { target: { value } });
  const closesAsk = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  test('leaving with a filled Add a problem form asks; an empty one does not', async () => {
    draftServer();
    render(
      <MemoryRouter>
        <Link to="/other">Elsewhere</Link>
        <Routes>
          <Route path="/other" element={<p>Other page</p>} />
          <Route path="*" element={<CodingProblems today={today} />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('button', { name: 'Problem 1 attempts' });
    expect(closesAsk()).toBe(false);
    typeProblem('1000');
    expect(closesAsk()).toBe(true);
    typeProblem('');
    expect(closesAsk()).toBe(false);
    typeProblem('1000');
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    fireEvent.click(within(await leave()).getByRole('button', { name: 'Stay' }));
    expect(screen.getByLabelText('Problem ID')).toHaveValue('1000');
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    fireEvent.click(within(await leave()).getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText('Other page')).toBeInTheDocument();
  });

  test('Back asks once while the form and the drawer both hold text, and Stay keeps both', async () => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    typeProblem('1000');
    await typeMemo('typed');
    window.history.back();
    const asked = await leave();
    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    fireEvent.click(within(asked).getByRole('button', { name: 'Stay' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Leave without saving?' })).toBeNull(),
    );
    expect(screen.getByLabelText('Memo (Markdown)')).toHaveValue('typed');
    expect(screen.getByLabelText('Problem ID')).toHaveValue('1000');
  });

  // #808: the attempt forms. An open edit form comes before the add form on the page.
  const notes = () => screen.getAllByLabelText('Notes').find((el) => el.closest('[role=dialog]'))!;
  const typeNotes = (value: string) => fireEvent.change(notes(), { target: { value } });
  const editAttempt = async (date = '2026-11-20') =>
    fireEvent.click(await screen.findByRole('button', { name: `${date} attempt edit` }));

  test.each([
    ['the add form', () => Promise.resolve()],
    ['the edit form', () => editAttempt()],
  ])('closing with unsaved attempt text in %s asks first', async (_, start) => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await screen.findByRole('button', { name: '2026-11-20 attempt edit' });
    await start();
    typeNotes('typed');
    // From the drawer's own button, so focus is not in the form when the question opens.
    const close = drawer().getByRole('button', { name: 'Close' });
    close.focus();
    fireEvent.click(close);
    await answerWith('Keep editing');
    await waitFor(() => expect(notes()).toHaveFocus());
    expect(notes()).toHaveValue('typed');

    escape();
    await answerWith('Discard');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('Cancel and Edit on another attempt ask while an attempt has unsaved text', async () => {
    const { state } = draftServer();
    state.attempts = [attempt(22, '2026-11-25'), attempt(21, '2026-11-20')];
    render(<CodingProblems today={today} />);
    await open();
    await editAttempt();
    typeNotes('typed');
    await editAttempt('2026-11-25');
    await answerWith('Keep editing');
    await waitFor(() => expect(notes()).toHaveFocus());
    expect(notes()).toHaveValue('typed');
    await editAttempt('2026-11-25');
    await answerWith('Discard');
    expect(
      await screen.findByRole('button', { name: '2026-11-20 attempt edit' }),
    ).toBeInTheDocument();
    expect(notes()).toHaveValue('');
    await waitFor(() => expect(notes()).toHaveFocus());

    typeNotes('typed again');
    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    await answerWith('Discard');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2026-11-25 attempt edit' })).toHaveFocus(),
    );
  });

  test('an unchanged or a saved attempt form closes at once', async () => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await editAttempt();
    fireEvent.click(drawer().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    typeNotes('typed');
    fireEvent.click(screen.getByRole('button', { name: 'Add attempt' }));
    expect(await drawer().findByText('Attempt added')).toBeInTheDocument();
    await waitFor(() => expect(notes()).toHaveValue(''));
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('a failed reload keeps the attempt being edited on the page', async () => {
    const { state } = draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await editAttempt();
    typeNotes('typed');
    state.failWrites = true;
    state.failReads = true;
    fireEvent.click(screen.getByRole('button', { name: 'Save attempt' }));
    expect(
      await drawer().findByText('Could not load the attempts: The server is busy'),
    ).toBeInTheDocument();
    expect(notes()).toHaveValue('typed');
  });

  test('closing without a change does not ask', async () => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await typeMemo('saved memo');
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('opening another problem asks, and the draft does not move to it', async () => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await typeMemo('about problem 1');
    await open('Problem 2');
    await answerWith('Discard');
    expect(await screen.findByRole('dialog', { name: 'Problem 2' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Memo (Markdown)')).toBeNull();
  });

  test('a new attempt keeps the code being typed, on the attempt it was started for', async () => {
    const { api } = draftServer();
    render(<CodingProblems today={today} />);
    await open();
    await typeCode('new code');
    fireEvent.click(screen.getByRole('button', { name: 'Add attempt' }));
    expect(await drawer().findByText('Attempt added')).toBeInTheDocument();
    expect(await screen.findByText('Attempt 2026-11-20')).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toHaveValue('new code');
    fireEvent.click(screen.getByRole('button', { name: 'Save code' }));
    await waitFor(() => expect(api.sent).toHaveLength(2));
    expect(api.sent[1]).toMatchObject({
      path: '/api/coding/attempts/21',
      body: { date: '2026-11-20', code: 'new code' },
    });
  });

  test('a status that adds the problem to the log keeps the memo being typed', async () => {
    const { api } = draftServer({ added: false });
    render(<CodingProblems today={today} />);
    await open();
    await typeMemo('typed first');
    fireEvent.click(screen.getByRole('button', { name: 'Solved alone: Problem 1' }));
    await api.requested(({ path }) => path === '/api/coding/problems/7');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save memo' })).toBeEnabled());
    expect(screen.getByLabelText('Memo (Markdown)')).toHaveValue('typed first');
  });

  test('a message of a drawer that closed is on the page', async () => {
    draftServer();
    render(<CodingProblems today={today} />);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Problem 1 delete' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this problem?' })).getByRole(
        'button',
        { name: 'Delete' },
      ),
    );
    expect(await screen.findByText('Problem deleted')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Problem deleted')).toBeInTheDocument();
  });
});

describe('stage progress and when to solve', () => {
  const stageRows = [
    row(1, { stage: '1단계', topic: '입출력', status: 'solved', problemId: 1 }),
    row(2, { stage: '1단계', topic: '입출력', status: 'partial', problemId: 2 }),
    row(3, { stage: '1단계', topic: '조건문' }),
    row(4, { stage: '2단계', topic: '배열', status: 'failed', problemId: 4 }),
    row(5, { stage: '', topic: '', order: null }),
  ];
  const notes = [{ stage: '1단계', topic: '조건문', learnFirst: 'if / elif / else' }];

  test('each stage shows done, solve again and total, and its topics show what to learn first', async () => {
    server(stageRows, notes);
    render(<CodingProblems today={today} />);
    const panel = await screen.findByLabelText('Stage progress');
    const first = within(panel).getByRole('progressbar', { name: '1단계 progress' });
    expect(first.getAttribute('aria-valuetext')).toBe('1 done, 1 to solve again, 3 in all');
    expect(first.getAttribute('aria-valuenow')).toBe('1');
    expect(first.getAttribute('aria-valuemax')).toBe('3');
    expect(
      within(panel)
        .getByRole('progressbar', { name: '2단계 progress' })
        .getAttribute('aria-valuetext'),
    ).toBe('0 done, 0 to solve again, 1 in all');
    // A problem without a stage is not counted in any stage.
    expect(within(panel).getAllByRole('progressbar')).toHaveLength(2);
    const topics = panel.querySelectorAll('.coding-stage-topics li');
    expect(topics[0]?.textContent).toContain('입출력');
    expect(topics[0]?.textContent).toContain('1 done, 1 to solve again, 2 in all');
    expect(topics[0]?.textContent).not.toContain('Learn first');
    expect(topics[1]?.textContent).toContain('Learn first: if / elif / else');
  });

  test('no stage panel when the problems have no stage', async () => {
    server([row(1, { stage: '', topic: '' })]);
    render(<CodingProblems today={today} />);
    await screen.findByRole('table', { name: /problems/ });
    expect(screen.queryByLabelText('Stage progress')).toBeNull();
  });

  test('an extra problem shows when it is good to solve', async () => {
    server([row(1, { whenToSolve: "3단계 '정렬' 뒤" }), row(2)]);
    render(<CodingProblems today={today} />);
    expect(await screen.findByText("Solve it after: 3단계 '정렬' 뒤")).toBeTruthy();
    expect(screen.getAllByText(/Solve it after/)).toHaveLength(1);
  });
});
