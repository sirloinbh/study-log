// Local version of the sticky-action-bar pattern. It stays because there is no shared version of this pattern.
import type { ReactNode } from 'react';

import { cn } from '../lib/utils';

// Keeps a form's buttons in view at the bottom of the screen while the form is longer than the screen.
// On the phone it sits above the bottom tab bar (3.5rem plus the safe-area inset, see mobile-nav.tsx);
// from md there is no tab bar, so it rests on the safe-area inset alone.
export function StickyActionBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-[var(--z-sticky)] -mx-1 flex flex-wrap gap-2 border-t bg-background px-1 py-3 md:bottom-0 md:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
        className,
      )}
    >
      {children}
    </div>
  );
}
