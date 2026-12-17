import { BusyButton } from './components/busy-button/busy-button';
import { MultiSelect } from './components/multi-select/multi-select';
import { Button } from './components/ui/button';
import { DateField } from './components/ui/date-field';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import {
  type GlossaryForm,
  type GlossaryKind,
  glossaryLimits,
  type GlossaryOption,
  optionLabels,
} from './glossary';
import type { Textbook } from './textbook';

export function GlossaryFormCard({
  kind,
  form,
  editing,
  textbooks,
  options,
  busy,
  saving,
  today,
  onChange,
  onSubmit,
  onCancel,
}: {
  kind: GlossaryKind;
  form: GlossaryForm;
  editing: boolean;
  textbooks: Textbook[];
  options: GlossaryOption[];
  busy: boolean;
  saving: boolean;
  today: string;
  onChange: (change: Partial<GlossaryForm>) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const labels = optionLabels(options);
  const chosen = form.relatedIds.flatMap(
    (id) => labels.find((item) => item.id === id)?.label ?? [],
  );
  const noun = kind === 'term' ? 'term' : 'textbook note';
  return (
    <section className="card" aria-label={editing ? `Edit the ${noun}` : `Add a ${noun}`}>
      <h2>{editing ? `Edit the ${noun}` : `Add a ${noun}`}</h2>
      <form
        className="log-form glossary-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <label className="title">
          Title
          <Input
            id="glossary-title"
            required
            maxLength={glossaryLimits.title}
            disabled={busy}
            value={form.title}
            onChange={(event) => onChange({ title: event.target.value })}
          />
        </label>
        <DateField
          label="Date"
          required
          disabled={busy}
          today={today}
          value={form.date}
          onValueChange={(date) => onChange({ date })}
        />
        {kind === 'textbook' && (
          <>
            <label>
              Textbook
              <NativeSelect
                id="glossary-textbook"
                required
                disabled={busy}
                value={form.textbookId}
                onChange={(event) => onChange({ textbookId: event.target.value })}
              >
                <option value="">Choose a textbook</option>
                {textbooks.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.title}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label>
              Chapter or page
              <Input
                id="glossary-location"
                maxLength={glossaryLimits.location}
                disabled={busy}
                value={form.location}
                onChange={(event) => onChange({ location: event.target.value })}
              />
            </label>
          </>
        )}
        <div className="wide">
          <label htmlFor="glossary-description">
            Description (Markdown; put code between ``` lines)
          </label>
          <Textarea
            id="glossary-description"
            limit={glossaryLimits.description}
            disabled={busy}
            value={form.description}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </div>
        <div className="wide">
          <label htmlFor="glossary-related">Related entries</label>
          <MultiSelect
            id="glossary-related"
            disabled={busy}
            listLabel="Entries you can relate"
            options={labels.map((item) => item.label)}
            value={chosen}
            onValueChange={(picked) =>
              onChange({
                relatedIds: picked.flatMap(
                  (label) => labels.find((item) => item.label === label)?.id ?? [],
                ),
              })
            }
          />
        </div>
        <div className="actions wide">
          <BusyButton busy={saving} type="submit" disabled={busy}>
            {editing ? 'Save changes' : 'Add'}
          </BusyButton>
          {editing && (
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
