// Local version of the no-results pattern. It stays because the shared NoResults offers one action; this one also offers to widen the date range.
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';

// A search that found nothing: it says which term, and offers the next step that fits what was filled in.
export function NoResults({
  query,
  hasDates,
  hasFilters,
  onWiden,
  onClear,
}: {
  query: string;
  hasDates: boolean;
  hasFilters: boolean;
  onWiden: () => void;
  onClear: () => void;
}) {
  return (
    <EmptyState
      title={query ? `No results for “${query}”` : 'No results'}
      headingLevel="h3"
      description={
        hasFilters
          ? 'Try a different word, widen the date range or clear the filters.'
          : 'Try a different word.'
      }
      action={
        hasFilters ? (
          <div className="actions">
            {hasDates && (
              <Button type="button" variant="outline" onClick={onWiden}>
                Widen the date range
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClear}>
              Clear filters
            </Button>
          </div>
        ) : undefined
      }
    />
  );
}
