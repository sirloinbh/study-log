import { Markdown } from './components/markdown/markdown';
import { Button } from './components/ui/button';
import type { GlossaryEntry } from './glossary';

// One entry: title, where it came from, its Markdown description (``` blocks are code boxes) and
// the entries it is related to. A related entry is a button that opens it.
export function GlossaryEntryCard({
  entry,
  busy,
  onEdit,
  onDelete,
  onOpenRelated,
}: {
  entry: GlossaryEntry;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onOpenRelated: (id: number) => void;
}) {
  const source = [entry.textbookTitle, entry.location].filter(Boolean).join(' · ');
  return (
    <article className="card glossary-entry" id={`glossary-${entry.id}`} tabIndex={-1}>
      <h3>{entry.title}</h3>
      <p className="status">
        <time dateTime={entry.date}>{entry.date}</time>
        {source && ` · ${source}`}
      </p>
      {entry.description && <Markdown headingStart={4}>{entry.description}</Markdown>}
      {entry.related.length > 0 && (
        <div className="glossary-related">
          <span className="status">Related</span>
          <ul>
            {entry.related.map((option) => (
              <li key={option.id}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenRelated(option.id)}
                >
                  {option.title}
                  <span className="sr-only">
                    {option.kind === 'term' ? ' (term)' : ' (textbook note)'}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="log-actions">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={`Edit: ${entry.title}`}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={`Delete: ${entry.title}`}
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
    </article>
  );
}
