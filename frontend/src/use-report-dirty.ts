import { useEffect, useRef, useState } from 'react';

/** The id of a field with unsaved text, or false when nothing is unsaved. */
export type UnsavedField = string | false;

// Tells the parent whether this part holds unsaved text, and that it does not once it leaves the page (#766).
export function useReportDirty<T extends boolean | string>(
  dirty: T,
  report: (dirty: NoInfer<T> | false) => void,
) {
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });
  useEffect(() => {
    latest.current(dirty);
  }, [dirty]);
  useEffect(() => () => latest.current(false), []);
}

// The unsaved fields of a list, by the id of the row each one belongs to: the first of them, and how a row reports (#808).
export function useUnsavedRows() {
  const [rows, setRows] = useState<Record<number, UnsavedField>>({});
  const report = (id: number, field: UnsavedField) =>
    setRows((current) => ({ ...current, [id]: field }));
  const unsaved: UnsavedField = Object.values(rows).find((field) => field !== false) ?? false;
  return { unsaved, report };
}
