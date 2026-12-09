import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useProgressData } from '@/lib/ProgressProvider';
import { ProblemList } from './components/ProblemList';
import { LearnPanel } from './components/LearnPanel';
import { SolveView } from './components/SolveView';
import { Scramble } from '@/ui/Scramble';
import { TRANSITION_LAYOUT, viewVariants } from '@/ui/motion';
import { PROBLEMS, SANDBOX, getProblem } from './data/problems';
import { defaultStarter } from './engine/harness';
import { recommendNext } from './recommend';
import { SubmissionsPanel } from './components/SubmissionsPanel';
import {
  loadDraft,
  loadLastLanguage,
  saveDraft,
  saveLastLanguage,
  solvedProblemIds,
  type Attempt,
} from './storage';
import type { JudgeProblem, Language } from './types';
import './judge.css';

type View = 'problems' | 'learn' | 'solve' | 'submissions';

const SECTIONS: { id: View | 'sandbox'; label: string }[] = [
  { id: 'problems', label: 'Problems' },
  { id: 'learn', label: 'Lessons' },
  { id: 'submissions', label: 'Submissions' },
  { id: 'sandbox', label: 'Sandbox' },
];

/** Four corner marks that pull inward (leave wide mode) or push outward (enter it). */
const Corners: React.FC<{ inward: boolean }> = ({ inward }) => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
    {inward ? (
      <path d="M4.5 1v3.5H1M7.5 1v3.5H11M4.5 11V7.5H1M7.5 11V7.5H11" />
    ) : (
      <path d="M1 4.5V1h3.5M11 4.5V1H7.5M1 7.5V11h3.5M11 7.5V11H7.5" />
    )}
  </svg>
);

export const JudgeWorkspace: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('problem');
  const linked = requested ? getProblem(requested) : undefined;

  // A link such as /practice?problem=gcd opens that problem straight away.
  const [view, setView] = useState<View>(linked ? 'solve' : 'problems');
  const [problemId, setProblemId] = useState<string>(linked?.id ?? PROBLEMS[0].id);
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(() => loadLastLanguage('python'));
  const { attempts, recordAttempt } = useProgressData();
  const [code, setCode] = useState('');
  const [loadNonce, setLoadNonce] = useState(0);

  /*
   * Wide screen mode uses the browser Fullscreen API instead of trying to
   * fake fullscreen with negative margins and viewport measurements.
   *
   * The workspace itself becomes the fullscreen element, so the site's
   * header/footer are outside the fullscreen tree and are not rendered while
   * wide mode is active. Escape exits fullscreen through the browser, and the
   * fullscreenchange event keeps React state in sync.
   */
  const [wide, setWide] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Wide mode only applies to the coding area, not to the problem list or the lessons.
  const wideActive = wide && view === 'solve';

  const toggleWide = async () => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    if (document.fullscreenElement === wrap) {
      await document.exitFullscreen();
      return;
    }

    try {
      await wrap.requestFullscreen();
    } catch {
      // Fullscreen can be rejected by the browser/user settings.
      setWide(false);
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      const isThisWorkspaceFullscreen = document.fullscreenElement === wrapRef.current;
      setWide(isThisWorkspaceFullscreen);
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // If the user navigates away from the solve view while fullscreen is active,
  // leave fullscreen so the other practice screens behave normally.
  useEffect(() => {
    if (!wideActive && document.fullscreenElement === wrapRef.current) {
      void document.exitFullscreen();
    }
  }, [wideActive]);

  useEffect(() => {
    if (wideActive) {
      wrapRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [wideActive]);

  const problem: JudgeProblem = problemId === SANDBOX.id ? SANDBOX : getProblem(problemId) ?? PROBLEMS[0];
  // A problem only offers the languages it supports; fall back to its first one.
  const language: Language = problem.languages.includes(preferredLanguage) ? preferredLanguage : problem.languages[0];
  const starter = problem.starters[language] ?? defaultStarter(language);
  const solved = useMemo(() => solvedProblemIds(attempts), [attempts]);
  const recommendation = useMemo(() => recommendNext(PROBLEMS, attempts), [attempts]);

  // Load the saved draft, or the starter, whenever the problem or language changes.
  useEffect(() => {
    setCode(loadDraft(problem.id, language) ?? starter);
    // starter is derived from problem and language, so those are the real dependencies.
    // loadNonce forces a reload when the same problem is reopened, for example via "Try it".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem.id, language, loadNonce]);

  const openProblem = useCallback((id: string) => {
    setProblemId(id);
    setView('solve');
    setLoadNonce((n) => n + 1);
  }, []);

  // The address can change while this page is open, for example from the dashboard.
  useEffect(() => {
    if (requested && getProblem(requested) && !(view === 'solve' && problemId === requested)) openProblem(requested);
    // Only a change of the requested problem should open one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  const backToProblems = () => {
    setView('problems');
    if (requested) setSearchParams({}, { replace: true });
  };

  const handleLanguageChange = (next: Language) => {
    setPreferredLanguage(next);
    saveLastLanguage(next);
  };

  const handleCodeChange = (next: string) => {
    setCode(next);
    saveDraft(problem.id, language, next);
  };

  const handleTry = (lang: Language, text: string) => {
    saveDraft(SANDBOX.id, lang, text);
    setProblemId(SANDBOX.id);
    setPreferredLanguage(lang);
    saveLastLanguage(lang);
    setView('solve');
    setLoadNonce((n) => n + 1);
  };

  const handleAttempt = (attempt: Attempt) => recordAttempt(attempt);

  const handleRestore = (attempt: Attempt) => {
    saveDraft(attempt.problemId, attempt.language, attempt.code);
    setPreferredLanguage(attempt.language);
    saveLastLanguage(attempt.language);
    setLoadNonce((n) => n + 1);
  };

  const activeTab = view === 'solve' && problemId === SANDBOX.id ? 'sandbox' : view;
  const isSandbox = problemId === SANDBOX.id;

  const folio =
    view === 'solve'
      ? isSandbox || !problem.code
        ? problem.title
        : `№ ${problem.code}`
      : view === 'learn'
        ? 'Lessons'
        : view === 'submissions'
          ? 'Submissions'
          : 'The problem set';
  return (
    <div ref={wrapRef} className={`jw tone-night ${wideActive ? 'is-wide' : ''}`}>
      <header className="jw-bar">
        <div className="jw-bar-l">
          {view === 'solve' && (
            <button type="button" onClick={backToProblems} className="jw-link">
              <span aria-hidden="true">←</span> Problems
            </button>
          )}
          {view === 'problems' ? (
            <h1 className="jw-folio m-0">Coding practice</h1>
          ) : (
            <span className={`jw-folio ${view === 'solve' ? 'max-sm:hidden' : ''}`}>{folio}</span>
          )}
        </div>

        <LayoutGroup id="jw-nav">
          <nav className="jw-nav" aria-label="Coding sections">
            {SECTIONS.map((s) => {
              const active = activeTab === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={active}
                  className="jw-tab-motion"
                  onClick={() => {
                    if (s.id === 'sandbox') handleTry(language, loadDraft(SANDBOX.id, language) ?? defaultStarter(language));
                    else if (s.id === 'problems') backToProblems();
                    else setView(s.id as View);
                  }}
                >
                  <Scramble text={s.label} />
                  {active && (
                    <motion.span
                      layoutId="jw-nav-rule"
                      aria-hidden="true"
                      transition={TRANSITION_LAYOUT}
                      className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px bg-ink"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </LayoutGroup>

        <div className="jw-bar-r">
          {view === 'solve' && (
            <button
              type="button"
              onClick={toggleWide}
              aria-pressed={wide}
              title={wide ? 'Leave wide screen mode (Esc)' : 'Wide screen mode: editor and terminal across the whole window'}
              className="jw-link"
            >
              <Corners inward={wide} />
              <span>{wide ? 'Exit wide' : 'Wide'}</span>
            </button>
          )}
          <div className="jw-tally">
            <span className="sr-only">
              {solved.size} of {PROBLEMS.length} problems solved
            </span>
            <span className="jw-tally-n" aria-hidden="true">
              {solved.size}
              <i>/</i>
              {PROBLEMS.length}
            </span>
            <span className="jw-label" aria-hidden="true">
              solved
            </span>
          </div>
        </div>
      </header>

      <div className="jw-stage">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view === 'solve' ? `solve:${problem.id}` : view}
            variants={viewVariants}
            initial="initial"
            animate="enter"
            exit="exit"
            className="jw-view"
          >
            {view === 'problems' && (
              <ProblemList problems={PROBLEMS} attempts={attempts} recommendation={recommendation} onOpen={(p) => openProblem(p.id)} />
            )}

            {view === 'learn' && <LearnPanel onTry={handleTry} onOpenProblem={openProblem} />}

            {view === 'solve' && (
              <SolveView
                key={problem.id}
                problem={problem}
                language={language}
                onLanguageChange={handleLanguageChange}
                code={code}
                onCodeChange={handleCodeChange}
                starter={starter}
                attempts={attempts}
                onAttempt={handleAttempt}
                onRestoreAttempt={handleRestore}
                wide={wideActive}
              />
            )}
            {view === 'submissions' && (
              <SubmissionsPanel
                attempts={attempts}
                onOpenProblem={openProblem}
                onRestoreAttempt={handleRestore}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
