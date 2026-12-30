// Local version of the quick-date-chips pattern. It stays because the shared QuickDateChips has no Pick date chip and cannot be disabled.
import { Button } from '../components/ui/button';

// One-tap choices for the most common dates. "Pick date" hands control to the date field next to it.
export function QuickDateChips({
  value,
  today,
  yesterday,
  disabled,
  onChange,
  onPick,
}: {
  value: string;
  today: string;
  yesterday: string;
  disabled?: boolean | undefined;
  onChange: (date: string) => void;
  // Called when "Pick date" is pressed (for example to focus the date field).
  onPick: () => void;
}) {
  const chips = [
    { label: 'Today', date: today },
    { label: 'Yesterday', date: yesterday },
  ];
  const other = value !== today && value !== yesterday;
  return (
    <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <Button
          key={chip.label}
          type="button"
          size="sm"
          variant={value === chip.date ? 'default' : 'outline'}
          aria-pressed={value === chip.date}
          disabled={disabled}
          onClick={() => onChange(chip.date)}
        >
          {chip.label}
        </Button>
      ))}
      <Button
        type="button"
        size="sm"
        variant={other ? 'default' : 'outline'}
        aria-pressed={other}
        disabled={disabled}
        onClick={onPick}
      >
        Pick date
      </Button>
    </div>
  );
}
