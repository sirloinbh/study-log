// The guards on the page whose form has unsaved changes (unsaved-changes-guard.tsx). The app shell sits above the forms, so
// it finds them here (#806).
type Leave = () => void;
export const leaveGuards = new Set<(leave: Leave) => void>();

// Runs a navigation made by code, such as a search result: asks first while a form has unsaved changes.
export function askToLeave(leave: Leave) {
  const ask = [...leaveGuards].at(-1);
  if (ask) ask(leave);
  else leave();
}
