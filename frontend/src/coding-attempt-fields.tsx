import { type AttemptDraft, codingLimits, type Result, resultLabels } from './coding';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { DateInput } from './picker-fields';

// The fields of one attempt, shared by the new-problem form, the add-attempt form and the editor.
export function AttemptFields({
  draft,
  busy,
  onChange,
  notesId,
}: {
  draft: AttemptDraft;
  busy: boolean;
  onChange: (change: Partial<AttemptDraft>) => void;
  /** The id of the Notes field, for a form that puts focus back on it. */
  notesId?: string | undefined;
}) {
  return (
    <>
      <DateInput
        text="Date"
        required
        disabled={busy}
        value={draft.date}
        onChange={(event) => onChange({ date: event.target.value })}
      />
      <label>
        Result
        <NativeSelect
          disabled={busy}
          value={draft.result}
          onChange={(event) => onChange({ result: event.target.value as Result })}
        >
          {(Object.keys(resultLabels) as Result[]).map((result) => (
            <option key={result} value={result}>
              {resultLabels[result]}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label>
        Language
        <Input
          maxLength={codingLimits.language}
          disabled={busy}
          value={draft.language}
          onChange={(event) => onChange({ language: event.target.value })}
        />
      </label>
      <label className="wide">
        Notes
        <Input
          id={notesId}
          maxLength={codingLimits.notes}
          disabled={busy}
          value={draft.notes}
          onChange={(event) => onChange({ notes: event.target.value })}
        />
      </label>
    </>
  );
}
