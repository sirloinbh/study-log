import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

import { onUnsavedEntry } from './components/unsaved-changes/use-unsaved-changes';
import { StudyHistory } from './study-history';
import { StudyLogs } from './study-logs';

// The two pages that share a log (#478). Editing a log on the History page opens the Study log page
// with `?edit=<id>`; saving or cancelling the edit goes back to History.
const historyPath = '/history';

export function StudyLogPage({ today }: { today: string }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const raw = params.get('edit');
  const editId = raw !== null && /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : undefined;
  return (
    <StudyLogs
      // A new key per edited log gives the form a clean start.
      key={editId ?? 'new'}
      today={today}
      editId={editId}
      onEditEnd={(saved) =>
        void navigate(historyPath, {
          replace: onUnsavedEntry(),
          ...(saved ? { state: { notice: saved } } : {}),
        })
      }
    />
  );
}

export function StudyHistoryPage({ today }: { today: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  // The notice is shown once: a reload of the page does not bring it back.
  useEffect(() => {
    if (notice) void navigate(location.pathname, { replace: true, state: null });
  }, [notice, location.pathname, navigate]);
  return (
    <StudyHistory today={today} notice={notice} onEdit={(id) => void navigate(`/?edit=${id}`)} />
  );
}
