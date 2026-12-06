// Reads of a value that the surrounding code knows exists (the row an INSERT ... RETURNING or an
// aggregate query just produced). Under noUncheckedIndexedAccess an array read can be undefined,
// so a missing value fails with a clear error instead of a later TypeError.
export function firstRow<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('The query returned no row');
  return row;
}
