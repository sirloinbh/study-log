// Local version of the unsaved-changes pattern. It stays because the shared useUnsavedChanges does not catch in-app links or the browser's Back button (sirloinbh/design-system#460).
import { useEffect, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router';

import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { dirtyGuards, type Leave, onSentinel } from './unsaved-sentinel';

// Asks before leaving while `dirty`: closing or reloading the tab (the browser's own prompt), following a link inside the
// app (a dialog) and the browser's Back button (a dialog). The app uses a plain BrowserRouter, which cannot block a
// navigation, so links are caught on click, and Back is caught by keeping one extra history entry (a sentinel) on top of
// the page while the form is dirty: Back removes the sentinel and lands on the same page, where the dialog opens.
//
// A navigation made by code is caught only when it goes through `askToLeave`, as a result picked in the search dialog
// does (#806).
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  // Inside the app there is always a router; a screen rendered alone (a test, a story) has none and just follows the link.
  return useInRouterContext() ? (
    <RoutedGuard dirty={dirty} />
  ) : (
    <Guard dirty={dirty} go={(to) => window.location.assign(to)} />
  );
}

function RoutedGuard({ dirty }: { dirty: boolean }) {
  const navigate = useNavigate();
  return <Guard dirty={dirty} go={(to) => void navigate(to, { replace: true })} />;
}

function Guard({ dirty, go }: { dirty: boolean; go: (to: string) => void }) {
  // What the dialog is about: a link to follow, a navigation that waits, or the Back button that was pressed.
  const [target, setTarget] = useState<{ to: string } | { leave: Leave } | 'back'>();
  const opener = useRef<HTMLElement | null>(null);
  // Whether the sentinel entry is on top of the history, and whether the page is being left on purpose.
  const sentinel = useRef(false);
  // The address of that entry, to tell a hash link (same page, another hash) from a press of Back.
  const sentinelUrl = useRef('');
  const leaving = useRef(false);
  // A sentinel is being taken off; the browser does that a moment after `history.back()` returns.
  const removing = useRef(false);
  const pushSentinel = () => {
    window.history.pushState(
      { ...(window.history.state as object | null), unsavedGuard: true },
      '',
    );
    sentinel.current = true;
    sentinelUrl.current = window.location.href;
  };

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    // Back can land on a sentinel that a navigation left in the history. It is an ordinary entry now: without this, the
    // next press of Back would look like that old sentinel being removed, and would not ask.
    if (onSentinel() && !removing.current)
      window.history.replaceState(
        { ...(window.history.state as object | null), unsavedGuard: false },
        '',
      );
    pushSentinel();
    const onPop = () => {
      if (!sentinel.current) return;
      // Still on a sentinel entry (an older one being removed): not a press of Back from this page.
      if (onSentinel()) {
        sentinelUrl.current = window.location.href;
        return;
      }
      // A hash link adds an entry of its own and is reported like Back: that entry becomes the sentinel (#763).
      const url = window.location.href;
      if (url !== sentinelUrl.current && url.split('#')[0] === sentinelUrl.current.split('#')[0]) {
        window.history.replaceState(
          { ...(window.history.state as object | null), unsavedGuard: true },
          '',
        );
        sentinelUrl.current = url;
        return;
      }
      sentinel.current = false;
      setTarget('back');
    };
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== '_self') return;
      if (link.origin !== window.location.origin || link.hasAttribute('download')) return;
      const to = link.pathname + link.search + link.hash;
      // A link to the page being edited (the skip link, the same address) leaves nothing behind. The search part counts:
      // `/?edit=7` and `/` are different forms.
      if (link.pathname + link.search === window.location.pathname + window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      opener.current = link;
      setTarget({ to });
    };
    const ask = (leave: Leave) => {
      opener.current = document.activeElement as HTMLElement | null;
      setTarget({ leave });
    };
    dirtyGuards.add(ask);
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      dirtyGuards.delete(ask);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', onClick, true);
      // The form is clean again (saved): take the sentinel off, so Back needs one press. When the page has already gone
      // somewhere else, the sentinel is no longer on top and going back would undo that navigation (#763).
      if (sentinel.current && !leaving.current && onSentinel()) {
        removing.current = true;
        window.addEventListener('popstate', () => (removing.current = false), { once: true });
        window.history.back();
      }
      sentinel.current = false;
    };
    // `pushSentinel` only touches refs and the history.
  }, [dirty]);

  return (
    <ConfirmDialog
      open={target !== undefined}
      onOpenChange={(open) => {
        if (open) return;
        // Stay after Back: put the sentinel back on top.
        if (target === 'back' && !leaving.current) pushSentinel();
        setTarget(undefined);
      }}
      title="Leave without saving?"
      description="What you typed on this page is not saved yet."
      confirmLabel="Leave"
      cancelLabel="Stay"
      returnFocusRef={opener}
      onConfirm={() => {
        if (target && target !== 'back' && 'leave' in target) {
          // It adds its own entry on top of the sentinel, so the clean-up has nothing to take off.
          target.leave();
          setTarget(undefined);
          return;
        }
        leaving.current = true;
        // Back: the sentinel is already gone, so one more step goes to the page before. A link replaces the sentinel.
        if (target === 'back') window.history.back();
        else if (target) go(target.to);
        setTarget(undefined);
      }}
    />
  );
}
