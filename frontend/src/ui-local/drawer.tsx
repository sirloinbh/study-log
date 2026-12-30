// Local version of the drawer pattern. It stays because the shared AdaptivePanel is modal on desktop; here the list stays usable behind the panel.
import type { ReactNode } from 'react';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../components/ui/sheet';
import { BottomSheet } from './bottom-sheet';
import { usePhone } from './use-phone';

// A detail panel. Below 768px it is the bottom sheet (modal, from `bottom-sheet`). From md up it is a panel from
// the right edge that leaves the list in view and usable behind it (not modal: no overlay, and the page's status
// messages stay readable). Escape, the close button and a tap outside close it in both.
export function DetailDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
}) {
  const phone = usePhone();
  if (phone) {
    return (
      <BottomSheet open={open} onOpenChange={onOpenChange} title={title} description={description}>
        <div className="coding-drawer-body px-4 pb-4">{children}</div>
      </BottomSheet>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <SheetContent
        side="right"
        className="overflow-y-auto sm:max-w-xl"
        // A question of the page (leave without saving?) takes the focus; that is not a tap outside (#810).
        onFocusOutside={(event) => {
          if ((event.target as Element | null)?.closest?.('[role=dialog]')) event.preventDefault();
        }}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className={description ? undefined : 'sr-only'}>
            {description ?? `Details of ${title}`}
          </SheetDescription>
        </SheetHeader>
        <div className="coding-drawer-body px-4 pb-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
