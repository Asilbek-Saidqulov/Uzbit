import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import type { JumpTarget } from './CodeEditor';
import { commandFor, Terminal, type TermEntry } from './Terminal';
import { Magnetic } from '@/ui/Magnetic';
import { Scramble } from '@/ui/Scramble';
import { SplitReveal } from '@/ui/SplitReveal';
import { gsap } from '@/ui/gsap';
import { EASE_EXIT, EASE_PROOF, TRANSITION_LAYOUT, viewVariants } from '@/ui/motion';
import { cancelRun, NATIVE_RUNNER_CONFIGURED, runProgram } from '../engine/runner';
import { judgeCode, runCustom } from '../engine/judge';
import { effectiveTimeLimitMs } from '../engine/serverJudge';
import { loadPanelHeight, savePanelHeight, type Attempt } from '../storage';
import type { Diagnostic, Difficulty, JudgeProblem, JudgeReport, Language, RawResult, StreamChunk, Verdict } from '../types';
import { LANGUAGE_META } from '../types';
import { computeScore, gainFromAttempt, tierFor, verifiedOnly } from '../../lib/scoring';
import { submitForRating } from '../../lib/sync/submit';
import { Celebration } from '../../components/profile/Celebration';
import { getProblem } from '../data/problems';

const CodeEditor = React.lazy(() => import('./CodeEditor').then(({ CodeEditor }) => ({ default: CodeEditor })));

interface SolveViewProps {
  problem: JudgeProblem;
  language: Language;
  onLanguageChange: (language: Language) => void;
  code: string;
  onCodeChange: (code: string) => void;
  starter: string;
  attempts: Attempt[];
  onAttempt: (attempt: Attempt) => void;
  onRestoreAttempt: (attempt: Attempt) => void;
  /**
   * Wide screen mode: like an editor window. The statement is hidden (a button brings it back as a
   * side panel), the code editor spans the full width and the terminal panel sits under it.
   */
  wide?: boolean;
}

/** The editor keeps at least this much height (code area plus status bar) when the panel is dragged up. */
const MIN_EDITOR_HEIGHT = 200;
const MIN_PANEL_HEIGHT = 120;
/** The toolbar above the editor, and the language banner when it shows. */
const TOOLBAR_HEIGHT = 56;
const defaultPanelHeight = (wide: boolean) => (wide ? Math.round(window.innerHeight * 0.34) : 320);

export const VERDICT_LABEL: Record<Verdict, string> = {
  accepted: 'Accepted',
  wrong_answer: 'Wrong Answer',
  runtime_error: 'Runtime Error',
  compile_error: 'Compilation Error',
  time_limit: 'Time Limit Exceeded',
  memory_limit: 'Memory Limit Exceeded',
  unavailable: 'Not available',
};

const DIFFICULTY_LEVEL: Record<Difficulty, 1 | 2 | 3> = { easy: 1, medium: 2, hard: 3 };

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const stamp = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');

const Pre: React.FC<{ children: React.ReactNode; bad?: boolean }> = ({ children, bad = false }) => (
  <pre className={`jw-pre ${bad ? 'is-bad' : ''}`}>{children}</pre>
);

/** A quiet message block for empty, loading and error states. */
const Notice: React.FC<{
  title: string;
  body: string;
  tone?: 'plain' | 'bad';
  loading?: boolean;
  action?: { label: string; onClick: () => void };
}> = ({ title, body, tone = 'plain', loading = false, action }) => (
  <div className={`jw-notice ${tone === 'bad' ? 'is-bad' : ''}`} role={tone === 'bad' ? 'alert' : 'status'}>
    <h4>{title}</h4>
    <p>{body}</p>
    {loading && <span className="jw-label">Working</span>}
    {action && (
      <button type="button" className="jw-link" onClick={action.onClick}>
        {action.label}
      </button>
    )}
  </div>
);

/** One bar per test, grown from the baseline in order. Sealed (hidden) tests sit a little lighter. */
const Tape: React.FC<{ outcomes: JudgeReport['outcomes'] }> = ({ outcomes }) => {
  const tapeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tapeRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    gsap.fromTo(
      el.querySelectorAll('i'),
      { scaleY: 0, opacity: 0 },
      { scaleY: 1, opacity: 1, duration: 0.4, stagger: 0.035, ease: 'pressProof', transformOrigin: 'bottom center' },
    );
  }, [outcomes]);

  return (
    <div ref={tapeRef} className="jw-tape" aria-hidden="true">
      {outcomes.map((o, i) => (
        <i key={o.index} className={`${o.passed ? '' : 'bad'} ${o.hidden ? 'sealed' : ''}`} style={{ '--i': i } as React.CSSProperties} />
      ))}
    </div>
  );
};

/** Shown after a practice submit passes the examples: it was not judged on every test, so it earns no rating. */
const PRACTICE_NOTE = {
  signed_out: 'Practice only: log in and submit to be judged on every test and earn rating.',
  not_configured: 'Practice only: rated submissions are not set up on this server.',
} as const;

export const SolveView: React.FC<SolveViewProps> = ({
  problem,
  language,
  onLanguageChange,
  code,
  onCodeChange,
  starter,
  attempts,
  onAttempt,
  onRestoreAttempt,
  wide = false,
}) => {
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const showDescription = !wide || descriptionOpen;

  // Height of the terminal panel, which can be dragged like the panel in VS Code.
  const rightRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);
  const clampPanel = (h: number) => {
    const total = rightRef.current?.clientHeight ?? window.innerHeight;
    const max = Math.max(MIN_PANEL_HEIGHT, total - TOOLBAR_HEIGHT - MIN_EDITOR_HEIGHT);
    return Math.round(Math.min(Math.max(h, MIN_PANEL_HEIGHT), max));
  };
  const [panelH, setPanelH] = useState(() => loadPanelHeight(wide) ?? defaultPanelHeight(wide));
  useEffect(() => {
    // Each mode remembers its own height.
    setPanelH(clampPanel(loadPanelHeight(wide) ?? defaultPanelHeight(wide)));
    // clampPanel only reads refs and the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide]);
  useEffect(() => {
    const onResize = () => setPanelH((h) => clampPanel(h));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setPanel = (h: number) => {
    const next = clampPanel(h);
    setPanelH(next);
    savePanelHeight(wide, next);
  };
  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startH: panelH };
  };
  const onHandleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag) setPanelH(clampPanel(drag.startH + (drag.startY - e.clientY)));
  };
  const onHandleUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setPanel(drag.startH + (drag.startY - e.clientY));
  };
  const onHandleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp') setPanel(panelH + 24);
    else if (e.key === 'ArrowDown') setPanel(panelH - 24);
    else if (e.key === 'Home') setPanel(9999);
    else if (e.key === 'End') setPanel(0);
    else return;
    e.preventDefault();
  };

  const [leftTab, setLeftTab] = useState<'description' | 'hint'>('description');
  const [hintShown, setHintShown] = useState(false);
  const [bottomTab, setBottomTab] = useState<'tests' | 'terminal' | 'result' | 'attempts'>('tests');
  const examples = useMemo(() => problem.tests.filter((t) => t.example), [problem]);
  const [selected, setSelected] = useState<number | 'custom'>(examples.length ? 0 : 'custom');
  const [customInput, setCustomInput] = useState('');
  const [busy, setBusy] = useState<null | 'run' | 'submit' | 'custom'>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!busy) {
      setElapsedMs(0);
      return;
    }
    const start = performance.now();
    const id = window.setInterval(() => setElapsedMs(Math.round(performance.now() - start)), 50);
    return () => window.clearInterval(id);
  }, [busy]);
  const [celebration, setCelebration] = useState<{ key: number; gain: number; rating: number; tierUp: string | null; next: string | null; toNext: number } | null>(null);
  const [report, setReportState] = useState<JudgeReport | null>(null);
  const [reportKey, setReportKey] = useState(0);
  const setReport = (next: JudgeReport | null) => {
    setReportState(next);
    if (next) setReportKey((k) => k + 1);
  };
  const [customRaw, setCustomRaw] = useState<RawResult | null>(null);
  const [lastAction, setLastAction] = useState<'run' | 'submit' | 'custom' | null>(null);
  const [stopped, setStopped] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const runId = useRef(0);

  // The terminal keeps a scrollback of this visit's runs; errors are also marked in the editor.
  const [session, setSession] = useState<TermEntry[]>([]);
  const [runningCommand, setRunningCommand] = useState<string | null>(null);
  const [markers, setMarkers] = useState<Diagnostic[]>([]);
  const [jumpTo, setJumpTo] = useState<JumpTarget | null>(null);
  const [queueState, setQueueState] = useState<{ status: 'queued' | 'sending' | 'checking'; queuePosition: number } | null>(null);
  const entryId = useRef(0);
  const jump = (line: number, column: number) => setJumpTo({ line, column, nonce: ++entryId.current });

  const appendRun = (command: string, raw: RawResult, footer?: string) => {
    let stream: StreamChunk[] = raw.stream ?? (raw.stdout ? [{ fd: 1, text: raw.stdout }] : []);
    // A run that failed without printing anything (for example the judge service returned an
    // error) would otherwise look like a blank "exit 1". Show the reason in the terminal.
    if (stream.length === 0 && raw.error) stream = [{ fd: 2, text: raw.error.endsWith('\n') ? raw.error : raw.error + '\n' }];
    setSession((prev) => [
      ...prev,
      {
        type: 'run',
        id: ++entryId.current,
        command,
        stream,
        exitCode: raw.exitCode ?? (raw.kind === 'ok' ? 0 : 1),
        timeMs: raw.timeMs,
        footer,
      },
    ]);
  };
  const appendNote = (text: string, tone: 'good' | 'bad' | 'plain') => setSession((prev) => [...prev, { type: 'note', id: ++entryId.current, text, tone }]);
  const markFrom = (diagnostics?: Diagnostic[]) => setMarkers((diagnostics ?? []).filter((d) => d.file === LANGUAGE_META[language].file && d.severity === 'error'));

  // A different problem or language starts with a clean slate.
  useEffect(() => {
    runId.current++;
    setBusy(null);
    setReport(null);
    setCustomRaw(null);
    setLastAction(null);
    setStopped(false);
    setQueueState(null);
    setSelected(examples.length ? 0 : 'custom');
    setBottomTab('tests');
    setRunningCommand(null);
    setMarkers([]);
  }, [problem.id, language, examples.length]);


  const native = (language === 'cpp' || language === 'rust') && !NATIVE_RUNNER_CONFIGURED;

  const timeoutNote = (raw: RawResult) => (raw.kind === 'timeout' ? `Terminated: time limit exceeded (${effectiveTimeLimitMs(problem.timeLimitMs, language)} ms)` : undefined);

  const execute = async (action: 'run' | 'submit' | 'custom') => {
    const id = ++runId.current;
    setBusy(action);
    setLastAction(action);
    setStopped(false);
    setBottomTab('terminal');
    setMarkers([]);

    if (action === 'custom') {
      const command = commandFor(language, customInput ? 'input.txt' : undefined);
      setRunningCommand(command);
      const raw = await runCustom({ problem, code, language, stdin: customInput, runner: runProgram });
      if (id !== runId.current) return;
      setRunningCommand(null);
      setCustomRaw(raw);
      appendRun(command, raw, timeoutNote(raw));
      markFrom(raw.diagnostics);
      setBusy(null);
      return;
    }

    setRunningCommand(commandFor(language, action === 'run' ? 'test1.in' : 'test.in'));

    // Submit: the server judges every test, the hidden ones too, and saves a rated attempt.
    // Without an account, or without a server set up for it, this becomes a practice run of the examples.
    let practice: 'signed_out' | 'not_configured' | null = null;
    if (action === 'submit') {
      setQueueState({ status: 'queued', queuePosition: 1 });
      const outcome = await submitForRating({ problemId: problem.id, language, code }, (progress) => {
        if (id !== runId.current) return;
        setQueueState({ status: progress.status as 'queued' | 'sending' | 'checking', queuePosition: progress.queuePosition });
        const label =
          progress.status === 'queued'
            ? `In queue (#${progress.queuePosition})…`
            : progress.status === 'sending'
              ? 'Sending to judge…'
              : 'Checking test cases…';
        setRunningCommand(label);
      });
      setQueueState(null);
      if (id !== runId.current) return;
      if (outcome.status === 'judged') {
        const rated = outcome.attempt;
        setRunningCommand(null);
        setReport({ verdict: rated.verdict, message: outcome.message, outcomes: [], passed: rated.passed, total: rated.total, maxTimeMs: outcome.maxTimeMs });
        const accepted = rated.verdict === 'accepted';
        // Rating earned: only the first accepted solution of a problem adds any.
        const gain = accepted
          ? gainFromAttempt(
            verifiedOnly(attempts).filter((a) => a.problemId === problem.id),
            rated,
            () => problem.difficulty
          )
          : 0;
        appendNote(
          accepted
            ? `✓ ${outcome.message} (${rated.passed}/${rated.total})${gain > 0 ? `. +${gain} rating` : ''}`
            : `✗ ${VERDICT_LABEL[rated.verdict]}: ${outcome.message}`,
          accepted ? 'good' : 'bad'
        );
        setBusy(null);
        onAttempt(rated);
        if (gain > 0) celebrate(gain);
        return;
      }
      practice = outcome.status === 'practice' ? outcome.reason : null;
    }

    const result = await judgeCode({
      problem,
      code,
      language,
      // A practice submit checks the examples only: the hidden tests are not in the browser.
      mode: action === 'submit' ? 'run' : action,
      runner: runProgram,
      onRun: (event) => {
        if (id !== runId.current) return;
        const name = event.hidden ? `hidden-${event.index}.in` : `test${event.index}.in`;
        setRunningCommand(commandFor(language, action === 'run' ? `test${Math.min(event.index + 1, event.total)}.in` : 'test.in'));
        if (event.raw.kind === 'unavailable') return;
        appendRun(commandFor(language, name), event.raw, timeoutNote(event.raw));
      },
    });
    if (id !== runId.current) return;
    setRunningCommand(null);
    setReport(result);
    markFrom(result.diagnostics);
    // A practice attempt is kept on this device, without the verified mark, so it never counts toward rating.
    const submitted: Attempt | null = practice
      ? {
        id: newId(),
        problemId: problem.id,
        language,
        code,
        verdict: result.verdict,
        passed: result.passed,
        total: result.total,
        at: Date.now(),
      }
      : null;
    appendNote(
      result.verdict === 'accepted'
        ? `✓ ${result.message} (${result.passed}/${result.total})${practice ? ` ${PRACTICE_NOTE[practice]}` : ''}`
        : `✗ ${VERDICT_LABEL[result.verdict]}: ${result.message}`,
      result.verdict === 'accepted' ? 'good' : 'bad'
    );
    setBusy(null);
    if (submitted) onAttempt(submitted);
  };

  /** A first solve earned rating: show it, and say so if it also crosses into a new tier. */
  const celebrate = (gain: number) => {
    const levelOf = (pid: string) => (pid === problem.id ? problem.difficulty : getProblem(pid)?.difficulty);
    const before = computeScore(verifiedOnly(attempts), levelOf, 0).rating;
    const was = tierFor(before);
    const now = tierFor(before + gain);
    setCelebration({
      key: Date.now(),
      gain,
      rating: before + gain,
      tierUp: now.tier.name !== was.tier.name ? now.tier.name : null,
      next: now.next?.name ?? null,
      toNext: now.toNext,
    });
  };

  const onRun = () => {
    if (busy) return;
    if (selected === 'custom' || examples.length === 0) execute('custom');
    else execute('run');
  };

  const onSubmit = () => {
    if (busy || problem.tests.length === 0) return;
    execute('submit');
  };

  const onStop = () => {
    cancelRun();
    runId.current++;
    setBusy(null);
    setRunningCommand(null);
    appendNote('^C  Run stopped.', 'plain');
    setStopped(true);
    setReport(null);
    setCustomRaw(null);
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1200);
    } catch {
      /* ignore */
    }
  };

  const statementParagraphs = problem.statement.split(/\n\s*\n/);
  const [lede, ...rest] = statementParagraphs;
  const attemptsForProblem = attempts.filter((a) => a.problemId === problem.id);
  const solved = attemptsForProblem.some((a) => a.verdict === 'accepted');
  const level = DIFFICULTY_LEVEL[problem.difficulty];
  const bottomTabs = [
    ['tests', 'Cases'],
    ['terminal', 'Terminal'],
    ['result', 'Verdict'],
    ['attempts', 'Attempts'],
  ] as const;

  return (
    <div className="jw-solve">
      {celebration && (
        <Celebration
          key={celebration.key}
          gain={celebration.gain}
          rating={celebration.rating}
          tierUp={celebration.tierUp}
          next={celebration.next}
          toNext={celebration.toNext}
          onDone={() => setCelebration(null)}
        />
      )}
      {/* ----- Left: the brief, on paper ----- */}
      <AnimatePresence initial={false}>
        {showDescription && (
          <motion.section
            key="jw-brief-panel"
            initial={wide ? { opacity: 0, x: -18 } : false}
            animate={{ opacity: 1, x: 0, transition: { duration: 0.34, ease: EASE_PROOF } }}
            exit={{ opacity: 0, x: -12, transition: { duration: 0.18, ease: EASE_EXIT } }}
            className={`jw-brief tone-paper ${wide ? 'is-wide' : ''}`}
            aria-label="Problem statement"
          >
            <LayoutGroup id="jw-brief-tabs">
              <div className="jw-tabs" role="group" aria-label="Statement">
                {(['description', 'hint'] as const).map((t) => {
                  const active = leftTab === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLeftTab(t)}
                      className="jw-tab jw-tab-motion"
                    >
                      {t === 'description' ? 'Statement' : 'Hint'}
                      {active && (
                        <motion.span
                          layoutId="jw-brief-rule"
                          aria-hidden="true"
                          transition={TRANSITION_LAYOUT}
                          className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px bg-ink"
                        />
                      )}
                    </button>
                  );
                })}
                {/* On a phone the editor sits below the statement; this takes you straight to it. */}
                <button
                  type="button"
                  onClick={() => rightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="jw-link ml-auto self-center lg:hidden"
                >
                  Editor <span aria-hidden="true">↓</span>
                </button>
              </div>
            </LayoutGroup>

            <div className="jw-brief-body">
              <AnimatePresence mode="wait" initial={false}>
                {leftTab === 'description' ? (
                  <motion.div
                    key="brief-description"
                    variants={viewVariants}
                    initial="initial"
                    animate="enter"
                    exit="exit"
                  >
                    <div className="jw-kicker">
                      <span>
                        № <b>{problem.code}</b>
                      </span>
                      {solved && <span className="jw-solved">Solved</span>}
                    </div>

                    <SplitReveal as="h1" className="jw-h1" text={problem.title} />

                    <div className="jw-meta enter" style={{ '--i': 2 } as React.CSSProperties}>
                      <span className="jw-meter">
                        <span aria-hidden="true">
                          {[1, 2, 3].map((n) => (
                            <i key={n} className={n <= level ? 'on' : ''} />
                          ))}
                        </span>
                        {problem.difficulty}
                      </span>
                      <span>{effectiveTimeLimitMs(problem.timeLimitMs, language)} ms</span>
                      <span>{problem.memoryMb} MB</span>
                      {problem.tags.length > 0 && <span>{problem.tags.join(' / ')}</span>}
                    </div>

                    <div className="enter" style={{ '--i': 3 } as React.CSSProperties}>
                      <p className="jw-lede">{lede}</p>
                      {rest.length > 0 && (
                        <div className="jw-prose">
                          {rest.map((p, i) => (
                            <p key={i}>{p}</p>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="jw-row enter" style={{ '--i': 4 } as React.CSSProperties}>
                      <h3>
                        <span>01</span>Input
                      </h3>
                      <p>{problem.inputSpec}</p>
                    </div>
                    <div className="jw-row enter" style={{ '--i': 5 } as React.CSSProperties}>
                      <h3>
                        <span>02</span>Output
                      </h3>
                      <p>{problem.outputSpec}</p>
                    </div>

                    {examples.length > 0 && (
                      <div className="jw-row enter" style={{ '--i': 6 } as React.CSSProperties}>
                        <h3>
                          <span>03</span>
                          {examples.length > 1 ? 'Examples' : 'Example'}
                        </h3>
                        <div>
                          {examples.map((ex, i) => (
                            <div key={i} className="jw-io">
                              <div>
                                <div className="jw-io-head">
                                  <span>input.txt</span>
                                  <button type="button" onClick={() => copy(`in${i}`, ex.input)} aria-label="Copy example input" className="jw-link">
                                    <Scramble text={copied === `in${i}` ? 'Copied' : 'Copy'} auto={copied === `in${i}`} />
                                  </button>
                                </div>
                                <pre>{ex.input}</pre>
                              </div>
                              <div>
                                <div className="jw-io-head">
                                  <span>output.txt</span>
                                  <button type="button" onClick={() => copy(`out${i}`, ex.output)} aria-label="Copy example output" className="jw-link">
                                    <Scramble text={copied === `out${i}` ? 'Copied' : 'Copy'} auto={copied === `out${i}`} />
                                  </button>
                                </div>
                                <pre>{ex.output}</pre>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="brief-hint"
                    variants={viewVariants}
                    initial="initial"
                    animate="enter"
                    exit="exit"
                    className="jw-hint"
                  >
                    <SplitReveal as="h2" text="Stuck?" />
                    {hintShown ? (
                      <p className="jw-lede">{problem.hint}</p>
                    ) : (
                      <>
                        <p>Give it one more honest try first. A hint is most useful once you have an idea that failed.</p>
                        <button type="button" onClick={() => setHintShown(true)} className="btn">
                          Show the hint
                        </button>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* ----- Right: the work surface, in the dark ----- */}
      <section ref={rightRef} className="jw-work tone-night" aria-label="Editor and results">
        <div className="jw-tools">
          {wide && (
            <button
              type="button"
              onClick={() => setDescriptionOpen((open) => !open)}
              aria-pressed={descriptionOpen}
              title={descriptionOpen ? 'Hide the problem statement' : 'Show the problem statement'}
              className="jw-link"
            >
              Statement
            </button>
          )}
          <label className="sr-only" htmlFor="judge-language">
            Language
          </label>
          <select id="judge-language" value={language} onChange={(e) => onLanguageChange(e.target.value as Language)} className="jw-select">
            {problem.languages.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_META[l].label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => onCodeChange(starter)} className="jw-link" title="Replace your code with the starter">
            Reset
          </button>

          <div className="jw-tools-r">
            {busy ? (
              <>
                <span className="jw-label tabular-nums" aria-live="off">
                  {(elapsedMs / 1000).toFixed(2)}s
                </span>
                <button type="button" onClick={onStop} className="btn btn-ghost">
                  Stop
                </button>
              </>
            ) : (
              <span className="jw-label hidden xl:inline" title="Run shortcut">
                Ctrl+Enter
              </span>
            )}
            <Magnetic>
              <button type="button" onClick={onRun} disabled={!!busy} className="btn">
                {busy === 'run' || busy === 'custom' ? 'Running' : 'Run'}
              </button>
            </Magnetic>
            <Magnetic>
              <button
                type="button"
                onClick={onSubmit}
                disabled={!!busy || problem.tests.length === 0}
                title={problem.tests.length === 0 ? 'The sandbox has no tests to submit' : 'Judge every test'}
                className="btn btn-primary"
              >
                {busy === 'submit' ? 'Judging' : 'Submit'}
              </button>
            </Magnetic>
          </div>
          {busy && <span className="jw-progress" aria-hidden="true" />}
        </div>

        {native && (
          <div className="jw-strip" role="note">
            <span>
              {LANGUAGE_META[language].label} runs on a separate sandboxed judge service, and none is configured here. Python and JavaScript run in your browser.
            </span>
          </div>
        )}

        <React.Suspense fallback={<div className="jw-notice" role="status"><p>Loading editor…</p></div>}>
          <CodeEditor
            value={code}
            onChange={onCodeChange}
            language={language}
            onRun={onRun}
            onSubmit={onSubmit}
            markers={markers}
            jumpTo={jumpTo}
          />
        </React.Suspense>

        {/* ----- Bottom panel ----- */}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the terminal panel (drag, or use the arrow keys)"
          aria-valuemin={MIN_PANEL_HEIGHT}
          aria-valuenow={panelH}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          onDoubleClick={() => setPanel(defaultPanelHeight(wide))}
          onKeyDown={onHandleKey}
          className="jw-sash"
        />
        <div style={{ height: panelH }} className="jw-panel">
          <LayoutGroup id="jw-bottom-tabs">
            <div className="jw-tabs" role="group" aria-label="Results">
              {bottomTabs.map(([key, label]) => {
                const active = bottomTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBottomTab(key)}
                    className="jw-tab jw-tab-motion"
                  >
                    {label}
                    {key === 'attempts' && <sup>{pad(attemptsForProblem.length)}</sup>}
                    {active && (
                      <motion.span
                        layoutId="jw-bottom-rule"
                        aria-hidden="true"
                        transition={TRANSITION_LAYOUT}
                        className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px bg-ink"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          <div className={`jw-panel-body ${bottomTab === 'terminal' ? 'is-term' : 'is-scroll'}`}>
            <AnimatePresence mode="wait" initial={false}>
              {bottomTab === 'terminal' && (
                <motion.div
                  key="tab-terminal"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.22, ease: EASE_PROOF } }}
                  exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_EXIT } }}
                  className="h-full"
                >
                  <Terminal
                    entries={session}
                    running={busy ? runningCommand ?? commandFor(language) : null}
                    language={language}
                    onClear={() => setSession([])}
                    onJump={jump}
                  />
                </motion.div>
              )}

              {bottomTab === 'tests' && (
                <motion.div
                  key="tab-tests"
                  variants={viewVariants}
                  initial="initial"
                  animate="enter"
                  exit="exit"
                >
                  <div className="jw-seg" role="group" aria-label="Test case">
                    {examples.map((_, i) => (
                      <button key={i} type="button" onClick={() => setSelected(i)} className={selected === i ? 'is-on' : ''}>
                        Test {pad(i + 1)}
                      </button>
                    ))}
                    <button type="button" onClick={() => setSelected('custom')} className={selected === 'custom' ? 'is-on' : ''}>
                      Custom
                    </button>
                  </div>

                  {selected === 'custom' ? (
                    <div className="jw-fields">
                      <label className="jw-field">
                        <span className="jw-label">Input · input.txt</span>
                        <textarea
                          value={customInput}
                          onChange={(e) => setCustomInput(e.target.value)}
                          spellCheck={false}
                          rows={5}
                          placeholder="Whatever your program should read"
                        />
                      </label>
                      <div className="jw-field">
                        <span className="jw-label">Output · output.txt</span>
                        <Pre bad={customRaw !== null && customRaw.kind !== 'ok'}>
                          {customRaw ? (customRaw.kind === 'ok' ? customRaw.stdout || '(no output)' : customRaw.error || customRaw.kind) : 'Press Run to see the output.'}
                        </Pre>
                      </div>
                    </div>
                  ) : examples[selected as number] ? (
                    <div className="jw-fields">
                      <div className="jw-field">
                        <span className="jw-label">Input · input.txt</span>
                        <Pre>{examples[selected as number].input}</Pre>
                      </div>
                      <div className="jw-field">
                        <span className="jw-label">Expected · output.txt</span>
                        <Pre>{examples[selected as number].output}</Pre>
                      </div>
                    </div>
                  ) : null}
                </motion.div>
              )}

              {bottomTab === 'result' && (
                <motion.div
                  key="tab-result"
                  variants={viewVariants}
                  initial="initial"
                  animate="enter"
                  exit="exit"
                >
                  <ResultPanel
                    busy={busy}
                    stopped={stopped}
                    lastAction={lastAction}
                    report={report}
                    reportKey={reportKey}
                    customRaw={customRaw}
                    queueState={queueState}
                    language={language}
                    onSwitchLanguage={() => onLanguageChange('python')}
                    onRetry={onRun}
                  />
                </motion.div>
              )}

              {bottomTab === 'attempts' && (
                <motion.div
                  key="tab-attempts"
                  variants={viewVariants}
                  initial="initial"
                  animate="enter"
                  exit="exit"
                >
                  {attemptsForProblem.length === 0 && (
                    <Notice title="Nothing submitted yet." body="Submit judges every test. Each attempt is kept here so you can compare them." />
                  )}
                  {attemptsForProblem.map((a, i) => (
                    <div key={a.id} className={`jw-attempt ${a.verdict === 'accepted' ? '' : 'bad'}`} style={{ '--i': i } as React.CSSProperties}>
                      <span className="word">{VERDICT_LABEL[a.verdict]}</span>
                      <span className="dim">{LANGUAGE_META[a.language].label}</span>
                      <span>
                        {a.passed}/{a.total}
                      </span>
                      <span className="dim">{stamp.format(a.at)}</span>
                      <button type="button" onClick={() => onRestoreAttempt(a)} className="jw-link" style={{ gridColumn: '1 / -1', justifySelf: 'start' }}>
                        Load this code
                      </button>
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </section>
    </div>
  );
};

const ResultPanel: React.FC<{
  busy: null | 'run' | 'submit' | 'custom';
  stopped: boolean;
  lastAction: null | 'run' | 'submit' | 'custom';
  report: JudgeReport | null;
  reportKey: number;
  customRaw: RawResult | null;
  queueState: { status: 'queued' | 'sending' | 'checking'; queuePosition: number } | null;
  language: Language;
  onSwitchLanguage: () => void;
  onRetry: () => void;
}> = ({ busy, stopped, lastAction, report, reportKey, customRaw, queueState, language, onSwitchLanguage, onRetry }) => {
  if (busy) {
    const title =
      busy === 'submit' && queueState
        ? queueState.status === 'queued'
          ? `In queue · Position #${queueState.queuePosition}`
          : queueState.status === 'sending'
            ? 'Sending to judge…'
            : 'Checking test cases…'
        : 'Running your code.';
    const body =
      busy === 'submit' && queueState
        ? 'Submissions are judged one by one in the order received.'
        : language === 'python'
          ? 'The first Python run starts the interpreter, which takes a few seconds. After that it is quick.'
          : 'Checking your program against the tests.';
    return <Notice loading title={title} body={body} />;
  }
  if (stopped) return <Notice title="Run stopped." body="Press Run or Submit to go again." />;

  if (lastAction === 'custom') {
    if (!customRaw) return <Notice title="No output yet." body="Run your code on the custom input and the result lands here." />;
    const ok = customRaw.kind === 'ok';
    const word = ok ? 'Finished' : customRaw.kind === 'timeout' ? 'Time limit exceeded' : customRaw.kind === 'compile' ? 'Compilation error' : 'Error';
    return (
      <div className={`jw-verdict ${ok ? 'is-ok' : 'is-bad'}`}>
        <div className="jw-verdict-head">
          <SplitReveal key={reportKey + word} as="p" className="jw-verdict-word" text={word} />
          {customRaw.timeMs > 0 && <span className="jw-label">{customRaw.timeMs} ms</span>}
        </div>
        <div style={{ marginTop: 20 }}>
          <Pre bad={!ok}>{ok ? customRaw.stdout || '(no output)' : customRaw.error || customRaw.kind}</Pre>
        </div>
      </div>
    );
  }

  if (!report) return <Notice title="No verdict yet." body="Run checks the examples. Submit judges every test, hidden ones included." />;

  // This language needs the judge service, which is not configured here.
  if (report.verdict === 'unavailable') {
    return (
      <Notice
        tone="bad"
        title={`${LANGUAGE_META[language].label} needs the judge service.`}
        body={`${report.message} Python and JavaScript run in your browser right away.`}
        action={{ label: 'Switch to Python', onClick: onSwitchLanguage }}
      />
    );
  }

  // The Python runtime could not be fetched, usually because the connection dropped.
  if (report.verdict === 'runtime_error' && /importScripts|Failed to|Could not load|NetworkError/i.test(report.message)) {
    return (
      <Notice
        tone="bad"
        title="The runtime did not load."
        body="Check your connection and try again. The runtime downloads once per visit."
        action={{ label: 'Try again', onClick: onRetry }}
      />
    );
  }

  const ok = report.verdict === 'accepted';
  return (
    <div className={`jw-verdict ${ok ? 'is-ok' : 'is-bad'}`}>
      <div className="jw-verdict-head">
        <SplitReveal key={reportKey} as="p" className="jw-verdict-word" text={VERDICT_LABEL[report.verdict]} />
        <span className="jw-score">
          <span className="sr-only">{report.passed} of {report.total} passed</span>
          <span aria-hidden="true">
            {report.passed}
            <i>/</i>
            {report.total}
          </span>
        </span>
      </div>
      <p className="jw-verdict-msg">{report.message}</p>

      <Tape key={reportKey} outcomes={report.outcomes} />

      <ol className="jw-ledger" key={`l${reportKey}`}>
        {report.outcomes.map((o, i) => (
          <li key={o.index} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
            <div className={`jw-ledger-row ${o.passed ? '' : 'bad'}`}>
              <span className="mark" aria-hidden="true">
                {o.passed ? '✓' : '✕'}
              </span>
              <span className="name">
                {o.hidden ? 'Hidden' : 'Test'} {pad(o.index)}
                <span className="sr-only">{o.passed ? ', passed' : ', failed'}</span>
              </span>
              <span className="ms">{o.timeMs} ms</span>
            </div>
            {!o.hidden && !o.passed && (
              <div className="jw-diff">
                <div className="jw-field">
                  <span className="jw-label">Input</span>
                  <Pre>{o.input}</Pre>
                </div>
                <div className="jw-field">
                  <span className="jw-label">Expected</span>
                  <Pre>{o.expected}</Pre>
                </div>
                <div className="jw-field">
                  <span className="jw-label">Got</span>
                  <Pre bad>{o.error ?? (o.actual || '(no output)')}</Pre>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};
