import React from 'react';

import { LoadingRegion } from './components/load-state/load-state';
import { apiKey, useApiQuery } from './lib/query';
import { cn } from './lib/utils';
import { formatMinutes } from './study-logs-data';
import { AchievementBadge } from './ui-local/achievement-badge';
import { CompletionStamp } from './ui-local/completion-stamp';
import { Streak } from './ui-local/streak';

type Goal = {
  date: string;
  goalMinutes: number;
  studiedMinutes: number;
  achievementRate: number;
  streakDays: number;
  // The longest run of study days so far; older servers leave it out.
  bestStreakDays?: number;
  studiedToday: boolean;
};

const goalPath = '/api/stats/goal';

// Daily goal (#479): one fixed goal of 2 hours for every day, today's study against it, and the
// streak of study days. There is no goal form; the goal is the same on weekdays, weekends and holidays.
export function StudyGoal() {
  const query = useApiQuery<Goal>(apiKey(goalPath), goalPath, { staleTime: 0 });
  const goal = query.data;
  const percent = goal?.achievementRate ?? 0;
  return (
    <section className="card" aria-label="Daily goal">
      <h2>Daily goal</h2>
      {query.isError && !goal ? (
        <p role="alert" className="error">
          Could not load the daily goal: {query.error?.message}
        </p>
      ) : !goal ? (
        <LoadingRegion label="Loading the daily goal" shape="card" />
      ) : (
        <>
          <p className="status m-0">{goal.date}</p>
          <p className={cn('text-stat', 'm-0 mt-2')} data-goal-rate>
            {goal.achievementRate}%
          </p>
          <p className="status m-0 mb-2">
            {formatMinutes(goal.studiedMinutes)} of {formatMinutes(goal.goalMinutes)} today
          </p>
          <div
            role="progressbar"
            aria-label="Daily goal progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, percent)}
            className="h-2 overflow-hidden rounded-sm bg-muted"
          >
            <div className="h-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          {goal.achievementRate >= 100 && (
            <div className="mt-3 flex items-center gap-3" data-goal-reached>
              <CompletionStamp />
              <AchievementBadge label="Daily goal reached" />
            </div>
          )}
          <div className="mt-3">
            <Streak
              days={goal.streakDays}
              {...(goal.bestStreakDays === undefined ? {} : { best: goal.bestStreakDays })}
            />
          </div>
        </>
      )}
    </section>
  );
}

// The streak alone, for the top of the Study log page (#591). It shares the goal card's cached answer and
// stays out of the way: nothing shows while it loads or if it cannot be loaded.
export function StudyStreak() {
  const query = useApiQuery<Goal>(apiKey(goalPath), goalPath, { staleTime: 0 });
  const goal = query.data;
  if (!goal) return null;
  return (
    <div className="mb-3" data-study-streak>
      <Streak
        days={goal.streakDays}
        {...(goal.bestStreakDays === undefined ? {} : { best: goal.bestStreakDays })}
      />
    </div>
  );
}
