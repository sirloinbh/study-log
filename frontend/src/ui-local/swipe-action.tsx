// Local version of the swipe-to-delete pattern. It stays because the shared SwipeToDelete reveals a Delete button; this swipe completes a review.
import { type ReactNode, useRef } from 'react';

const threshold = 80;

// A touch or pen drag to the left past the threshold runs `onSwipe`. The same action is always on a
// button too, so keyboard and mouse users do not need the gesture. Vertical scrolling is left alone.
export function SwipeAction({
  onSwipe,
  disabled,
  children,
}: {
  onSwipe: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return (
    <div
      className="swipe-action"
      onPointerDown={(event) => {
        if (disabled || event.pointerType === 'mouse') return;
        start.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const from = start.current;
        start.current = undefined;
        if (!from || disabled) return;
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (dx <= -threshold && Math.abs(dx) > Math.abs(dy) * 2) onSwipe();
      }}
      onPointerCancel={() => {
        start.current = undefined;
      }}
    >
      {children}
    </div>
  );
}
