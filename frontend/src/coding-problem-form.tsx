import { useState } from 'react';

import {
  attemptBody,
  type AttemptDraft,
  codingLimits,
  emptyAttempt,
  sameAttempt,
  type Site,
  siteLabels,
  type SolvedProblem,
  tierLabel,
} from './coding';
import { AttemptFields } from './coding-attempt-fields';
import { BusyButton } from './components/busy-button/busy-button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { useReportDirty } from './use-report-dirty';

// Adds a problem together with its first attempt. `onSubmit` resolves when the problem is saved and
// rejects with the server's message; the form is emptied only after it resolves.
export function CodingProblemForm({
  today,
  busy,
  action,
  spinning,
  onSubmit,
  onLookup,
  onDirty,
}: {
  today: string;
  busy: boolean;
  action: string | undefined;
  spinning: boolean;
  onSubmit: (body: object) => Promise<boolean>;
  // Reads a Baekjoon problem from solved.ac; resolves to undefined when it could not.
  onLookup: (number: string) => Promise<SolvedProblem | undefined>;
  /** Told whether the form holds text that is not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  const [site, setSite] = useState<Site>('baekjoon');
  const [problemKey, setProblemKey] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [level, setLevel] = useState<number>();
  const [tags, setTags] = useState<string[]>([]);
  // The attempt as the form opened with it, to tell whether it was changed.
  const [blank, setBlank] = useState<AttemptDraft>(() => emptyAttempt(today));
  const [draft, setDraft] = useState(blank);
  useReportDirty(
    [problemKey, title, url].some((text) => text.trim() !== '') || !sameAttempt(draft, blank),
    onDirty,
  );

  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    const saved = await onSubmit({
      site,
      problemKey,
      title,
      ...(url.trim() ? { url } : {}),
      ...(site === 'baekjoon' && level !== undefined ? { level, tags } : {}),
      attempt: attemptBody(draft),
    });
    if (!saved) return;
    setProblemKey('');
    setTitle('');
    setUrl('');
    setLevel(undefined);
    setTags([]);
    const next = emptyAttempt(today);
    setBlank(next);
    setDraft(next);
  };

  const lookup = async () => {
    const found = await onLookup(problemKey.trim());
    if (!found) return;
    setTitle(found.title);
    setLevel(found.level);
    setTags(found.tags);
  };

  return (
    <form className="log-form coding-form" onSubmit={(event) => void submit(event)}>
      <label>
        Site
        <NativeSelect
          disabled={busy}
          value={site}
          onChange={(event) => {
            setSite(event.target.value as Site);
            setLevel(undefined);
            setTags([]);
          }}
        >
          {(Object.keys(siteLabels) as Site[]).map((value) => (
            <option key={value} value={value}>
              {siteLabels[value]}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        Problem ID
        <Input
          id="coding-key"
          required
          maxLength={codingLimits.key}
          disabled={busy}
          value={problemKey}
          onChange={(event) => {
            setProblemKey(event.target.value);
            setLevel(undefined);
            setTags([]);
          }}
        />
      </label>
      {site === 'baekjoon' && (
        <div className="actions wide">
          <BusyButton
            busy={action === 'lookup'}
            type="button"
            variant="outline"
            disabled={busy || !problemKey.trim()}
            onClick={() => void lookup()}
          >
            Fill in from solved.ac
          </BusyButton>
          {level !== undefined && (
            <span className="status">
              {tierLabel(level)}
              {tags.length > 0 && `, ${tags.join(', ')}`}
            </span>
          )}
        </div>
      )}
      <label className="wide">
        Title
        <Input
          required
          maxLength={codingLimits.title}
          disabled={busy}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="wide">
        Link (optional, filled in for Baekjoon and LeetCode)
        <Input
          type="url"
          maxLength={codingLimits.url}
          disabled={busy}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      <AttemptFields
        draft={draft}
        busy={busy}
        onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
      />
      <div className="actions wide">
        <BusyButton busy={spinning} type="submit" disabled={busy}>
          Add problem
        </BusyButton>
      </div>
    </form>
  );
}
