import { useEffect } from 'react';
import { useInRouterContext, useNavigate } from 'react-router';

import { UnsavedChangesDialog } from './components/unsaved-changes/unsaved-changes-dialog';
import { useUnsavedChanges } from './components/unsaved-changes/use-unsaved-changes';
import { leaveGuards } from './leave-guards';

// Asks before leaving while `dirty`: closing or reloading the tab (the browser's own prompt), following a link inside the
// app and the browser's Back button. A navigation made by code is asked about only when it goes through `askToLeave`, as a
// result picked in the search dialog does (#806).
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  // Inside the app there is always a router; a screen rendered alone (a test, a story) has none and just follows the link.
  return useInRouterContext() ? (
    <RoutedGuard dirty={dirty} />
  ) : (
    <Guard dirty={dirty} navigate={(to) => window.location.assign(to)} />
  );
}

function RoutedGuard({ dirty }: { dirty: boolean }) {
  return <Guard dirty={dirty} navigate={useNavigate()} />;
}

function Guard({ dirty, navigate }: { dirty: boolean; navigate: (to: string) => unknown }) {
  const { guard, dialogProps } = useUnsavedChanges({ dirty, navigate });
  useEffect(() => {
    if (!dirty) return;
    leaveGuards.add(guard);
    return () => void leaveGuards.delete(guard);
  }, [dirty, guard]);
  return (
    <UnsavedChangesDialog
      {...dialogProps}
      title="Leave without saving?"
      keepLabel="Stay"
      discardLabel="Leave"
    />
  );
}
