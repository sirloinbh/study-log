import { apiKey } from './lib/query';

// The contents tree of one textbook. Every screen reads it under this key, so a change on the Textbooks page also
// reaches the chapter lists of the study log and schedule forms (#785).
export const contentsPath = (textbookId: number | string | null) =>
  `/api/textbooks/${textbookId}/contents`;
export const contentsKey = (textbookId: number | string | null) => apiKey(contentsPath(textbookId));
