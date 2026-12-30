// Local version of the grouped-list pattern. It stays because the shared GroupedList sticks its headings at the top edge, under the app header.
import type { ReactNode } from 'react';

export type ListGroup<T> = { key: string; label: string; items: T[] };

// Sections with a sticky header (label and count), each holding its own list. Empty groups are left out.
export function GroupedList<T>({
  groups,
  itemKey,
  renderItem,
  itemProps,
}: {
  groups: ListGroup<T>[];
  itemKey: (item: T) => string | number;
  renderItem: (item: T) => ReactNode;
  itemProps?: (item: T) => Record<string, string | number | undefined>;
}) {
  return (
    <>
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <section key={group.key} className="grouped-list" aria-label={group.label}>
            <h3 className="grouped-list-head">
              {group.label}
              <span className="badge">{group.items.length}</span>
            </h3>
            <ul className="log-list">
              {group.items.map((item) => (
                <li key={itemKey(item)} {...itemProps?.(item)}>
                  {renderItem(item)}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}
