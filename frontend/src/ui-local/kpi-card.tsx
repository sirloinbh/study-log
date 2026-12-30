// Local fallback for the kpi-card pattern. Replace with the design-system version when sirloinbh/design-system#122 ships.
import type { ReactNode } from 'react';

import { cn } from '../lib/utils';
import { Sparkline } from './sparkline';

// A metric card: label, one big value, detail lines and an optional sparkline of recent values.
export function KpiCard({
  label,
  value,
  details = [],
  trend,
}: {
  label: string;
  value: ReactNode;
  details?: ReactNode[];
  trend?: number[];
}) {
  return (
    <article className="card" data-metric>
      <h2 className="m-0 mb-2 text-body-sm font-medium text-muted-foreground">{label}</h2>
      <p className={cn('text-stat', 'm-0 mb-2 whitespace-nowrap')} data-metric-value>
        {value}
      </p>
      {details.map((detail, i) => (
        <p key={i} className="status m-0 text-body-sm [word-break:keep-all]">
          {detail}
        </p>
      ))}
      {trend && <Sparkline values={trend} className="mt-2" />}
    </article>
  );
}
