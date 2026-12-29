import { useCallback, useEffect, useRef } from 'react';

import { clearDraft, writeDraft } from './draft-storage';

const pauseMs = 500;

/**
 * Keeps `value` as the draft `name` in this browser (#776): it is written after a pause in the typing, and at once when
 * the page is hidden, closed or left. `undefined` clears the draft at once. While `active` is false the stored draft
 * stays as it is.
 */
export function useStoredDraft(name: string, value: unknown, active: boolean) {
  // The value not written yet.
  const waiting = useRef<unknown>(undefined);
  const flush = useCallback(() => {
    if (waiting.current === undefined) return;
    writeDraft(name, waiting.current);
    waiting.current = undefined;
  }, [name]);

  useEffect(() => {
    if (!active) return flush();
    if (value === undefined) {
      waiting.current = undefined;
      clearDraft(name);
      return;
    }
    waiting.current = value;
    const timer = setTimeout(flush, pauseMs);
    return () => clearTimeout(timer);
  }, [name, value, active, flush]);

  useEffect(() => {
    // A phone can end a hidden page without a pagehide event.
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, [flush]);
}
