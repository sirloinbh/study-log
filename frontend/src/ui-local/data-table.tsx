// Local version of the data-table pattern. It stays because the shared DataTable does not offer its sortable header alone, and this table draws its own rows.
import { Button } from '../components/ui/button';
import { nextSort, type Sort } from './data-table-sort';

// A sortable column header: a button inside the `th`, with `aria-sort` for screen readers.
export function SortableHead({
  field,
  label,
  sort,
  onSort,
}: {
  field: string;
  label: string;
  sort: Sort;
  onSort: (next: Sort) => void;
}) {
  const active = sort?.field === field ? sort.dir : undefined;
  return (
    <th
      scope="col"
      aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}
    >
      <Button
        type="button"
        variant="ghost"
        className="data-table-sort"
        onClick={() => onSort(nextSort(sort, field))}
      >
        {label}
        <span aria-hidden>{active === 'asc' ? ' ▲' : active === 'desc' ? ' ▼' : ''}</span>
      </Button>
    </th>
  );
}
