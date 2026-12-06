import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { KeySentences, maxPastedChars } from './key-sentences';
import { findAlert, getAlert } from './test/alert';
import { type Answer, fakeApi } from './test/fake-api';
import { render } from './test/render';

const url = '/api/textbooks/1/contents/10/key-sentences';

// Answers the reading with `reply`; keeps what was sent (#552).
function fakeServer(reply: Answer) {
  return fakeApi((request) => {
    expect(request.headers).toEqual({ 'x-requested-with': 'study-log' });
    return reply;
  }).sent;
}

const found = {
  body: {
    sentences: [
      { kind: 'definition', text: 'A vector space is a set $V$.' },
      { kind: 'formula', text: '$\\det(AB) = \\det A \\det B$' },
      { kind: 'theorem', text: 'Every basis has the same size.' },
    ],
    model: 'claude-sonnet-5-5',
  },
};

function open() {
  const onAdd = vi.fn();
  render(<KeySentences url={url} onAdd={onAdd} onClose={() => {}} />);
  return onAdd;
}

test('pasted text is read, checked, edited and added to the memo, one sentence per line', async () => {
  const sent = fakeServer(found);
  const onAdd = open();
  fireEvent.change(screen.getByLabelText('Section text'), {
    target: { value: 'A vector space is a set $V$. ...' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  expect(await screen.findByText('Found 3. Check them before adding')).toBeInTheDocument();
  expect(sent[0]!.path).toBe(url);
  expect(sent[0]!.form?.get('text')).toBe('A vector space is a set $V$. ...');
  expect(sent[0]!.form?.has('file')).toBe(false);

  // Leave out the formula and fix the theorem's text.
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Formula 2' })).getByLabelText('Add this one'),
  );
  fireEvent.change(
    within(screen.getByRole('group', { name: 'Theorem 3' })).getByLabelText('Sentence'),
    { target: { value: 'Every basis of $V$ has the same size.' } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add 2 to the memo' }));
  expect(onAdd).toHaveBeenCalledWith(
    'A vector space is a set $V$.\nEvery basis of $V$ has the same size.',
  );
  expect(screen.queryByRole('group', { name: 'Theorem 3' })).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Added 2 sentences to the memo');
});

test('a file is sent as the file field, and an empty sentence cannot be added', async () => {
  const sent = fakeServer(found);
  const onAdd = open();
  fireEvent.click(screen.getByLabelText('Pages (PDF or photo)'));
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  expect(await findAlert()).toHaveTextContent('Choose a PDF or photo first');
  expect(sent).toHaveLength(0);

  fireEvent.change(screen.getByLabelText('Section pages (PDF or photo, up to 20 MB)'), {
    target: { files: [new File(['%PDF-1.7'], 'p.pdf', { type: 'application/pdf' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  await screen.findByText('Found 3. Check them before adding');
  expect((sent[0]!.form?.get('file') as File).name).toBe('p.pdf');
  expect(sent[0]!.form?.has('text')).toBe(false);

  fireEvent.change(
    within(screen.getByRole('group', { name: 'Definition 1' })).getByLabelText('Sentence'),
    { target: { value: '  ' } },
  );
  expect(getAlert()).toHaveTextContent('Every sentence to add needs its text');
  expect(screen.getByRole('button', { name: 'Add 3 to the memo' })).toBeDisabled();
  expect(onAdd).not.toHaveBeenCalled();
});

test('nothing is sent without text, or with too much of it', async () => {
  const sent = fakeServer(found);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  expect(await findAlert()).toHaveTextContent('Paste the section text first');
  fireEvent.change(screen.getByLabelText('Section text'), {
    target: { value: 'x'.repeat(maxPastedChars + 1) },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  expect(await findAlert()).toHaveTextContent('at most 40,000 characters');
  expect(sent).toHaveLength(0);
});

test('an empty result and a failed reading are told, and nothing is added', async () => {
  fakeServer({ body: { sentences: [], model: 'm' } });
  const onAdd = open();
  fireEvent.change(screen.getByLabelText('Section text'), { target: { value: 'Some text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  expect(await screen.findByText('No important sentences were found')).toBeInTheDocument();
  expect(onAdd).not.toHaveBeenCalled();
});

test('a failed reading shows the server message', async () => {
  fakeServer({ status: 504, body: { error: 'The service took too long. Try again' } });
  open();
  fireEvent.change(screen.getByLabelText('Section text'), { target: { value: 'Some text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find sentences' }));
  await waitFor(() =>
    expect(getAlert()).toHaveTextContent(
      'Could not read the section: The service took too long. Try again',
    ),
  );
  expect(screen.queryByRole('button', { name: /to the memo/ })).not.toBeInTheDocument();
});
