// The extra history entry of the unsaved-changes guard (unsaved-changes.tsx).
//
// Whether the entry on top of the history is a sentinel. A page that leaves a form on purpose replaces that entry
// instead of adding one, so Back does not stop at the same page twice.
export const onSentinel = () =>
  (window.history.state as { unsavedGuard?: boolean } | null)?.unsavedGuard === true;
