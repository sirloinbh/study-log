import { z } from 'zod/v4';

import { glossaryKinds } from './glossary.js';

// What the glossary routes send (#722; the operation table in openapi.ts describes them, and the API tests check them).
const kind = z.enum(glossaryKinds);
const time = z.string().describe('YYYY-MM-DD HH:MM, Asia/Seoul');

const option = z.object({ id: z.int(), kind, title: z.string() });

const entrySchema = z.object({
  id: z.int(),
  kind,
  title: z.string(),
  description: z.string().describe('Markdown; fenced code blocks are shown as code boxes'),
  date: z.iso.date().describe('The day the entry was recorded'),
  textbookId: z.int().nullable(),
  textbookTitle: z.string().nullable(),
  location: z.string().describe('Chapter or page in the textbook; empty for a term'),
  related: z.array(option).describe('Related entries, by title'),
  createdAt: time,
  updatedAt: time,
});

export const glossaryEntryResponse = z.object({ entry: entrySchema });
export const glossaryListResponse = z.object({
  entries: z.array(entrySchema),
  total: z.int().describe('Entries that match, before the limit'),
});
export const glossaryOptionsResponse = z.object({ options: z.array(option) });
