import { Button } from './components/ui/button';
import { DeleteConfirm } from './delete-confirm';
import { GoalIcon } from './goal-picker';
import { Memo } from './memo';
import {
  formatMinutes,
  reflectionLabel,
  statusLabels,
  studiedLabel,
  type StudyLog,
} from './study-logs-data';
import { UnderstandingBar } from './understanding-picker';

// Edit and Delete of one study log, wherever it is listed (#774). `deleteId` is the id of the Delete button, which gets
// the focus back after a cancel; the same log can be on the page more than once, so each list has its own.
export type StudyLogActionsProps = {
  log: StudyLog;
  deleteId: string;
  confirming: boolean;
  busy: boolean;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => Promise<unknown>;
};

const describe = (log: StudyLog) => `${log.studyDate} ${log.startTime}–${log.endTime}`;

// Delete asks for confirmation first. The parent does the work.
export function StudyLogActions({
  log,
  deleteId,
  confirming,
  busy,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: StudyLogActionsProps) {
  return (
    <div className="log-actions">
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        aria-label={`Edit log: ${describe(log)}`}
        onClick={onEdit}
      >
        Edit
      </Button>
      <Button
        type="button"
        id={deleteId}
        variant="outline"
        disabled={busy}
        aria-label={`Delete log: ${describe(log)}`}
        onClick={onAskDelete}
      >
        Delete
      </Button>
      <DeleteConfirm
        open={confirming}
        title="Delete this study log?"
        description={describe(log)}
        onConfirm={onDelete}
        onCancel={onCancelDelete}
      />
    </div>
  );
}

// One row of the recent logs: what was studied and how it went, with edit and delete.
export function StudyLogItem(props: StudyLogActionsProps) {
  const { log } = props;
  return (
    <li>
      <div className="log-head">
        <span className="log-date">{log.studyDate}</span>
        <span>
          {log.startTime}–{log.endTime}
        </span>
        <strong>{formatMinutes(log.durationMinutes)}</strong>
        <span className={`badge ${log.status}`}>{statusLabels[log.status]}</span>
        {log.studyType === 'review' && <span className="badge">Review</span>}
      </div>
      {log.textbookTitle !== null && <p className="log-studied">{studiedLabel(log)}</p>}
      {reflectionLabel(log) && (
        <p className="log-studied flex flex-wrap items-center gap-x-2">
          {log.understanding !== null && (
            <span className="inline-flex items-center gap-2">
              <UnderstandingBar level={log.understanding} />
              Understanding {log.understanding}/5
            </span>
          )}
          {log.understanding !== null && log.goalAchieved !== null && (
            <span aria-hidden="true">{' · '}</span>
          )}
          {log.goalAchieved !== null && (
            <span className="inline-flex items-center gap-1">
              <GoalIcon achieved={log.goalAchieved} />
              {log.goalAchieved ? 'Goal achieved' : 'Goal not achieved'}
            </span>
          )}
        </p>
      )}
      {log.memo && <Memo text={log.memo} clamp />}
      <StudyLogActions {...props} />
    </li>
  );
}
