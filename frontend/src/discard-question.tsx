import { useRef, useState } from 'react';

import { ConfirmDialog } from './components/ui/confirm-dialog';

// Asks before typed text is replaced (#767). `ask(dirty, action, focus)` runs the action at once when nothing is
// unsaved, and otherwise after "Discard". Put `question` on the page.
//
// `form` is the id of the field that Keep editing goes back to. `focus` is the id of what the action leads to; without
// it, focus goes back to the control that was pressed. The ids are looked up when the dialog has closed, because the
// action can replace the form.
export function useDiscardQuestion(form: string, description: string) {
  const [action, setAction] = useState<{ run: () => void; focus: string }>();
  const focusId = useRef('');
  const [returnFocus] = useState(() => ({
    get current() {
      return document.getElementById(focusId.current);
    },
  }));
  const ask = (dirty: boolean, run: () => void, focus = '') => {
    if (!dirty) return run();
    focusId.current = form;
    setAction({ run, focus });
  };
  const question = (
    <ConfirmDialog
      open={action !== undefined}
      onOpenChange={(open) => !open && setAction(undefined)}
      title="Discard your changes?"
      description={description}
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      returnFocusRef={returnFocus}
      onConfirm={() => {
        focusId.current = action?.focus ?? '';
        action?.run();
      }}
    />
  );
  return { ask, question };
}
