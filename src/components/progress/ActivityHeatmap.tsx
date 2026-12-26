import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { DayActivity } from '../../lib/progress';

export interface ActivityHeatmapProps {
  /** Map of local date keys ('YYYY-MM-DD') to DayActivity objects. */
  days: Record<string, DayActivity>;
  /** Number of rolling weeks to display (default: 26). */
  weeks?: number;
  className?: string;
}
interface DayCell {
  key: string;
  date: Date;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

const WEEKDAY_LABELS: Record<number, string> = {
  0: 'MON',
  2: 'WED',
  4: 'FRI',
};

/** Calibrated Press Proof vermilion ink ramp — works on both Night (#F2461E) and Paper (#C9340F). */
const LEVEL_STYLE: Record<0 | 1 | 2 | 3 | 4, React.CSSProperties> = {
  0: { backgroundColor: 'rgb(var(--panel-elevated) / 0.58)' },
  1: { backgroundColor: 'rgb(var(--accent) / 0.24)' },
  2: { backgroundColor: 'rgb(var(--accent) / 0.48)' },
  3: { backgroundColor: 'rgb(var(--accent) / 0.74)' },
  4: { backgroundColor: 'rgb(var(--accent) / 1)' },
};

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Monday-indexed weekday: Mon = 0 ... Sun = 6. */
function isoWeekday(d: Date): number {
  return (d.getDay() + 6) % 7;
}

function levelFor(count: number, peak: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (peak <= 1) return 4;
  const ratio = count / peak;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function formatLongDate(d: Date): string {
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function ActivityHeatmap({
  days,
  weeks = 26,
  className = '',
}: ActivityHeatmapProps) {
  const data = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [key, activity] of Object.entries(days ?? {})) {
      map[key] = activity.lessons ?? 0;
    }
    return map;
  }, [days]);
  const reduceMotion = useReducedMotion();

  const today = useMemo(() => startOfDay(new Date()), []);
  const todayKey = useMemo(() => toDateKey(today), [today]);

  const { columns, monthLabels, totalActions, peak, activeWeeks } = useMemo(() => {
    const startOfCurrentWeek = new Date(today);
    startOfCurrentWeek.setDate(today.getDate() - isoWeekday(today));

    const firstDay = new Date(startOfCurrentWeek);
    firstDay.setDate(startOfCurrentWeek.getDate() - (weeks - 1) * 7);

    // First pass: collect raw dates & peak for calibrated vermilion scaling.
    let maxCount = 0;
    let sum = 0;
    const rawCols: { key: string; date: Date; count: number; isToday: boolean; isFuture: boolean }[][] = [];

    for (let w = 0; w < weeks; w++) {
      const col: { key: string; date: Date; count: number; isToday: boolean; isFuture: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const cellDate = new Date(firstDay);
        cellDate.setDate(firstDay.getDate() + w * 7 + d);
        const key = toDateKey(cellDate);
        const isFuture = cellDate.getTime() > today.getTime();
        const count = isFuture ? 0 : Math.max(0, data[key] ?? 0);
        if (count > maxCount) maxCount = count;
        sum += count;
        col.push({
          key,
          date: cellDate,
          count,
          isToday: key === todayKey,
          isFuture,
        });
      }
      rawCols.push(col);
    }

    // Second pass: map intensity levels & active week count.
    let wksActive = 0;
    const builtCols: DayCell[][] = rawCols.map((col) => {
      let weekHasActivity = false;
      const mapped = col.map((cell) => {
        if (cell.count > 0) weekHasActivity = true;
        return {
          ...cell,
          level: levelFor(cell.count, maxCount),
        };
      });
      if (weekHasActivity) wksActive += 1;
      return mapped;
    });

    // Month labels: drop leading partial month when next month starts within 2 cols.
    const labels: { col: number; text: string }[] = [];
    builtCols.forEach((col, colIndex) => {
      const firstOfMonth = col.find((c) => c.date.getDate() === 1);
      const anchor = firstOfMonth ?? (colIndex === 0 ? col[0] : undefined);
      if (!anchor) return;

      const text = anchor.date
        .toLocaleString('en-US', { month: 'short' })
        .toUpperCase();
      const prev = labels[labels.length - 1];

      if (prev && colIndex - prev.col < 3) {
        if (prev.col === 0) {
          labels.pop();
        } else {
          return;
        }
      }
      labels.push({ col: colIndex, text });
    });

    return {
      columns: builtCols,
      monthLabels: labels,
      totalActions: sum,
      peak: maxCount,
      activeWeeks: wksActive,
    };
  }, [data, weeks, today, todayKey]);

  const [selectedKey, setSelectedKey] = useState<string>(todayKey);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const activeCell = useMemo(() => {
    const targetKey = hoveredKey ?? selectedKey;
    for (const col of columns) {
      const found = col.find((c) => c.key === targetKey);
      if (found) return found;
    }
    return columns[columns.length - 1]?.find((c) => c.isToday) ?? null;
  }, [columns, hoveredKey, selectedKey]);

  const summaryText = activeCell
    ? activeCell.count === 0
      ? 'no activity'
      : `${activeCell.count} ${activeCell.count === 1 ? 'action' : 'actions'}`
    : '';

  return (
    <div className={`flex flex-col ${className}`}>
      {/* Header metadata row */}
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="label text-muted">
          Activity · Last {weeks} weeks
        </span>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono text-[0.6875rem] text-muted tabular-nums">
          <span>
            <strong className="font-medium text-ink">{totalActions}</strong>{' '}
            {totalActions === 1 ? 'action' : 'actions'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Peak <strong className="font-medium text-ink">{peak}</strong>/day
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-medium text-ink">
              {activeWeeks}/{weeks}
            </strong>{' '}
            wks
          </span>
        </div>
      </div>

      {/* Bleed + padding buffer prevents focus/today outlines from creating a horizontal scrollbar */}
      <div
        className="-mx-1.5 w-[calc(100%+0.75rem)] overflow-x-auto p-1.5"
        onMouseLeave={() => setHoveredKey(null)}
      >
        <div className="grid min-w-105 grid-cols-[2rem_minmax(0,1fr)] gap-x-2">
          {/* Month label axis */}
          <div aria-hidden="true" />
          <div
            className="relative mb-2 h-4 font-mono text-[0.625rem] tracking-[0.08em] text-muted"
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`,
              columnGap: '3px',
            }}
          >
            {monthLabels.map((m) => (
              <span
                key={`${m.text}-${m.col}`}
                className="whitespace-nowrap leading-none"
                style={{ gridColumnStart: m.col + 1 }}
              >
                {m.text}
              </span>
            ))}
          </div>

          {/* Weekday labels */}
          <div
            aria-hidden="true"
            className="grid grid-rows-7 gap-0.75 pr-1 text-right font-mono text-[0.6rem] tracking-[0.06em] text-muted"
          >
            {Array.from({ length: 7 }).map((_, row) => (
              <span key={row} className="flex items-center justify-end leading-none">
                {WEEKDAY_LABELS[row] ?? ''}
              </span>
            ))}
          </div>

          {/* 26 × 7 cell matrix */}
          <div
            role="grid"
            aria-label={`Activity over the last ${weeks} weeks`}
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`,
              columnGap: '3px',
            }}
          >
            {columns.map((col, colIndex) => (
              <div key={colIndex} className="grid grid-rows-7 gap-0.75">
                {col.map((cell) => {
                  if (cell.isFuture) {
                    return <div key={cell.key} className="aspect-square w-full" aria-hidden="true" />;
                  }

                  const isSelected = cell.key === selectedKey;
                  const isHovered = cell.key === hoveredKey;
                  const showOutline = isSelected || isHovered || cell.isToday;
                  const outlineColor =
                    cell.isToday && cell.level > 0
                      ? 'rgb(var(--ink) / 0.9)'
                      : isHovered && cell.level === 0
                        ? 'rgb(var(--accent) / 0.85)'
                        : cell.isToday
                          ? 'rgb(var(--ink) / 0.85)'
                          : 'rgb(var(--accent))';

                  return (
                    <motion.button
                      key={cell.key}
                      type="button"
                      onClick={() => setSelectedKey(cell.key)}
                      onMouseEnter={() => setHoveredKey(cell.key)}
                      onFocus={() => setHoveredKey(cell.key)}
                      aria-label={`${formatLongDate(cell.date)}: ${cell.count === 0
                        ? 'no activity'
                        : `${cell.count} ${cell.count === 1 ? 'action' : 'actions'}`
                        }`}
                      initial={
                        reduceMotion || cell.level === 0
                          ? false
                          : { opacity: 0.25, scale: 0.86 }
                      }
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{
                        duration: 0.34,
                        delay: Math.min(colIndex * 0.012, 0.28),
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="aspect-square w-full cursor-pointer transition-transform duration-150 hover:scale-110 focus-visible:outline-none"
                      style={{
                        ...LEVEL_STYLE[cell.level],
                        outline: showOutline ? `1px solid ${outlineColor}` : 'none',
                        outlineOffset: '1px',
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom readout & matching vermilion legend */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-3.5">
        <p className="font-mono text-[0.6875rem] tabular-nums text-muted">
          {activeCell && (
            <>
              <span className="font-medium text-ink">
                {formatLongDate(activeCell.date)}:
              </span>{' '}
              <span>{summaryText}</span>
            </>
          )}
        </p>

        <div className="flex items-center gap-1.5 font-mono text-[0.625rem] tracking-[0.06em] text-muted">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              aria-hidden="true"
              className="h-2.5 w-2.5 border border-[rgb(var(--line-subtle)/0.6)]"
              style={LEVEL_STYLE[lvl]}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}