// The parts of the unsaved-changes guard (unsaved-changes.tsx) that pages without a form need too.
//
// Whether the entry on top of the history is a sentinel. A page that leaves a form on purpose replaces that entry
// instead of adding one, so Back does not stop at the same page twice.
export const onSentinel = () =>
  (window.history.state as { unsavedGuard?: boolean } | null)?.unsavedGuard === true;

// The guards on the page whose form has unsaved changes. The app shell sits above the forms, so it finds them here (#806).
export type Leave = () => void;
export const dirtyGuards = new Set<(leave: Leave) => void>();

// Runs a navigation made by code, such as a search result: asks first while a form has unsaved changes.
export function askToLeave(leave: Leave) {
  const ask = [...dirtyGuards].at(-1);
  if (ask) ask(leave);
  else leave();
}
