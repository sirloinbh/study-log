import React from 'react';

import { ChartBoundary, StackedBarChart } from './components/chart/chart';
import { Button } from './components/ui/button';
import { busiestFinished, finishedBars, finishedLabel, type FinishedStats } from './finished-stats';
import {
  type ChartUnit,
  chartUnitLabels,
  chartUnits,
  defaultChartUnit,
  type StatPeriod,
} from './study-stats';

// Chapters and sections finished over the picked period as stacked bars by day, week or month
// (#481). The unit starts at what suits the period; the units picked per period are kept by the
// dashboard, which stays mounted while another period loads. A sentence names the busiest bar for
// those who cannot see the chart.
export function FinishedChart({
  stats,
  picked,
  onPick,
}: {
  stats: FinishedStats;
  picked: Partial<Record<StatPeriod, ChartUnit>>;
  onPick: (period: StatPeriod, unit: ChartUnit) => void;
}) {
  const unit = picked[stats.period] ?? defaultChartUnit[stats.period];
  const bars = finishedBars(stats, unit);
  const busiest = busiestFinished(bars);
  const points = bars.map((bar) => ({ label: bar.label, value: bar.total }));
  const [noun, topic] = {
    day: ['days', 'day'],
    week: ['weeks', 'week'],
    month: ['months', 'month'],
  }[unit];

  return (
    <section className="card grid min-w-0 gap-3" aria-labelledby="finished-chart-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="finished-chart-heading" className="m-0">
          Finished trend
        </h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chart unit">
          {chartUnits.map((key) => (
            <Button
              key={key}
              type="button"
              variant={key === unit ? 'default' : 'outline'}
              aria-pressed={key === unit}
              onClick={() => onPick(stats.period, key)}
            >
              {chartUnitLabels[key]}
            </Button>
          ))}
        </div>
      </div>
      {!busiest ? (
        <p className="status">No chapters or sections were finished in this period</p>
      ) : (
        <>
          <p className="status">
            Most finished in a {topic} of {bars.length} {bars.length === 1 ? topic : noun}:{' '}
            {busiest.label} ({finishedLabel(busiest)}).
          </p>
          <ChartBoundary title="Finished per bar" data={points} valueLabel="Chapters and sections">
            <StackedBarChart
              title="Finished per bar"
              className="min-w-0"
              series={[
                {
                  name: 'Chapters',
                  data: bars.map((b) => ({ label: b.label, value: b.chapters })),
                },
                {
                  name: 'Sections',
                  data: bars.map((b) => ({ label: b.label, value: b.sections })),
                },
              ]}
            />
          </ChartBoundary>
        </>
      )}
    </section>
  );
}
