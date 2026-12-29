// Local version of the date-picker pattern. It stays because it joins the app's date field with the local quick-date chips.
import { useId } from 'react';

import { addDays } from '../components/period-nav/periods';
import { serviceDate } from '../date';
import { DateInput } from '../picker-fields';
import { QuickDateChips } from './quick-date-chips';

// The kit's date field (a text field plus a calendar popover) with Today / Yesterday / Pick date above it.
export function DatePickerWithChips({
  text,
  id,
  value,
  disabled,
  onChange,
}: {
  text: string;
  id?: string;
  value: string;
  disabled?: boolean;
  onChange: (date: string) => void;
}) {
  const generated = useId();
  const fieldId = id ?? generated;
  const today = serviceDate();
  return (
    <div className="picker-date grid content-start gap-2">
      <QuickDateChips
        value={value}
        today={today}
        yesterday={addDays(today, -1)}
        disabled={disabled}
        onChange={onChange}
        onPick={() => document.getElementById(fieldId)?.focus()}
      />
      <DateInput
        text={text}
        id={fieldId}
        required
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
