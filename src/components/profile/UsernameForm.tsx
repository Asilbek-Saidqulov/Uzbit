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
    text: `3 to ${USERNAME_MAX} letters, numbers or underscores. Start with a letter.`,
    tone: 'muted',
  };
  if (!change.allowed && change.nextAt) {
    hint = { text: `You can change it again on ${change.nextAt.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.`, tone: 'muted' };
  } else if (error) {
    hint = { text: error, tone: 'danger' };
  } else if (typed && !check.ok) {
    hint = { text: check.message, tone: 'danger' };
  } else if (!unchanged && check.ok) {
    if (waiting) hint = { text: 'Checking…', tone: 'muted' };
    else if (availability === 'taken') hint = { text: CLAIM_MESSAGES.taken, tone: 'danger' };
    else if (availability === 'available') hint = { text: 'Available.', tone: 'ink' };
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <label htmlFor="username-field" className="label">
        Username
      </label>
      <div className="flex flex-wrap items-stretch gap-3">
        <input
          id="username-field"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          disabled={!change.allowed || saving}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
          aria-describedby="username-hint"
          aria-invalid={typed.length > 0 && !check.ok}
          className="field min-w-[14rem] flex-1"
        />
        {change.allowed && (
          <button type="submit" disabled={!canSave} className="btn btn-primary">
            {saving ? 'Saving…' : current ? 'Change username' : 'Save username'}
          </button>
        )}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={hint.text}
          id="username-hint"
          role="status"
          variants={statusVariants}
          initial="initial"
          animate="enter"
          exit="exit"
          className={`text-[0.9rem] ${hint.tone === 'danger' ? 'text-danger' : hint.tone === 'ink' ? 'text-ink' : 'text-muted'}`}
        >
          {hint.text}
        </motion.p>
      </AnimatePresence>
    </form>
  );
};
