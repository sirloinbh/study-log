import React from 'react';

import { BarChart, ChartBoundary } from './components/chart/chart';
import { BulletChart } from './components/chart/goal-chart';
import { LoadingRegion } from './components/load-state/load-state';
import { apiKey, useApiQuery } from './lib/query';
import { cn } from './lib/utils';
import { periodLabels, reviewBars, type ReviewStats, type StatPeriod } from './study-stats';

// The share of scheduled reviews that should be done; the bullet chart marks it as the target.
export const reviewTarget = 80;

// How well reviews were kept in the picked period (#52), from GET /api/stats/reviews (#46): the
// completion rate as a headline, and the scheduled, completed and late rounds as bars. A sentence
// gives the same numbers to those who cannot see the chart.
export function ReviewRateChart({ period }: { period: StatPeriod }) {
  // One cached answer per period, so a slow answer for another period never replaces or hides this one's.
  const query = useApiQuery<ReviewStats>(
    apiKey('/api/stats/reviews', period),
    `/api/stats/reviews?period=${period}`,
  );
  const stats = query.data;
  const error = query.error?.message;
  const bars = stats
    ? reviewBars(stats).map((bar) => ({ label: bar.label, value: bar.count }))
    : [];

  return (
    <section className="card grid min-w-0 gap-3" aria-labelledby="review-chart-heading">
      <h2 id="review-chart-heading">Review completion rate</h2>
      {error ? (
        <p role="alert" className="error">
          Could not load the review stats: {error}
        </p>
      ) : !stats ? (
        <LoadingRegion label="Loading the review stats" shape="card" />
      ) : stats.completionRate === null ? (
        <p className="status">No reviews were scheduled for {periodLabels[period].toLowerCase()}</p>
      ) : (
        <>
          <p className={cn('text-stat', 'm-0 mb-2 whitespace-nowrap')} data-metric-value>
            {stats.completionRate}%
          </p>
          <p className="status">
            {periodLabels[period]}: {stats.completed} of {stats.scheduled} scheduled reviews
            completed, {stats.delayed} delayed.
          </p>
          <BulletChart
            label="Completion against target"
            value={stats.completionRate}
            target={reviewTarget}
            max={100}
            valueText={`${stats.completionRate}%, target ${reviewTarget}%`}
          />
          <ChartBoundary title="Reviews by state" data={bars} valueLabel="Reviews">
            <BarChart title="Reviews by state" valueLabel="Reviews" data={bars} />
          </ChartBoundary>
        </>
      )}
    </section>
  );
}
