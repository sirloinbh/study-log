import { type FormEvent, useState } from 'react';

import { WelcomeScreen } from './components/onboarding/welcome-screen';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import {
  saveSettings,
  suggestSettings,
  type UserSettings,
  type WeightUnit,
} from './lib/user-settings';

// The two screens of the first-run guide (#1327): what Study Log does, then the settings form with the browser's time
// zone filled in. first-run-guide.tsx loads this file only for a person without saved settings.
export function FirstRunScreens({ onSaved, onSkip }: { onSaved: () => void; onSkip: () => void }) {
  const [started, setStarted] = useState(false);
  if (started) return <SettingsForm onSaved={onSaved} />;
  return (
    <WelcomeScreen
      title="Welcome to Study Log"
      description="Record what you study and for how long, and look back on your progress."
      highlights={[
        'Log each study session with a textbook and a topic',
        'Review what you studied on a schedule',
        'See your week and your last 12 weeks',
      ]}
      onStart={() => setStarted(true)}
      onSkip={onSkip}
    />
  );
}

function SettingsForm({ onSaved }: { onSaved: () => void }) {
  const [values, setValues] = useState<UserSettings>(() => suggestSettings());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveSettings({ ...values, currency: values.currency.trim().toUpperCase() });
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The settings could not be saved.');
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="mx-auto flex max-w-md flex-col gap-4 py-8"
    >
      <h1 className="text-title font-semibold">Your settings</h1>
      <div className="flex flex-col gap-1">
        <Label htmlFor="settings-time-zone">Time zone</Label>
        <Input
          id="settings-time-zone"
          value={values.timeZone}
          onChange={(event) => setValues({ ...values, timeZone: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="settings-weight-unit">Weight unit</Label>
        <NativeSelect
          id="settings-weight-unit"
          value={values.weightUnit}
          onChange={(event) =>
            setValues({ ...values, weightUnit: event.target.value as WeightUnit })
          }
        >
          <option value="kg">kg</option>
          <option value="lb">lb</option>
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="settings-currency">Currency</Label>
        <Input
          id="settings-currency"
          value={values.currency}
          maxLength={3}
          onChange={(event) => setValues({ ...values, currency: event.target.value })}
        />
      </div>
      {error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        Save and continue
      </Button>
    </form>
  );
}
