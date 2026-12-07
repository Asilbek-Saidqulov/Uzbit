import React, { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { StatePanel } from '../components/StatePanel';
import { SplitReveal } from '../ui/SplitReveal';
import { EASE_PROOF, statusVariants } from '../ui/motion';
import { PAGE_PATHS, safeNext } from '../lib/routes';
import { checkUsernameAvailable } from '../lib/sync/profile';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import { normalizeUsername, USERNAME_MAX, validateUsername } from '../lib/username';
import { useAuth, type OAuthProvider } from './AuthProvider';
import { readAuthError, withoutAuthError } from './redirect';

const BENEFITS = ['Your progress follows you to every device.', 'Pick up exactly where you left off.', 'Free. No card needed.'];
const MIN_PASSWORD = 6;

const PROVIDERS: { id: OAuthProvider; label: string }[] = [
  { id: 'google', label: 'Continue with Google' },
  { id: 'github', label: 'Continue with GitHub' },
];

const Field: React.FC<{ id: string; label: string; children: React.ReactNode }> = ({ id, label, children }) => (
  <div className="flex flex-col gap-1">
    <label htmlFor={id} className="label">
      {label}
    </label>
    {children}
  </div>
);

/** Log in or create an account, on a page of its own. After success the learner goes where they were headed. */
export const AuthPage: React.FC<{ mode: 'login' | 'signup' }> = ({ mode }) => {
  const { configured, user, loading, signIn, signUp, signInWithProvider, resendConfirmation } = useAuth();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const nextQuery = params.get('next') ? `?next=${encodeURIComponent(next)}` : '';

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameAvailability, setUsernameAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'unknown'>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // A failed Google or GitHub sign-in (or a dead email link) comes back to this page with the reason in the address.
  const [error, setError] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : readAuthError(window.location.hash, window.location.search)
  );
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [busy, setBusy] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);

  const isSignup = mode === 'signup';
  const typedUsername = normalizeUsername(username);
  const settledUsername = useDebouncedValue(typedUsername, 300);
  const usernameCheck = validateUsername(username);
  const checkingUsername = Boolean(isSignup && usernameCheck.ok && (typedUsername !== settledUsername || usernameAvailability === 'checking'));
  const usernameBlocked = isSignup && (!usernameCheck.ok || checkingUsername || usernameAvailability === 'taken');

  useEffect(() => {
    if (!isSignup) return;
    const result = validateUsername(settledUsername);
    if (!result.ok) {
      setUsernameAvailability('idle');
      return;
    }
    let active = true;
    setUsernameAvailability('checking');
    checkUsernameAvailable(result.value).then((free) => {
      if (active) setUsernameAvailability(free === null ? 'unknown' : free ? 'available' : 'taken');
    });
    return () => {
      active = false;
    };
  }, [isSignup, settledUsername]);

  // Once the reason is on screen, take it out of the address so a reload starts clean.
  useEffect(() => {
    if (readAuthError(window.location.hash, window.location.search)) {
      window.history.replaceState(null, '', withoutAuthError(window.location.pathname, window.location.search));
    }
  }, []);

  if (!configured) {
    return (
      <div className="flex w-full max-w-xl flex-col gap-8 pt-6">
        <SplitReveal as="h1" text={isSignup ? 'Create your account' : 'Log in'} className="display block text-[clamp(2.6rem,6vw,4.5rem)]" />
        <StatePanel
          title="Accounts are not switched on yet"
          body="You can still use everything. Your progress is saved in this browser."
        />
        <div className="flex">
          <Link to={PAGE_PATHS.dashboard} className="btn btn-primary">
            Go to your dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex w-full max-w-xl flex-col gap-6 pt-6" role="status">
        <h1 className="display text-[clamp(2.6rem,6vw,4.5rem)]">{isSignup ? 'Create your account' : 'Log in'}</h1>
        <p className="label">Checking your session…</p>
      </div>
    );
  }

  if (user) return <Navigate to={next} replace />;

  if (confirmEmail) {
    const sendAgain = async () => {
      setResend('sending');
      const failure = await resendConfirmation(email.trim(), next);
      if (failure) {
        setError(failure);
        setResend('idle');
      } else {
        setError(null);
        setResend('sent');
      }
    };
    return (
      <div className="flex w-full max-w-xl flex-col gap-8 pt-6">
        <h1 className="display text-[clamp(2.6rem,6vw,4.5rem)]">Almost there</h1>
        <StatePanel
          title="Check your email"
          body={`We sent a confirmation link to ${email}. Open it and you will be signed in. Your progress so far is safe and will move to your account.`}
        />
        {error && (
          <p role="alert" className="border-l border-accent py-1 pl-4 text-[0.95rem] text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={sendAgain} disabled={resend === 'sending'} className="btn btn-secondary">
            {resend === 'sending' ? 'Sending…' : 'Send it again'}
          </button>
          <Link to={`${PAGE_PATHS.login}${nextQuery}`} className="btn btn-ghost">
            Go to log in
          </Link>
          {resend === 'sent' && (
            <span role="status" className="label">
              Sent. Check your spam folder too.
            </span>
          )}
        </div>
      </div>
    );
  }

  const continueWith = async (provider: OAuthProvider) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const failure = await signInWithProvider(provider, next);
    // On success the browser is already on its way to the provider, so stay busy until it leaves.
    if (failure) {
      setBusy(false);
      setError(failure);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || usernameBlocked) return;
    setBusy(true);
    setError(null);
    const failure = isSignup
      ? await signUp(email.trim(), password, name.trim(), usernameCheck.ok ? usernameCheck.value : username, next)
      : await signIn(email.trim(), password);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    // Signing in sets the user, and this page then redirects. Signing up may need an email click first.
    if (isSignup) setConfirmEmail(true);
  };

  let usernameHint: { text: string; tone: 'muted' | 'danger' | 'ink' } = {
    text: `3 to ${USERNAME_MAX} letters, numbers or underscores. Start with a letter.`,
    tone: 'muted',
  };
  if (typedUsername && !usernameCheck.ok) {
    usernameHint = { text: usernameCheck.message, tone: 'danger' };
  } else if (usernameCheck.ok) {
    if (checkingUsername) usernameHint = { text: 'Checking…', tone: 'muted' };
    else if (usernameAvailability === 'available') usernameHint = { text: 'Available', tone: 'ink' };
    else if (usernameAvailability === 'taken') usernameHint = { text: 'Already taken', tone: 'danger' };
    else if (usernameAvailability === 'unknown') usernameHint = { text: 'Will verify when saving.', tone: 'muted' };
  }

  return (
    <div className="grid w-full items-start gap-14 pt-2 lg:grid-cols-12 lg:pt-8">
      <div className="flex flex-col gap-6 lg:col-span-6">
        <p className="label enter">{isSignup ? 'Sign up' : 'Log in'}</p>
        <SplitReveal as="h1" text={isSignup ? 'Create your account' : 'Welcome back'} className="display block text-[clamp(2.8rem,7vw,6rem)]" />
        <p className="lede enter max-w-[28ch]" style={{ '--i': 4 } as React.CSSProperties}>
          {isSignup ? 'Save what you learn, and keep going from any device.' : 'Log in to pick up where you left off.'}
        </p>
        {isSignup && (
          <ol className="mt-4 flex max-w-sm flex-col">
            {BENEFITS.map((b, i) => (
              <li
                key={b}
                className="enter grid grid-cols-[2rem_1fr] border-t border-line py-3 text-[0.95rem]"
                style={{ '--i': 5 + i } as React.CSSProperties}
              >
                <span className="label tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                {b}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="enter flex flex-col gap-7 border-t border-ink pt-8 lg:col-span-5 lg:col-start-8" style={{ '--i': 2 } as React.CSSProperties}>
      <div className="flex flex-col gap-3" role="group" aria-label="Continue with another account">
        {PROVIDERS.map((p) => (
          <button key={p.id} type="button" onClick={() => continueWith(p.id)} disabled={busy} className="btn btn-secondary btn-lg w-full">
            {p.label}
          </button>
        ))}
      </div>
      <p className="label flex items-center gap-4" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        or with email
        <span className="h-px flex-1 bg-line" />
      </p>

      <form onSubmit={submit} className="flex flex-col gap-7">
        {isSignup && (
          <>
            <Field id="auth-name" label="Your name">
              <input id="auth-name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="field" />
            </Field>
            <Field id="auth-username" label="Username">
              <input
                id="auth-username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={40}
                aria-describedby="auth-username-hint"
                aria-invalid={typedUsername.length > 0 && (!usernameCheck.ok || usernameAvailability === 'taken')}
                className="field"
              />
              <p
                id="auth-username-hint"
                role="status"
                className={`label mt-1 normal-case tracking-normal ${
                  usernameHint.tone === 'danger' ? '!text-danger' : usernameHint.tone === 'ink' ? '!text-ink' : ''
                }`}
              >
                {usernameHint.text}
              </p>
            </Field>
          </>
        )}
        <Field id="auth-email" label="Email">
          <input id="auth-email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="field" />
        </Field>
        <Field id="auth-password" label="Password">
          <div className="relative">
            <input
              id="auth-password"
              required
              minLength={MIN_PASSWORD}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              aria-describedby={isSignup ? 'auth-password-hint' : undefined}
              className="field w-full pr-16"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="label link absolute right-0 top-1/2 -translate-y-1/2 cursor-pointer !text-ink"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          {isSignup && (
            <p id="auth-password-hint" className="label mt-1 normal-case tracking-normal">
              At least {MIN_PASSWORD} characters.
            </p>
          )}
        </Field>

        <AnimatePresence mode="wait">
          {error && (
            <motion.p
              key={error}
              role="alert"
              variants={statusVariants}
              initial="initial"
              animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0], transition: { duration: 0.34, ease: EASE_PROOF } }}
              exit="exit"
              className="border-l-2 border-accent py-1 pl-4 text-[0.95rem] text-danger"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>

        <button type="submit" disabled={busy || usernameBlocked} className="btn btn-primary btn-lg">
          {busy ? (
            <span className="inline-flex items-center gap-2.5">
              <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse bg-current" />
              Please wait…
            </span>
          ) : isSignup ? (
            'Create account'
          ) : (
            'Log in'
          )}
        </button>

        <p className="text-[0.95rem] text-muted">
          {isSignup ? 'Already have an account?' : 'New to Uzbit?'}{' '}
          <Link to={`${isSignup ? PAGE_PATHS.login : PAGE_PATHS.signup}${nextQuery}`} className="link font-medium text-ink">
            {isSignup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </form>
      </div>

      <p className="label lg:col-span-12">
        <Link to={next} className="link">
          Continue without an account
        </Link>
      </p>
    </div>
  );
};
