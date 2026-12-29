import { useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router';

// #786: a top bar search result names its record in the address (backend/src/content-search.ts). The page of that
// record reads it here, selects the record and brings it into view.

/** The parameters of the address, and the key of the navigation that brought them. */
export function useSearchTarget() {
  const { search, key } = useLocation();
  return useMemo(() => ({ params: new URLSearchParams(search), key }), [search, key]);
}

/** A record id from the address, or undefined when it is missing or not an id. */
export function idParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  return raw !== null && /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : undefined;
}

/** Runs `apply` once per navigation, also when the page was already open. */
export function useArrival<T extends { key: string }>(
  target: T | undefined,
  apply: (target: T) => void,
) {
  const arrived = useRef<string>(undefined);
  useEffect(() => {
    if (!target || arrived.current === target.key) return;
    arrived.current = target.key;
    apply(target);
  });
}

/** Brings an element into view and focuses it, once per navigation, as soon as it is on the page. */
export function useReveal(elementId: string | undefined, key: string | undefined) {
  const revealed = useRef<string>(undefined);
  useEffect(() => {
    if (elementId === undefined || key === undefined || revealed.current === key) return;
    const element = document.getElementById(elementId);
    if (!element) return;
    revealed.current = key;
    element.scrollIntoView?.({ block: 'center' });
    element.focus({ preventScroll: true });
  });
}
