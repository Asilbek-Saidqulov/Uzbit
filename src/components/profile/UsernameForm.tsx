import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CLAIM_MESSAGES } from '../../lib/profileTypes';
import { checkUsernameAvailable, claimUsername } from '../../lib/sync/profile';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { normalizeUsername, USERNAME_MAX, usernameChangeStatus, validateUsername } from '../../lib/username';
import { statusVariants } from '../../ui/motion';

interface UsernameFormProps {
  /** The username they have now, or null when they have not chosen one. */
  current: string | null;
  /** When it was last changed, to work out when it can change again. */
  changedAt?: string | null;
  /** A name to start the field with, for someone who has not chosen one. */
  suggestion?: string;
  onSaved: (username: string) => void;
}

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'unknown';

/**
 * Choose or change a username. It checks the rules as you type, asks the database if the name is free,
 * and only then lets you save. The database checks everything again, so this form is a convenience, not the lock.
 */
export const UsernameForm: React.FC<UsernameFormProps> = ({ current, changedAt, suggestion = '', onSaved }) => {
  const [value, setValue] = useState(current ?? suggestion);
  const [availability, setAvailability] = useState<Availability>('idle');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typed = normalizeUsername(value);
  const settled = useDebouncedValue(typed, 350);
  const check = validateUsername(value);
  const change = usernameChangeStatus(current, changedAt);
  const unchanged = typed === (current ?? '');

  // Ask whether the name is free once typing pauses.
  useEffect(() => {
    const result = validateUsername(settled);
    if (!result.ok || settled === (current ?? '')) {
      setAvailability('idle');
      return;
    }
    let active = true;
    setAvailability('checking');
    checkUsernameAvailable(result.value).then((free) => {
      if (active) setAvailability(free === null ? 'unknown' : free ? 'available' : 'taken');
    });
    return () => {
      active = false;
    };
  }, [settled, current]);

  const waiting = typed !== settled || availability === 'checking';
  const canSave = check.ok && !unchanged && !waiting && availability !== 'taken' && change.allowed && !saving;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!check.ok || !canSave) return;
    setSaving(true);
    setError(null);
    const result = await claimUsername(check.value);
    setSaving(false);
    if (result.ok) {
      onSaved(result.username);
      return;
    }
    if (result.error === 'taken') setAvailability('taken');
    setError(CLAIM_MESSAGES[result.error]);
  };

  let hint: { text: string; tone: 'muted' | 'danger' | 'ink' } = {
    text: `3–${USERNAME_MAX} chars · letters, numbers, or underscore`,
    tone: 'muted',
  };
  if (!change.allowed && change.nextAt) {
    hint = {
      text: `You can change it again on ${change.nextAt.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.`,
      tone: 'muted',
    };
  } else if (error) {
    hint = { text: error, tone: 'danger' };
  } else if (typed && !check.ok) {
    hint = { text: check.message, tone: 'danger' };
  } else if (!unchanged && check.ok) {
    if (waiting) {
      hint = { text: 'Checking availability…', tone: 'muted' };
    } else if (availability === 'taken') {
      hint = { text: CLAIM_MESSAGES.taken, tone: 'danger' };
    } else if (availability === 'available') {
      hint = { text: `Available · Shown on leaderboard · /u/${check.value}`, tone: 'ink' };
    } else {
      hint = { text: `Shown on leaderboard · /u/${check.value}`, tone: 'muted' };
    }
  }

  const hasError = hint.tone === 'danger';

  return (
    <form onSubmit={submit} noValidate>
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <label htmlFor="uzbit-username" className="label text-[rgb(var(--ink))]">
          Public handle
        </label>
        <span className="font-mono text-[0.625rem] text-[rgb(var(--muted))]">
          Email stays private
        </span>
      </div>

      {/* Recessed bordered input with unmistakable @ prefix compartment */}
      <div
        className="flex items-stretch border transition-colors focus-within:border-[rgb(var(--accent))]"
        style={{
          backgroundColor: 'rgb(var(--field))',
          borderColor: hasError ? 'rgb(var(--danger))' : 'rgb(var(--line))',
        }}
      >
        <span
          aria-hidden="true"
          className="flex select-none items-center border-r px-3 font-mono text-sm text-[rgb(var(--muted))]"
          style={{
            backgroundColor: 'rgb(var(--panel) / 0.65)',
            borderColor: 'rgb(var(--line-subtle))',
          }}
        >
          @
        </span>

        <input
          id="uzbit-username"
          name="username"
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          disabled={!change.allowed || saving}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={USERNAME_MAX}
          placeholder="your_handle"
          aria-describedby="username-hint"
          aria-invalid={hasError}
          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-mono text-sm text-[rgb(var(--ink))] placeholder:text-[rgb(var(--muted)/0.55)] focus:outline-none disabled:opacity-50"
        />

        <span
          aria-live="polite"
          className="flex items-center pr-3 font-mono text-[0.625rem] tabular-nums text-[rgb(var(--muted))]"
        >
          {typed.length}/{USERNAME_MAX}
        </span>
      </div>

      {/* Validation / availability / live URL preview */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={hint.text}
          id="username-hint"
          role="status"
          variants={statusVariants}
          initial="initial"
          animate="enter"
          exit="exit"
          className="mt-2 font-mono text-[0.625rem] leading-relaxed"
          style={{
            color:
              hint.tone === 'danger'
                ? 'rgb(var(--danger))'
                : hint.tone === 'ink'
                  ? 'rgb(var(--ink))'
                  : 'rgb(var(--muted))',
          }}
        >
          {hint.text}
        </motion.p>
      </AnimatePresence>

      {change.allowed && (
        <button
          type="submit"
          disabled={!canSave}
          className="btn btn-primary btn-sm mt-3 w-full justify-between disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>
            {saving
              ? 'Saving handle…'
              : current
                ? 'Update handle'
                : 'Claim handle'}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      )}
    </form>
  );
};
