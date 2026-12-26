
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, MotionConfig, motion, useMotionValueEvent, useScroll } from 'motion/react';

import { KaTeX } from './components/KaTeX.tsx';
import { expressionToTex } from './lib/tex.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AccountMenu } from './auth/AccountMenu.tsx';
import { Breadcrumb } from './components/Breadcrumb.tsx';
import { Footer } from './components/Footer.tsx';
import { MobileNav } from './components/MobileNav.tsx';
import { Landing } from './components/Landing.tsx';

import { Scramble } from './ui/Scramble.tsx';
import { PageCursor } from './ui/PageCursor.tsx';
import DraftingField from './ui/DraftingField.tsx';
import { SmoothScroll, scrollToTop } from './ui/SmoothScroll.tsx';
import { RouteCurtain } from './ui/RouteCurtain.tsx';
import { ScrollStage } from './ui/ScrollStage.tsx';
import { CommandIndex } from './ui/CommandIndex.tsx';
import { TRANSITION_LAYOUT, pageVariants } from './ui/motion.ts';

import { getLesson, getTrack, nextIncompleteLesson } from './data/mathLessons.ts';
import { NAV_GROUPS, sectionTabsFor } from './lib/navGroups.ts';
import { useProgressData } from './lib/ProgressProvider.tsx';
import { BreaklineModal } from './components/BreaklineModal.tsx';

import {
  fromState,
  graphPath,
  lessonPath,
  PAGE_PATHS,
  resolveRoute,
  type AppTab,
  type NavFrom,
} from './lib/routes.ts';

import {
  applyTone,
  isInstrument,
  loadTone,
  saveTone,
  toneFor,
  type Tone,
} from './lib/tone.ts';

import { FirstSnow } from './snow/FirstSnow.tsx';
import { SnowCaption } from './snow/SnowCaption.tsx';

import {
  captionSeenThisSession,
  initialSnow,
  markCaptionSeen,
  prefersReducedMotion,
  saveSnowChoice,
} from './snow/snowPrefs.ts';

// Lazy-loaded pages
const AuthPage = React.lazy(() =>
  import('./auth/AuthPage.tsx').then(({ AuthPage }) => ({ default: AuthPage }))
);

const Dashboard = React.lazy(() =>
  import('./components/Dashboard.tsx').then(({ Dashboard }) => ({ default: Dashboard }))
);

const LeaderboardPage = React.lazy(() =>
  import('./components/LeaderboardPage.tsx').then(({ LeaderboardPage }) => ({ default: LeaderboardPage }))
);

const ProfilePage = React.lazy(() =>
  import('./components/profile/ProfilePage.tsx').then(({ ProfilePage }) => ({ default: ProfilePage }))
);

const LearnOverview = React.lazy(() =>
  import('./components/lessons/LearnOverview.tsx').then(({ LearnOverview }) => ({ default: LearnOverview }))
);

const LessonPage = React.lazy(() =>
  import('./components/lessons/LessonPage.tsx').then(({ LessonPage }) => ({ default: LessonPage }))
);

const FormulaReference = React.lazy(() =>
  import('./components/FormulaReference.tsx').then(({ FormulaReference }) => ({ default: FormulaReference }))
);

const GraphingLab = React.lazy(() =>
  import('@/modules/graphing/GraphingLab.tsx')
);

const GeometryCalculator = React.lazy(() =>
  import('./components/GeometryCalculator.tsx').then(({ GeometryCalculator }) => ({ default: GeometryCalculator }))
);

const CodeLearningSpace = React.lazy(() =>
  import('./components/CodeLearningSpace.tsx').then(({ CodeLearningSpace }) => ({ default: CodeLearningSpace }))
);

export type { AppTab } from './lib/routes.ts';
export type { Tone } from './lib/tone.ts';

// Switch the surface before the browser paints,
// so a page never shows for a frame in the wrong tone.
const useSurfaceEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Opens a track at the first lesson the learner has not finished. */
const TrackRedirect: React.FC<{ trackId: string }> = ({ trackId }) => {
  const { doneLessons } = useProgressData();
  const track = getTrack(trackId);

  const target =
    track &&
    (nextIncompleteLesson((id) => doneLessons.has(id), track) ??
      track.lessons[0]);

  return (
    <Navigate
      to={target ? lessonPath(target.trackId, target.slug) : PAGE_PATHS.curriculum}
      replace
    />
  );
};

/** Pages that are not tied to one address of their own go to their parent. */
const pathForTab = (tab: AppTab): string => {
  if (tab === 'lesson' || tab === 'track') return PAGE_PATHS.curriculum;
  if (tab === 'profile') return PAGE_PATHS.dashboard;
  return PAGE_PATHS[tab];
};

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const route = resolveRoute(location.pathname);
  const activeTab = route?.tab ?? null;

  const setActiveTab = useCallback(
    (tab: AppTab) => navigate(pathForTab(tab)),
    [navigate]
  );

  const mainRef = useRef<HTMLElement>(null);
  const progressCircleRef = useRef<SVGCircleElement>(null);
  const [indexOpen, setIndexOpen] = useState(false);
  const [breaklineOpen, setBreaklineOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIndexOpen((v) => !v);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return;
        e.preventDefault();
        setIndexOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scroll state
  const { scrollY, scrollYProgress } = useScroll();
  const [scrolled, setScrolled] = useState(false);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    const next = latest > 24;
    if (next !== scrolled) setScrolled(next);
  });

  useMotionValueEvent(scrollYProgress, 'change', (p) => {
    const circle = progressCircleRef.current;
    if (!circle) return;
    const circumference = 2 * Math.PI * 9;
    circle.style.strokeDashoffset = String(circumference * (1 - Math.min(1, Math.max(0, p))));
  });

  // When the old page has finished leaving,
  // reset scroll and hand focus to the new page.
  const handleExitComplete = useCallback(() => {
    scrollToTop();
    mainRef.current?.focus({ preventScroll: true });
  }, []);

  // Theme management
  const [preferredTone, setPreferredTone] = useState<Tone>(
    () => loadTone('paper')
  );

  const changeTone = (next: Tone) => {
    setPreferredTone(next);
    saveTone(next);
  };

  const tone = toneFor(activeTab, preferredTone);
  // Snow management
  const [snow, setSnow] = useState<boolean>(
    () => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('winter') === '1')
  );

  const [showCaption, setShowCaption] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      !prefersReducedMotion() &&
      !captionSeenThisSession()
  );

  const finishCaption = useCallback(() => {
    markCaptionSeen();
    setShowCaption(false);
  }, []);

  const changeSnow = (next: boolean) => {
    setSnow(next);
    saveSnowChoice(next);
  };

  useSurfaceEffect(() => {
    applyTone(tone);
  }, [tone]);

  // Graph expressions travel in the address.
  const graphExpressions = searchParams.getAll('expr');

  // Where the learner came from.
  const backLink = (location.state as { from?: NavFrom } | null)?.from;

  // Current graph expression.
  const [liveExpression, setLiveExpression] = useState<string>('');

  const handlePlotInGraphing = (expression: string) => {
    navigate(graphPath([expression]), {
      state: fromState(PAGE_PATHS.reference, 'Formulas'),
    });
  };

  if (activeTab === null) {
    return <Navigate to="/" replace />;
  }

  const lesson =
    route?.tab === 'lesson' && route.trackId && route.lessonSlug
      ? getLesson(route.trackId, route.lessonSlug)
      : undefined;

  const lessonCrumbs = lesson
    ? {
      trackTitle: getTrack(lesson.trackId)?.title ?? '',
      lessonTitle: lesson.title,
    }
    : undefined;

  // Moving between lessons is a page change.
  const pageKey =
    activeTab === 'lesson' || activeTab === 'profile'
      ? location.pathname
      : activeTab;

  const showReadingProgress =
    !isInstrument(activeTab) &&
    activeTab !== 'login' &&
    activeTab !== 'signup';

  return (
    <MotionConfig reducedMotion="user">

      {/* Application shell */}
      <div
        className={`
          app-shell
          tone-${tone}
          ${snow ? 'is-snow' : ' '}
          relative isolate
          flex min-h-screen flex-col
          overflow-x-clip
          bg-canvas text-ink
          transition-colors duration-500 ease-(--ease)
        `}
      >

        {/* Living mathematical drafting background.
            Positioned behind all application content. */}
        <DraftingField />

        {/* Inertial scrolling on reading pages only. */}
        <SmoothScroll enabled={!isInstrument(activeTab)} />

        {/* Custom cursor */}
        <PageCursor />

        {/* Architectural route transition curtain */}
        <RouteCurtain pageKey={pageKey} activeTab={activeTab} />

        {/* Accessibility */}
        <a
          href="#main"
          className="
            sr-only
            focus:not-sr-only
            focus:fixed focus:left-3 focus:top-3 focus:z-100
            focus:bg-accent
            focus:px-4 focus:py-2
            focus:font-label focus:text-[0.6875rem]
            focus:uppercase focus:tracking-widest
            focus:text-accent-ink
          "
        >
          Skip to content
        </a>

        {/* ============================================================
            Masthead (morphs into a centered floating dock with scroll ring)
            ============================================================ */}
        <header
          className={`sticky top-0 z-50 transition-all duration-500 ease-(--ease) ${activeTab === 'overview' ? 'tone-night -mb-14' : ''
            } ${scrolled && activeTab !== 'code'
              ? 'pointer-events-none sm:px-4 sm:pt-3'
              : `h-14 border-b ${activeTab === 'overview' && !scrolled ? 'border-white/10 bg-transparent' : 'bg-canvas'} ${scrolled ? 'border-ink/25' : activeTab === 'overview' ? '' : 'border-line'}`
            }`}
        >
          <div
            className={`pointer-events-auto flex h-14 items-center justify-between gap-3 transition-all duration-500 ease-(--ease) ${scrolled && activeTab !== 'code'
              ? 'mx-auto max-w-240 border border-ink/20 bg-canvas/95 px-4 shadow-none backdrop-blur-sm sm:px-6'
              : 'container-shell'
              }`}
          >

            {/* Logo + Circular Scroll Ring */}
            <Link
              to={PAGE_PATHS.overview}
              className="group flex shrink-0 items-center gap-2.5"
              title="Uzbit home"
            >
              <span className="relative grid h-6 w-6 place-items-center" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-6 w-6 -rotate-90">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.25" />
                  <circle
                    ref={progressCircleRef}
                    cx="12"
                    cy="12"
                    r="9"
                    fill="none"
                    stroke="rgb(var(--accent))"
                    strokeWidth="1.5"
                    strokeDasharray={2 * Math.PI * 9}
                    strokeDashoffset={2 * Math.PI * 9}
                  />
                </svg>
                <span className="snow-dust absolute h-1.5 w-1.5 bg-accent transition-transform duration-500 ease-(--ease) group-hover:rotate-90 group-hover:scale-110" />
              </span>
              <span
                className="
                  display text-[1.6rem] leading-none
                  transition-transform duration-500 ease-(--ease)
                  group-active:scale-[0.97]
                "
              >
                Uzbit
              </span>
            </Link>

            {/* Main navigation */}
            <LayoutGroup id="masthead-nav">
              <nav
                aria-label="Main"
                className="hidden min-w-0 items-center sm:flex"
              >
                {NAV_GROUPS.map((group, index) => {
                  const active = group.tabs.includes(activeTab);

                  return (
                    <Link
                      key={group.id}
                      to={pathForTab(group.tabs[0])}
                      aria-current={active ? 'page' : undefined}
                      className="tab tab-motion h-14"
                    >
                      <span
                        aria-hidden="true"
                        className="
                          hidden text-[0.5625rem]
                          tabular-nums text-muted lg:inline
                        "
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>

                      <Scramble text={group.label} />

                      {active && (
                        <motion.span
                          layoutId="masthead-nav-rule"
                          aria-hidden="true"
                          transition={TRANSITION_LAYOUT}
                          className="
                            pointer-events-none absolute
                            inset-x-0 bottom-0 h-px bg-ink
                          "
                        />
                      )}
                    </Link>
                  );
                })}
              </nav>
            </LayoutGroup>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBreaklineOpen(true)}
                aria-label="Play Breakline"
                title="Breakline"
                className="group hidden h-[26px] w-[26px] cursor-pointer items-center justify-center border border-line/70 text-muted transition-colors hover:border-accent/60 hover:text-ink sm:inline-flex"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  aria-hidden="true"
                >
                  {/* x-axis */}
                  <line x1="1" y1="12" x2="15" y2="12" stroke="currentColor" strokeWidth="1.2" />
                  {/* tiny spike */}
                  <path d="M9.5 12L11.5 8.5L13.5 12" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
                  {/* Uzbit cube jumping — turns vermilion on hover */}
                  <rect
                    x="2.5"
                    y="4"
                    width="4"
                    height="4"
                    className="fill-current transition-colors group-hover:fill-accent"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setIndexOpen(true)}
                title="Open site command index (Ctrl+K or /)"
                className="hidden items-center gap-2 border border-line px-2.5 py-1 font-label text-[0.6rem] uppercase tracking-[0.12em] text-muted transition-colors hover:border-ink/40 hover:text-ink md:inline-flex"
              >
                <span>Index</span>
                <span aria-hidden="true" className="text-muted">⌘K</span>
              </button>
              <AccountMenu />
            </div>
          </div>

          {/* Reading progress (hidden when morphed into floating pill, which uses the logo ring) */}
          {showReadingProgress && (!scrolled || activeTab === 'code') && (
            <motion.span
              aria-hidden="true"
              style={{ scaleX: scrollYProgress }}
              className="
                pointer-events-none absolute
                inset-x-0 -bottom-px h-px
                origin-left bg-accent/80
              "
            />
          )}
        </header>

        {/* Breadcrumb and section navigation */}
        <Breadcrumb
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          graphExpression={liveExpression || graphExpressions[0]}
          lesson={lessonCrumbs}
          sectionTabs={sectionTabsFor(activeTab)}
        />

        {/* ============================================================
            Main content
            ============================================================ */}
        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          style={{ outline: 'none' }}
          className="relative z-10 flex w-full max-w-none flex-1 flex-col p-0"
        >
          <ErrorBoundary onHome={() => setActiveTab('overview')}>
            <AnimatePresence
              mode="wait"
              initial={false}
              onExitComplete={handleExitComplete}
            >
              <motion.div
                key={pageKey}
                variants={pageVariants}
                initial="initial"
                animate="enter"
                exit="exit"
                className="flex flex-1 flex-col"
              >
                <React.Suspense
                  fallback={
                    <div
                      role="status"
                      className="label py-24 text-center"
                    >
                      Loading page…
                    </div>
                  }
                >
                  <ScrollStage pageKey={pageKey} enabled={activeTab !== 'overview' && !isInstrument(activeTab)}>

                    {/* Landing */}
                    {activeTab === 'overview' && <Landing />}

                    {/* Dashboard */}
                    {activeTab === 'dashboard' && <Dashboard />}

                    {/* Leaderboard */}
                    {activeTab === 'leaderboard' && <LeaderboardPage />}

                    {/* Profile */}
                    {activeTab === 'profile' && route?.username && (
                      <ProfilePage username={route.username} />
                    )}

                    {/* Authentication */}
                    {activeTab === 'login' && <AuthPage mode="login" />}
                    {activeTab === 'signup' && <AuthPage mode="signup" />}

                    {/* Curriculum */}
                    {activeTab === 'curriculum' && <LearnOverview />}

                    {/* Track redirect */}
                    {activeTab === 'track' && route?.trackId && (
                      <TrackRedirect trackId={route.trackId} />
                    )}

                    {/* Individual lesson */}
                    {activeTab === 'lesson' &&
                      route?.trackId &&
                      route.lessonSlug && (
                        <LessonPage
                          trackId={route.trackId}
                          slug={route.lessonSlug}
                        />
                      )}

                    {/* Formula reference */}
                    {activeTab === 'reference' && (
                      <FormulaReference
                        onPlotInGraphing={handlePlotInGraphing}
                      />
                    )}

                    {/* ==================================================
                      Graphing laboratory (full-bleed dark studio)
                      ================================================== */}
                    {activeTab === 'graphing' && (
                      <div className="tone-night flex flex-1 flex-col bg-canvas text-ink">
                        <header className="border-b border-line bg-slate-950 py-5">
                          <div className="container-shell flex flex-wrap items-end justify-between gap-4">
                            <div className="flex flex-col gap-2">
                              {backLink && (
                                <Link
                                  to={backLink.path}
                                  className="group label link self-start text-ink!"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="btn-arrow btn-arrow-left"
                                  >
                                    ←
                                  </span>
                                  {' '}Back to {backLink.label}
                                </Link>
                              )}
                              <p className="label text-accent">Explore / Graph</p>
                              <h1 className="display text-[clamp(1.9rem,3.4vw,2.9rem)] leading-none">
                                Graph a function
                              </h1>
                            </div>

                            <div className="flex flex-col gap-1.5 md:items-end">
                              <span className="label">Current function</span>
                              <span className="border-b border-ink/35 pb-1 text-[1.05rem] tabular-nums">
                                <KaTeX
                                  math={expressionToTex(
                                    liveExpression ||
                                    graphExpressions[0] ||
                                    ''
                                  )}
                                />
                              </span>
                            </div>
                          </div>
                        </header>

                        {/* Edge-to-edge graphing instrument */}
                        <div className="h-[calc(100dvh-10rem)] min-h-160 w-full overflow-hidden bg-panel">
                          <GraphingLab
                            theme="dark"
                            initialExpressions={graphExpressions}
                            onPrimaryExpressionChange={setLiveExpression}
                          />
                        </div>
                      </div>
                    )}

                    {/* ==================================================
                      Geometry calculator (full-bleed dark 3D studio)
                      ================================================== */}
                    {activeTab === 'geometry' && (
                      <div className="tone-night flex flex-1 flex-col bg-canvas text-ink">
                        <header className="border-b border-line bg-slate-950 py-5">
                          <div className="container-shell flex flex-wrap items-end justify-between gap-4">
                            <div className="flex flex-col gap-2">
                              <p className="label text-accent">Explore / Geometry</p>
                              <h1 className="display text-[clamp(1.9rem,3.4vw,2.9rem)] leading-none">
                                Geometry calculator
                              </h1>
                            </div>
                            <p className="max-w-[44ch] text-[0.92rem] text-muted">
                              Areas, volumes and lengths for flat shapes and solids. Drag to orbit and click any dimension to rescale.
                            </p>
                          </div>
                        </header>

                        <div className="container-shell py-8">
                          <GeometryCalculator />
                        </div>
                      </div>
                    )}

                    {/* Coding workspace */}
                    {activeTab === 'code' && <CodeLearningSpace />}

                  </ScrollStage>
                </React.Suspense>
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>

        {/* ============================================================
            Footer and global interactions
            ============================================================ */}

        <Footer
          tone={preferredTone}
          onToneChange={changeTone}
          snow={snow}
          onSnowChange={changeSnow}
        />

        {/* Snowfall */}
        {snow && <FirstSnow calm={isInstrument(activeTab)} />}

        {/* Snow caption */}
        {snow && showCaption && (
          <SnowCaption onDone={finishCaption} />
        )}

        {/* Mobile navigation */}
        <MobileNav
          groups={NAV_GROUPS}
          activeTab={activeTab}
          onSelect={setActiveTab}
        />

        {/* Global command index (⌘K / /) */}
        <CommandIndex
          open={indexOpen}
          onClose={() => setIndexOpen(false)}
          tone={preferredTone}
          onToggleTone={changeTone}
        />

        <BreaklineModal 
          open={breaklineOpen} 
          onClose={() => setBreaklineOpen(false)} 
        />

      </div>
    </MotionConfig>
  );
}
