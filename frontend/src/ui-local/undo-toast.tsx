// Local version of the undo pattern. It stays because the shared toastWithUndo closes on its own timer and has no place for the shortcut hint.
import { Button } from '../components/ui/button';

// A message with an Undo button. It stays until the caller removes it, and is announced politely.
export function UndoToast({
  message,
  hint,
  onUndo,
}: {
  message: string;
  // The keyboard shortcut that does the same as the button, shown beside it.
  hint?: string;
  onUndo: () => void;
}) {
  return (
    <div className="undo-toast" role="status">
      <span>{message}</span>
      {hint && <span className="undo-toast-hint">{hint}</span>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-keyshortcuts={hint ? 'Control+Z Meta+Z' : undefined}
        onClick={onUndo}
      >
        Undo
      </Button>
    </div>
  );
}
