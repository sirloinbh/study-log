// Local version of the stacked bar-chart pattern. It stays because the shared StackedBarChart pads every bar by 8px, so 30 days on a phone are drawn about 1px wide (sirloinbh/design-system#460).
import { useId } from 'react';

import { formatValue, niceMax, share } from '../components/chart/chart-data';
import { cn } from '../lib/utils';

export type StackedPoint = { label: string; first: number; second: number };

// Bars of two stacked parts from zero, with a legend. The drawn part is hidden from screen readers; a table with one
// column per part carries the same values, as the shared BarChart does for one series.
export function StackedBarChart({
  title,
  firstLabel,
  secondLabel,
  data,
}: {
  title: string;
  firstLabel: string;
  secondLabel: string;
  data: StackedPoint[];
}) {
  const captionId = useId();
  // With many bars only every few get a label, which may then run over its neighbours' empty places.
  const step = Math.ceil(data.length / 8);
  const top = niceMax(data.map((p) => p.first + p.second));
  return (
    <figure
      data-slot="stacked-bar-chart"
      aria-labelledby={captionId}
      className="m-0 flex min-w-0 flex-col gap-2"
    >
      <figcaption id={captionId} className="text-body-sm font-medium">
        {title}
      </figcaption>
      <div aria-hidden="true">
        <div className="flex h-44 items-end gap-1 border-b border-border">
          {data.map((point, i) => (
            <div
              key={`${point.label}-${i}`}
              className="flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${point.label}: ${formatValue(point.first)} ${firstLabel.toLowerCase()}, ${formatValue(point.second)} ${secondLabel.toLowerCase()}`}
            >
              <span className="truncate text-center text-meta text-muted-foreground">
                {formatValue(point.first + point.second)}
              </span>
              <div
                data-part="second"
                className="w-full rounded-t-sm bg-ring"
                style={{ height: `${share(point.second, top) * 85}%` }}
              />
              <div
                data-part="first"
                className="w-full bg-primary"
                style={{ height: `${share(point.first, top) * 85}%` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1">
          {data.map((point, i) => (
            <span
              key={`${point.label}-${i}`}
              className={cn(
                'min-w-0 flex-1 text-center text-meta text-muted-foreground',
                step === 1 ? 'truncate' : 'flex justify-center whitespace-nowrap',
              )}
            >
              {i % step === 0 ? point.label : ''}
            </span>
          ))}
        </div>
        <ul className="m-0 mt-2 flex list-none gap-4 p-0 text-body-sm text-muted-foreground">
          <li className="flex items-center gap-2">
            <span className="size-3 rounded-xs bg-primary" /> {firstLabel}
          </li>
          <li className="flex items-center gap-2">
            <span className="size-3 rounded-xs bg-ring" /> {secondLabel}
          </li>
        </ul>
      </div>
      <table data-slot="chart-table" className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Label</th>
            <th scope="col">{firstLabel}</th>
            <th scope="col">{secondLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((point, i) => (
            <tr key={`${point.label}-${i}`}>
              <th scope="row">{point.label}</th>
              <td>{formatValue(point.first)}</td>
              <td>{formatValue(point.second)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
