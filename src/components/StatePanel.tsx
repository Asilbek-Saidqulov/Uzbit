import React from 'react';

/**
 * One design for every empty, loading and error state.
 * Each one says what happened, why, and what to do next. A red rule marks an error.
 */
export type StateTone = 'neutral' | 'error' | 'loading';

interface StatePanelProps {
  /** Kept so existing callers still compile. States are drawn with type and a rule, not an icon. */
  icon?: React.ReactNode;
  title: string;
  body?: string;
  tone?: StateTone;
  action?: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
  className?: string;
}

export const StatePanel: React.FC<StatePanelProps> = ({ title, body, tone = 'neutral', action, secondary, className = '' }) => (
  <div
    role={tone === 'error' ? 'alert' : 'status'}
    className={`enter flex max-w-[48ch] flex-col gap-4 border-l py-1 pl-6 ${tone === 'error' ? 'border-accent' : 'border-ink/40'} ${className}`}
  >
    {tone === 'loading' && (
      <span className="label flex items-center gap-2.5">
        <span aria-hidden="true" className="relative h-px w-6 overflow-hidden bg-line">
          <span
            className="absolute inset-0 bg-accent"
            style={{ animation: 'sweep 1.3s var(--ease) infinite' }}
          />
        </span>
        Working
      </span>
    )}
    <div className="flex flex-col gap-2">
      <h3 className="display text-[1.9rem] italic">{title}</h3>
      {body && <p className="leading-relaxed text-muted">{body}</p>}
    </div>
    {(action || secondary) && (
      <div className="flex flex-wrap items-center gap-2">
        {action && (
          <button type="button" onClick={action.onClick} className="btn btn-secondary btn-sm">
            {action.label}
          </button>
        )}
        {secondary && (
          <button type="button" onClick={secondary.onClick} className="btn btn-ghost btn-sm">
            {secondary.label}
          </button>
        )}
      </div>
    )}
  </div>
);
