// The glossary API (#722): terms, and notes taken from a textbook.
export type GlossaryKind = 'term' | 'textbook';
export type GlossaryOption = { id: number; kind: GlossaryKind; title: string };
export type GlossaryEntry = {
  id: number;
  kind: GlossaryKind;
  title: string;
  description: string;
  date: string;
  textbookId: number | null;
  textbookTitle: string | null;
  location: string;
  related: GlossaryOption[];
  createdAt: string;
  updatedAt: string;
};
export type GlossarySort = 'newest' | 'oldest' | 'title' | 'updated';

export type GlossaryForm = {
  title: string;
  description: string;
  date: string;
  textbookId: string;
  location: string;
  relatedIds: number[];
};

export const glossaryLimits = {
  title: 200,
  description: 50000,
  location: 200,
  query: 100,
} as const;

export const sortOptions: { value: GlossarySort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title', label: 'By title' },
  { value: 'updated', label: 'Recently updated' },
];

export const emptyGlossaryForm = (date: string): GlossaryForm => ({
  title: '',
  description: '',
  date,
  textbookId: '',
  location: '',
  relatedIds: [],
});

export const formOf = (entry: GlossaryEntry): GlossaryForm => ({
  title: entry.title,
  description: entry.description,
  date: entry.date,
  textbookId: entry.textbookId === null ? '' : String(entry.textbookId),
  location: entry.location,
  relatedIds: entry.related.map((option) => option.id),
});

/** The request body. A term never carries a textbook or a location. */
export function bodyOf(kind: GlossaryKind, form: GlossaryForm) {
  return {
    kind,
    title: form.title.trim(),
    description: form.description,
    date: form.date,
    textbookId: kind === 'textbook' && form.textbookId ? Number(form.textbookId) : null,
    location: kind === 'textbook' ? form.location.trim() : '',
    relatedIds: form.relatedIds,
  };
}

export type GlossaryFilters = {
  kind: GlossaryKind;
  q: string;
  textbookId: string;
  from: string;
  to: string;
  sort: GlossarySort;
};

export type GlossaryPage = { entries: GlossaryEntry[]; total: number };

/** The list path with only the filters that are set. The next page starts at `offset`. */
export function listPath(filters: GlossaryFilters, offset = 0) {
  const params = new URLSearchParams({ kind: filters.kind, sort: filters.sort });
  const q = filters.q.trim();
  if (q) params.set('q', q);
  if (filters.kind === 'textbook' && filters.textbookId)
    params.set('textbookId', filters.textbookId);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (offset > 0) params.set('offset', String(offset));
  return `/api/glossary?${params.toString()}`;
}

// The label a related entry has in the picker. Entries with the same title and kind get their id.
export function optionLabels(options: GlossaryOption[]) {
  const base = (option: GlossaryOption) =>
    `${option.title} (${option.kind === 'term' ? 'term' : 'textbook note'})`;
  const counts = new Map<string, number>();
  for (const option of options) counts.set(base(option), (counts.get(base(option)) ?? 0) + 1);
  return options.map((option) => ({
    id: option.id,
    label: (counts.get(base(option)) ?? 0) > 1 ? `${base(option)} #${option.id}` : base(option),
  }));
}
