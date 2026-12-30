// Local version of the data-table pattern (sort helpers). It stays because the shared table model has no text form of a sort for the address.

// The sort of a table. It lives in one string so it can sit in the URL: `title` is ascending, `-title` descending, '' is the source order.
export type Sort = { field: string; dir: 'asc' | 'desc' } | undefined;

export function parseSort(value: string, fields: readonly string[]): Sort {
  const desc = value.startsWith('-');
  const field = desc ? value.slice(1) : value;
  return fields.includes(field) ? { field, dir: desc ? 'desc' : 'asc' } : undefined;
}

export function formatSort(sort: Sort): string {
  return sort ? `${sort.dir === 'desc' ? '-' : ''}${sort.field}` : '';
}

// A click cycles one column: ascending, descending, back to the source order.
export function nextSort(current: Sort, field: string): Sort {
  if (current?.field !== field) return { field, dir: 'asc' };
  return current.dir === 'asc' ? { field, dir: 'desc' } : undefined;
}

type Key = string | number | null;

// A stable sort: rows with equal keys keep their source order. Empty keys (null) come last in both directions.
export function sortRows<T>(rows: T[], sort: Sort, keyOf: (row: T, field: string) => Key): T[] {
  if (!sort) return rows;
  const sign = sort.dir === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index, key: keyOf(row, sort.field) }))
    .sort((a, b) => {
      if (a.key === b.key) return a.index - b.index;
      if (a.key === null) return 1;
      if (b.key === null) return -1;
      const order =
        typeof a.key === 'number' && typeof b.key === 'number'
          ? a.key - b.key
          : String(a.key).localeCompare(String(b.key), undefined, { numeric: true });
      return order === 0 ? a.index - b.index : order * sign;
    })
    .map(({ row }) => row);
}
