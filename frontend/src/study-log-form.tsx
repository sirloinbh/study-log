import { useDeferredValue, useState } from 'react';

import { BusyButton } from './components/busy-button/busy-button';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { NativeSelect } from './components/ui/native-select';
import { GoalPicker } from './goal-picker';
import { KeySentences } from './key-sentences';
import { Memo } from './memo';
import { TimeInput } from './picker-fields';
import {
  crossesMidnight,
  formatMinutes,
  plannedConflicts,
  previewMinutes,
  serviceClock,
  statusLabels,
  type StudyLogForm,
  type StudyStatus,
  type StudyType,
  studyTypeLabels,
} from './study-logs-data';
import type { Textbook } from './textbook';
import { AutosaveIndicator } from './ui-local/autosave-indicator';
import { DatePickerWithChips } from './ui-local/date-picker';
import { StickyActionBar } from './ui-local/sticky-action-bar';
import { UnsavedChangesGuard } from './ui-local/unsaved-changes';
import { UnderstandingPicker } from './understanding-picker';

// The most the memo column takes (backend study-logs.ts).
const memoLimit = 50000;

// The form that adds a study log or edits one. Each field reports a patch of the form, typed by
// field, so a text can never land in a number or a choice. The parent owns the form and saves it.
export function StudyLogFormView({
  form,
  editing,
  textbooks,
  chapters,
  busy,
  action,
  dirty = false,
  onPatch,
  onSubmit,
  onCancel,
}: {
  form: StudyLogForm;
  editing: boolean;
  textbooks: Textbook[];
  chapters: { id: number; label: string }[];
  busy: boolean;
  action: string | undefined;
  // The form holds text that is not saved yet (set by the parent, which knows the saved baseline).
  dirty?: boolean;
  onPatch: (patch: Partial<StudyLogForm>) => void;
  onSubmit: (event: { preventDefault(): void }) => void;
  onCancel: () => void;
}) {
  const minutes = previewMinutes(form.startTime, form.endTime);
  const conflicts = plannedConflicts(form);
  // The preview follows the typing when there is time, so a long memo does not slow the keys down (#776).
  const previewed = useDeferredValue(form.memo);
  const [finding, setFinding] = useState(false);
  const section = form.textbookId !== null && form.contentId !== null;
  // The select values '' and the numbers or words after it become null, a number or a boolean.
  const idOf = (value: string) => (value === '' ? null : Number(value));
  return (
    <form className="log-form" onSubmit={onSubmit}>
      <DatePickerWithChips
        text="Study date"
        id="study-log-date"
        disabled={busy}
        value={form.studyDate}
        onChange={(studyDate) => onPatch({ studyDate })}
      />
      <div className="time-now">
        <TimeInput
          text="Start"
          required
          disabled={busy}
          value={form.startTime}
          onChange={(event) => onPatch({ startTime: event.target.value })}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label="Set start to now"
          onClick={() => onPatch({ startTime: serviceClock() })}
        >
          Now
        </Button>
      </div>
      <div className="time-now">
        <TimeInput
          text="End"
          required
          disabled={busy}
          value={form.endTime}
          onChange={(event) => onPatch({ endTime: event.target.value })}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label="Set end to now"
          onClick={() => onPatch({ endTime: serviceClock() })}
        >
          Now
        </Button>
      </div>
      <label>
        Status
        <NativeSelect
          disabled={busy}
          value={form.status}
          onChange={(event) => onPatch({ status: event.target.value as StudyStatus })}
        >
          {(Object.keys(statusLabels) as StudyStatus[]).map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="half">
        Textbook
        <NativeSelect
          disabled={busy}
          value={form.textbookId ?? ''}
          // Picking another textbook clears the chapter, which belonged to the previous one.
          onChange={(event) =>
            onPatch({
              textbookId: idOf(event.target.value),
              contentId: null,
              finishedContentIds: [],
            })
          }
        >
          <option value="">None</option>
          {textbooks.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="half">
        Chapter/section
        <NativeSelect
          disabled={busy || form.textbookId === null}
          value={form.contentId ?? ''}
          onChange={(event) => onPatch({ contentId: idOf(event.target.value) })}
        >
          <option value="">{form.textbookId === null ? 'Choose a textbook first' : 'None'}</option>
          {chapters.map((chapter) => (
            <option key={chapter.id} value={chapter.id}>
              {chapter.label}
            </option>
          ))}
        </NativeSelect>
      </label>
      {form.textbookId !== null && chapters.length > 0 && (
        <fieldset className="finished-contents wide" disabled={busy}>
          <legend>Finished chapters and sections</legend>
          <div className="max-h-60 overflow-y-auto rounded-md border border-border p-2">
            {chapters.map((chapter) => {
              const id = `finished-content-${chapter.id}`;
              const checked = form.finishedContentIds.includes(chapter.id);
              return (
                <div key={chapter.id} className="flex items-center gap-2 py-1">
                  <Checkbox
                    id={id}
                    checked={checked}
                    onCheckedChange={(on) =>
                      onPatch({
                        finishedContentIds:
                          on === true
                            ? [...form.finishedContentIds, chapter.id]
                            : form.finishedContentIds.filter((value) => value !== chapter.id),
                      })
                    }
                  />
                  <label htmlFor={id} className="whitespace-pre-wrap">
                    {chapter.label}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>
      )}
      <label>
        Type
        <NativeSelect
          disabled={busy}
          value={form.studyType}
          onChange={(event) => onPatch({ studyType: event.target.value as StudyType })}
        >
          {(Object.keys(studyTypeLabels) as StudyType[]).map((type) => (
            <option key={type} value={type}>
              {studyTypeLabels[type]}
            </option>
          ))}
        </NativeSelect>
      </label>
      <UnderstandingPicker
        disabled={busy}
        value={form.understanding}
        onChange={(understanding) => onPatch({ understanding })}
      />
      <GoalPicker
        disabled={busy}
        value={form.goalAchieved}
        onChange={(goalAchieved) => onPatch({ goalAchieved })}
      />
      <label className="wide">
        Memo
        <textarea
          rows={16}
          maxLength={memoLimit}
          className="field-sizing-content min-h-96 md:min-h-[60vh]"
          disabled={busy}
          value={form.memo}
          onChange={(event) => onPatch({ memo: event.target.value })}
        />
      </label>
      {section && (
        <div className="wide">
          {finding ? (
            <KeySentences
              url={`/api/textbooks/${form.textbookId}/contents/${form.contentId}/key-sentences`}
              disabled={busy}
              onAdd={(text) => {
                const next = form.memo.trim() ? `${form.memo.trimEnd()}\n\n${text}` : text;
                if (next.length > memoLimit)
                  return `The memo can hold at most ${memoLimit.toLocaleString('en-US')} characters`;
                onPatch({ memo: next });
              }}
              onClose={() => setFinding(false)}
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setFinding(true)}
            >
              Find important sentences in this section
            </Button>
          )}
        </div>
      )}
      {previewed.trim() && (
        <section className="memo-preview wide" aria-label="Memo preview">
          <h3>Preview</h3>
          <Memo text={previewed} />
        </section>
      )}
      <p className="duration wide" aria-live="polite">
        Study time <strong>{minutes === undefined ? '—' : formatMinutes(minutes)}</strong>
        {crossesMidnight(form.startTime, form.endTime) ? ' (ends the next day)' : ''}
      </p>
      <p className="wide text-body-sm" role="status">
        {conflicts.length > 0 &&
          `Planned logs do not count toward the goal, the statistics or reviews, but this one has ${conflicts.join(', ')}. Change Status to Done if the session took place.`}
      </p>
      <StickyActionBar className="wide">
        <BusyButton busy={action === 'save'} type="submit" disabled={busy}>
          {editing ? 'Save changes' : 'Save'}
        </BusyButton>
        {editing && (
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <AutosaveIndicator unsaved={dirty} stored={!editing} />
      </StickyActionBar>
      <UnsavedChangesGuard dirty={dirty} />
    </form>
  );
}
