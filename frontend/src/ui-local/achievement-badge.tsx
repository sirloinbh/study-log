// Local version of the achievement-badge pattern. It stays because the shared AchievementBadge is a card with an Earned or Locked state, not a small pill for one line.

// A small named badge for a reached goal. It is text, so it needs no extra alternative.
export function AchievementBadge({ label }: { label: string }) {
  return (
    <span
      data-slot="achievement-badge"
      className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-body-sm font-medium text-primary-foreground"
    >
      <span aria-hidden="true">★</span> {label}
    </span>
  );
}
