import { useQueryClient } from '@tanstack/react-query';

import { apiKey } from './lib/query';

// Every read that shows study logs: the lists and the search (`/api/study-logs`, with its date,
// recent and search keys under it) and the calendar months. A screen that saves or deletes a log
// invalidates these, so the other cards on the page read again without a counter prop (#579).
export const studyLogKeys = [apiKey('/api/study-logs'), apiKey('/api/study-logs/calendar')];

// One log, as the edit form reads it.
export const studyLogKey = (id: number | undefined) => apiKey('/api/study-logs', 'one', id);

// The figures made from study logs: the dashboard's and the summary of a retrospective period (#785). Their addresses
// carry the filters, so each is matched by how it starts.
const figures = ['/api/stats/', '/api/retrospectives/period'];

export function useRefreshStudyLogs() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of studyLogKeys) void client.invalidateQueries({ queryKey });
    void client.invalidateQueries({
      predicate: ({ queryKey: [path] }) =>
        typeof path === 'string' && figures.some((start) => path.startsWith(start)),
    });
  };
}
