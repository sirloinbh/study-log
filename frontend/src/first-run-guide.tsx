import { type ComponentType, type ReactNode, useEffect, useState } from 'react';

import { getSettings } from './lib/user-settings';

// The first-run guide (#1327): until a person has saved their settings, show what Study Log does, then the settings
// form. The server says `saved: false` for a user who has chosen nothing.
// "Skip for now" is remembered in this browser only, so the person is not asked on every visit; the owner's
// defaults stay in force. A failed load never blocks the app: the guide only shows on a clear `saved: false`.
export const SKIPPED_KEY = 'study-log:first-run-skipped';

type Screens = ComponentType<{ onSaved: () => void; onSkip: () => void }>;

function skipped(): boolean {
  try {
    return localStorage.getItem(SKIPPED_KEY) === '1';
  } catch {
    return false;
  }
}

export function FirstRunGuide({ children }: { children: ReactNode }) {
  const [Screens, setScreens] = useState<Screens | null>(null);
  useEffect(() => {
    let live = true;
    // The screens are their own chunk, loaded only for a person who needs them: nearly every visit has saved settings.
    async function check() {
      const { saved } = await getSettings();
      if (saved || skipped()) return;
      const { FirstRunScreens } = await import('./first-run-screens');
      if (live) setScreens(() => FirstRunScreens);
    }
    // Without an answer or without the chunk the app stays open; the guide may show on the next visit.
    check().catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // While the first answer is on its way the app shows as usual: most people have saved their settings, so they
  // never see a blank screen, and a new person sees the guide as soon as the server says `saved: false`.
  if (!Screens) return children;
  return (
    <Screens
      onSaved={() => setScreens(null)}
      onSkip={() => {
        try {
          localStorage.setItem(SKIPPED_KEY, '1');
        } catch {
          // The guide may show again next visit.
        }
        setScreens(null);
      }}
    />
  );
}
