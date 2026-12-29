import { useEffect, useRef } from 'react';

// Tells the parent whether this part holds unsaved text, and that it does not once it leaves the page (#766).
export function useReportDirty(dirty: boolean, report: (dirty: boolean) => void) {
  const latest = useRef(report);
  useEffect(() => {
    latest.current = report;
  });
  useEffect(() => {
    latest.current(dirty);
  }, [dirty]);
  useEffect(() => () => latest.current(false), []);
}
