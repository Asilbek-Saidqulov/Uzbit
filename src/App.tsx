import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, MotionConfig, motion, useMotionValueEvent, useScroll } from 'motion/react';
import { KaTeX } from './components/KaTeX.tsx';
import { expressionToTex } from './lib/tex.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AccountMenu } from './auth/AccountMenu.tsx';
import { AuthPage } from './auth/AuthPage.tsx';
import GraphingLab from '@/modules/graphing/GraphingLab.tsx';
import { GeometryCalculator } from './components/GeometryCalculator.tsx';
import { CodeLearningSpace } from './components/CodeLearningSpace.tsx';
import { FormulaReference } from './components/FormulaReference.tsx';
import { Breadcrumb } from './components/Breadcrumb.tsx';
import { Footer } from './components/Footer.tsx';
import { MobileNav } from './components/MobileNav.tsx';
import { PageHead } from './components/PageHead.tsx';
import { Landing } from './components/Landing.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { LeaderboardPage } from './components/LeaderboardPage.tsx';
import { ProfilePage } from './components/profile/ProfilePage.tsx';
import { LearnOverview } from './components/lessons/LearnOverview.tsx';
import { LessonPage } from './components/lessons/LessonPage.tsx';
import { Scramble } from './ui/Scramble.tsx';
import { TRANSITION_LAYOUT, pageVariants } from './ui/motion.ts';
import { getLesson, getTrack, nextIncompleteLesson } from './data/mathLessons.ts';
import { NAV_GROUPS, sectionTabsFor } from './lib/navGroups.ts';
import { useProgressData } from './lib/ProgressProvider.tsx';
import {
  fromState,
  graphPath,
  lessonPath,
  PAGE_PATHS,
  resolveRoute,
  type AppTab,
  type NavFrom,
} from './lib/routes.ts';
import { applyTone, isInstrument, loadTone, saveTone, toneFor, type Tone } from './lib/tone.ts';
import { FirstSnow } from './snow/FirstSnow.tsx';
import { SnowCaption } from './snow/SnowCaption.tsx';
import { captionSeenThisSession, initialSnow, markCaptionSeen, prefersReducedMotion, saveSnowChoice } from './snow/snowPrefs.ts';

export type { AppTab } from './lib/routes.ts';
export type { Tone } from './lib/tone.ts';

// Switch the surface before the browser paints, so a page never shows for a frame in the wrong tone.
const useSurfaceEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Opens a track at the first lesson the learner has not finished. */
const TrackRedirect: React.FC<{ trackId: string }> = ({ trackId }) => {
  const { doneLessons } = useProgressData();
  const track = getTrack(trackId);
  const target = track && (nextIncompleteLesson((id) => doneLessons.has(id), track) ?? track.lessons[0]);
  return <Navigate to={target ? lessonPath(target.trackId, target.slug) : PAGE_PATHS.curriculum} replace />;
};

/** Pages that are not tied to one address of their own (lessons and tracks) go to their parent. */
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
  const setActiveTab = useCallback((tab: AppTab) => navigate(pathForTab(tab)), [navigate]);

  const { scrollY, scrollYProgress } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (latest) => {
    const next = latest > 16;
    if (next !== scrolled) setScrolled(next);
  });

  // Scroll to the top whenever the page changes.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  // Reading pages follow the reader's choice (paper or night). Instruments are always night.
  const [preferredTone, setPreferredTone] = useState<Tone>(() => loadTone('paper'));
  const changeTone = (next: Tone) => {
    setPreferredTone(next);
    saveTone(next);
  };
  const tone = toneFor(activeTab, preferredTone);

  // The first snow: on in winter, off whenever the reader says so.
  const [snow, setSnow] = useState<boolean>(() => (typeof window === 'undefined' ? false : initialSnow()));
  // Every visit opens with the squall; the one-line caption shows once per session.
  const [showCaption, setShowCaption] = useState<boolean>(() => typeof window !== 'undefined' && !prefersReducedMotion() && !captionSeenThisSession());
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

  // Plotted expressions travel in the address: /explore/graph?expr=...&expr=...
  const graphExpressions = searchParams.getAll('expr');
  // Where the learner came from, so the graph can offer a way back.
  const backLink = (location.state as { from?: NavFrom } | null)?.from;
  // What the graph currently shows; display only, so it never re-adds rows in the graph.
  const [liveExpression, setLiveExpression] = useState<string>('');

  const handlePlotInGraphing = (expression: string) => {
    navigate(graphPath([expression]), { state: fromState(PAGE_PATHS.reference, 'Formulas') });
  };

  if (activeTab === null) {
    return <Navigate to="/" replace />;
  }

  const lesson = route?.tab === 'lesson' && route.trackId && route.lessonSlug ? getLesson(route.trackId, route.lessonSlug) : undefined;
  const lessonCrumbs = lesson ? { trackTitle: getTrack(lesson.trackId)?.title ?? '', lessonTitle: lesson.title } : undefined;
  // Moving between lessons is a page change, so it gets a fresh page.
  const pageKey = activeTab === 'lesson' || activeTab === 'profile' ? location.pathname : activeTab;
  const showReadingProgress = !isInstrument(activeTab) && activeTab !== 'login' && activeTab !== 'signup';

  return (
    <MotionConfig reducedMotion="user">
      <div className={`tone-${tone} relative flex min-h-screen flex-col overflow-x-clip bg-canvas text-ink transition-colors duration-500 ease-[var(--ease)]`}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-ink"
        >
          Skip to content
        </a>

        {/* Masthead */}
        <header
          className={`sticky top-0 z-50 h-14 border-b bg-canvas transition-colors duration-500 ease-[var(--ease)] ${
            scrolled ? 'border-ink/25' : 'border-line'
          }`}
        >
          <div className="container-shell flex h-full items-center justify-between gap-3">
            <Link to={PAGE_PATHS.overview} className="group flex shrink-0 items-baseline" title="Uzbit home">
              <span className="display text-[1.7rem] leading-none transition-transform duration-500 ease-[var(--ease)] group-active:scale-[0.97]">
                Uzbit
              </span>
              <span
                aria-hidden="true"
                className="snow-dust ml-[3px] inline-block h-[7px] w-[7px] bg-accent transition-transform duration-700 ease-[var(--ease)] group-hover:rotate-90 group-hover:scale-110"
              />
            </Link>

            {/* Main navigation (phones use the bottom bar instead) */}
            <LayoutGroup id="masthead-nav">
              <nav aria-label="Main" className="hidden min-w-0 items-center sm:flex">
                {NAV_GROUPS.map((group) => {
                  const active = group.tabs.includes(activeTab);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      aria-label={group.label}
                      onClick={() => setActiveTab(group.tabs[0])}
                      aria-current={active ? 'page' : undefined}
                      className="tab tab-motion h-14"
                    >
                      <Scramble text={group.label} />
                      {active && (
                        <motion.span
                          layoutId="masthead-nav-rule"
                          aria-hidden="true"
                          transition={TRANSITION_LAYOUT}
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </LayoutGroup>

            <AccountMenu />
          </div>

          {/* Razor-thin reading progress hairline on long-form pages */}
          {showReadingProgress && (
            <motion.span
              aria-hidden="true"
              style={{ scaleX: scrollYProgress }}
              className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px origin-left bg-accent/80"
            />
          )}
        </header>

        {/* Where you are, and the tools in this section */}
        <Breadcrumb
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          graphExpression={liveExpression || graphExpressions[0]}
          lesson={lessonCrumbs}
          sectionTabs={sectionTabsFor(activeTab)}
        />

        <main
          id="main"
          className={
            activeTab === 'code'
              ? 'relative z-10 flex w-full max-w-none flex-1 flex-col p-0'
              : 'container-shell relative z-10 flex w-full flex-1 flex-col gap-10 py-8 lg:py-12'
          }
        >
          <ErrorBoundary onHome={() => setActiveTab('overview')}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={pageKey}
                variants={pageVariants}
                initial="initial"
                animate="enter"
                exit="exit"
                className="flex flex-1 flex-col"
              >
                {activeTab === 'overview' && <Landing />}

                {activeTab === 'dashboard' && <Dashboard />}

                {activeTab === 'leaderboard' && (
                  <div className="flex flex-col gap-10">
                    <PageHead kicker="Standings" title="Leaderboard">
                      All-time rankings from server-verified coding solves and completed lessons.
                    </PageHead>
                    <LeaderboardPage />
                  </div>
                )}

                {activeTab === 'profile' && route?.username && <ProfilePage username={route.username} />}

                {activeTab === 'login' && <AuthPage mode="login" />}
                {activeTab === 'signup' && <AuthPage mode="signup" />}

                {activeTab === 'curriculum' && (
                  <div className="flex flex-col gap-10">
                    <PageHead kicker="Learn" title="Learning paths">
                      Short lessons. Each has something to move and a question to check. Take them in order, or start wherever you are curious.
                    </PageHead>
                    <LearnOverview />
                  </div>
                )}

                {activeTab === 'track' && route?.trackId && <TrackRedirect trackId={route.trackId} />}

                {activeTab === 'lesson' && route?.trackId && route.lessonSlug && <LessonPage trackId={route.trackId} slug={route.lessonSlug} />}

                {activeTab === 'reference' && <FormulaReference onPlotInGraphing={handlePlotInGraphing} />}

                {activeTab === 'graphing' && (
                  <div className="flex flex-col gap-8">
                    {backLink && (
                      <Link to={backLink.path} className="group label link self-start !text-ink">
                        <span aria-hidden="true" className="btn-arrow btn-arrow-left">←</span> Back to {backLink.label}
                      </Link>
                    )}
                    <PageHead
                      kicker="Explore / Graph"
                      title="Graph a function"
                      aside={
                        <div className="flex flex-col gap-2 md:items-end">
                          <span className="label">Current function</span>
                          <span className="border-b border-ink/35 pb-1 text-[1.05rem] tabular-nums">
                            <KaTeX math={expressionToTex(liveExpression || graphExpressions[0] || '')} />
                          </span>
                        </div>
                      }
                    >
                      Type an equation. See its slope, a tangent line and the area under the curve. Drag a point and the numbers follow.
                    </PageHead>

                    {/* The instrument */}
                    <div className="h-[calc(100vh-10rem)] min-h-[720px] w-full overflow-hidden border border-line bg-panel">
                      <GraphingLab theme="dark" initialExpressions={graphExpressions} onPrimaryExpressionChange={setLiveExpression} />
                    </div>
                  </div>
                )}

                {activeTab === 'geometry' && (
                  <div className="flex flex-col gap-8">
                    <PageHead kicker="Explore / Geometry" title="Geometry calculator">
                      Areas, volumes and lengths for flat shapes and solids. Turn the solid, change any length, and every step of the working is shown.
                    </PageHead>
                    <GeometryCalculator />
                  </div>
                )}

                {activeTab === 'code' && <CodeLearningSpace />}
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>

        <Footer tone={preferredTone} onToneChange={changeTone} snow={snow} onSnowChange={changeSnow} />
        {snow && <FirstSnow calm={isInstrument(activeTab)} />}
        {snow && showCaption && <SnowCaption onDone={finishCaption} />}
        <MobileNav groups={NAV_GROUPS} activeTab={activeTab} onSelect={setActiveTab} />
      </div>
    </MotionConfig>
  );
}
