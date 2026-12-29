import { useState } from 'react';

import { claudeTimeoutMs } from './claude-timeout';
import { BusyButton } from './components/busy-button/busy-button';
import { Button } from './components/ui/button';
import { Notice } from './components/ui/notice';
import { FileField } from './file-field';
import { type RequestError, requestForm } from './lib/api';
import { noticeOf } from './lib/notice-of';
import { useActionBusy } from './use-action-busy';

type Kind = 'definition' | 'theorem' | 'property' | 'claim' | 'formula' | 'summary';
type Sentence = { kind: Kind; text: string };
type Row = { key: number; include: boolean; kind: Kind; text: string };
type Source = 'file' | 'text';

const kindLabel: Record<Kind, string> = {
  definition: 'Definition',
  theorem: 'Theorem',
  property: 'Property',
  claim: 'Key claim',
  formula: 'Formula',
  summary: 'Summary',
};

// Same bounds as the server (backend/src/key-sentences.ts).
const maxBytes = 20 * 1024 * 1024;
export const maxPastedChars = 40_000;

// Picks the important sentences out of one textbook section with Claude (#552, rules in
// docs/decisions/extraction-rules.md section 7). `url` is the section's key-sentences API. The
// person uploads the section's pages or pastes its text, checks and edits the sentences, and
// `onAdd` gets the ticked ones, one per line, to append to the memo of the study log being
// written. Nothing is saved here.
export function KeySentences({
  url,
  disabled,
  onAdd,
  onClose,
}: {
  url: string;
  disabled?: boolean;
  // Returns a message when the text cannot be added (for example the memo would be too long); the
  // sentences stay for another try.
  onAdd: (text: string) => string | void;
  onClose: () => void;
}) {
  const [source, setSource] = useState<Source>('text');
  const [file, setFile] = useState<File>();
  const [pasted, setPasted] = useState('');
  const [rows, setRows] = useState<Row[]>();
  const [notice, setNotice] = useState<{ kind: 'status' | 'alert'; text: string }>();
  const { busy: working, action, run } = useActionBusy();
  const busy = disabled || working;

  const read = async () => {
    const form = new FormData();
    if (source === 'file') {
      if (!file) return setNotice({ kind: 'alert', text: 'Choose a PDF or photo first' });
      if (file.size > maxBytes)
        return setNotice({ kind: 'alert', text: 'The file must be at most 20 MB' });
      form.append('file', file);
    } else {
      if (!pasted.trim()) return setNotice({ kind: 'alert', text: 'Paste the section text first' });
      if (pasted.length > maxPastedChars)
        return setNotice({
          kind: 'alert',
          text: `The text must be at most ${maxPastedChars.toLocaleString('en-US')} characters`,
        });
      form.append('text', pasted);
    }
    await run('read', async () => {
      setRows(undefined);
      setNotice({ kind: 'status', text: 'Reading the section: this can take a minute' });
      try {
        const { sentences } = await requestForm<{ sentences: Sentence[] }>(url, form, {
          headers: { 'x-requested-with': 'study-log' },
          timeoutMs: claudeTimeoutMs,
        });
        setRows(sentences.map((sentence, key) => ({ key, include: true, ...sentence })));
        setNotice({
          kind: 'status',
          text: sentences.length
            ? `Found ${sentences.length}. Check them before adding`
            : 'No important sentences were found',
        });
      } catch (failure) {
        setNotice({
          kind: 'alert',
          text: `Could not read the section: ${(failure as RequestError).message}`,
        });
      }
    });
  };

  const edit = (key: number, change: Partial<Row>) =>
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const kept = rows?.filter((row) => row.include) ?? [];
  const empty = kept.some((row) => !row.text.trim());

  const add = () => {
    if (!kept.length || empty) return;
    const refused = onAdd(kept.map((row) => row.text.trim()).join('\n'));
    if (refused) return setNotice({ kind: 'alert', text: refused });
    setRows(undefined);
    setNotice({
      kind: 'status',
      text: `Added ${kept.length} sentence${kept.length === 1 ? '' : 's'} to the memo`,
    });
  };

  return (
    <section className="key-sentences" aria-label="Find the important sentences">
      {/* Not a <form>: the panel sits inside the study log form, and forms cannot nest. */}
      <div className="log-form">
        <p className="wide content-form-heading">Find the important sentences</p>
        <p className="wide hint">
          Claude picks out definitions, theorems and properties, key claims and summaries, and
          formulas. Each reading is a paid request and can take up to a minute. Nothing is added
          until you check the result.
        </p>
        <fieldset className="wide extraction-kind">
          <legend>The section is given as</legend>
          <label className="check">
            <input
              type="radio"
              name="key-sentences-source"
              disabled={busy}
              checked={source === 'text'}
              onChange={() => setSource('text')}
            />
            Pasted text
          </label>
          <label className="check">
            <input
              type="radio"
              name="key-sentences-source"
              disabled={busy}
              checked={source === 'file'}
              onChange={() => setSource('file')}
            />
            Pages (PDF or photo)
          </label>
        </fieldset>
        {source === 'text' ? (
          <label className="wide">
            Section text
            <textarea
              rows={8}
              disabled={busy}
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
            />
          </label>
        ) : (
          <FileField
            className="wide"
            label="Section pages (PDF or photo, up to 20 MB)"
            accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png"
            file={file}
            disabled={busy}
            onFile={setFile}
          />
        )}
        <div className="actions wide">
          <BusyButton
            busy={action === 'read'}
            type="button"
            disabled={busy}
            onClick={() => void read()}
          >
            Find sentences
          </BusyButton>
          <Button type="button" variant="outline" disabled={working} onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      <Notice notice={noticeOf(notice)} />
      {rows && rows.length > 0 && (
        <div className="extraction-review">
          <ol className="log-list">
            {rows.map((row, index) => (
              <li key={row.key}>
                <fieldset className="log-form" disabled={busy}>
                  <legend>{`${kindLabel[row.kind]} ${index + 1}`}</legend>
                  <label className="check wide">
                    <input
                      type="checkbox"
                      checked={row.include}
                      onChange={(event) => edit(row.key, { include: event.target.checked })}
                    />
                    Add this one
                  </label>
                  <label className="wide">
                    Sentence
                    <textarea
                      rows={3}
                      className="field-sizing-content"
                      value={row.text}
                      onChange={(event) => edit(row.key, { text: event.target.value })}
                    />
                  </label>
                </fieldset>
              </li>
            ))}
          </ol>
          {empty && (
            <p className="error" role="alert">
              Every sentence to add needs its text
            </p>
          )}
          <div className="actions">
            <Button type="button" disabled={busy || !kept.length || empty} onClick={add}>
              {`Add ${kept.length} to the memo`}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setRows(undefined);
                setNotice(undefined);
              }}
            >
              Discard
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
