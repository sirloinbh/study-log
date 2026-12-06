import { CloseIcon, ConfirmIcon } from './lib/icons';
import { cn } from './lib/utils';

// The icon for a Goal achieved answer (#550): a check for achieved, a cross for not achieved. The
// words stay beside it, so color is never the only signal and the icon itself is hidden.
export function GoalIcon({ achieved, className }: { achieved: boolean; className?: string }) {
  const Icon = achieved ? ConfirmIcon : CloseIcon;
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', className)} />;
}

const choices = [
  { achieved: true, label: 'Achieved' },
  { achieved: false, label: 'Not achieved' },
] as const;

// Goal achieved as two visible buttons (#550) on native radio buttons, so arrow keys and screen
// readers work. A radio cannot be switched off by clicking it, so pressing the chosen button
// again clears the answer (None) by hand.
export function GoalPicker({
  value,
  onChange,
  disabled,
}: {
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset role="radiogroup" disabled={disabled} className="half grid gap-2">
      <legend className="mb-2 text-body-sm font-medium">Goal achieved</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map(({ achieved, label }) => (
          <label
            key={label}
            className="relative flex! min-h-11 cursor-pointer items-center gap-2! rounded-md border border-input bg-background px-4 font-normal transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary has-checked:font-medium has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50"
          >
            <input
              type="radio"
              name="study-log-goal-achieved"
              value={String(achieved)}
              checked={value === achieved}
              disabled={disabled}
              onChange={() => onChange(achieved)}
              onClick={() => {
                if (value === achieved) onChange(null);
              }}
              className="absolute inset-0 cursor-pointer appearance-none rounded-md outline-none disabled:cursor-not-allowed"
            />
            <GoalIcon achieved={achieved} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
