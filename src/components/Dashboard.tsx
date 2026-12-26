import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useAuth } from '../auth/AuthProvider';
import { displayName } from '../auth/profile';
import { useProgressData } from '../lib/ProgressProvider';
import { getTrack, nextIncompleteLesson, TOTAL_LESSONS, TRACKS } from '../data/mathLessons';
import { PROBLEMS, getProblem } from '../judge/data/problems';
import { problemStatus, recommendNext } from '../judge/recommend';
import { LANGUAGE_META, type Difficulty, type Verdict } from '../judge/types';
import { activityByDay, currentStreak, lessonStatus, totalFor } from '../lib/progress';
import { lessonPath, PAGE_PATHS } from '../lib/routes';
import { computeScore, verifiedOnly } from '../lib/scoring';
import { PageBanner } from '../ui/PageBanner';
import { Reveal } from '../ui/Reveal';
import { RuleDraw } from '../ui/RuleDraw';
import { EASE_PROOF, TRANSITION_LAYOUT } from '../ui/motion';
import { ActivityHeatmap } from './progress/ActivityHeatmap';
import { ProgressSquare, SquareLegend, STATUS_LEVEL } from './progress/ProgressSquare';
import { CountUp } from './profile/CountUp';
import { RatingSection } from './profile/RatingSection';
import { NewYearCountdown } from '../snow/NewYearCountdown';

type SubmissionFilter = 'all' | 'accepted' | 'issues';

const VERDICT_TEXT: Record<Verdict, string> = {
  accepted: 'Accepted',
  wrong_answer: 'Wrong answer',
  runtime_error: 'Runtime error',
  compile_error: 'Compile error',
  time_limit: 'Time limit',
  memory_limit: 'Memory limit',
  unavailable: 'Unavailable',
};

const VERDICT_SHORT: Record<Verdict, string> = {
  accepted: 'AC',
  wrong_answer: 'WA',
  runtime_error: 'RE',
  compile_error: 'CE',
  time_limit: 'TLE',
  memory_limit: 'MLE',
  unavailable: 'ERR',
};

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

const Roll: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="roll">
    <span>{children}</span>
    <span aria-hidden="true">{children}</span>
  </span>
);

function verdictStampClass(verdict: Verdict): string {
  if (verdict === 'accepted') return 'border-ink/55 text-ink';
  if (verdict === 'time_limit' || verdict === 'memory_limit') return 'border-warning/75 text-warning';
  if (verdict === 'unavailable') return 'border-line text-muted';
  return 'border-danger/75 text-danger';
}

const HeroStat: React.FC<{
  index: string;
  value: React.ReactNode;
  label: string;
  ratio: number;
  meta?: string;
}> = ({ index, value, label, ratio, meta }) => (
  <div className="relative flex flex-col justify-between gap-4 border-t border-white/15 pb-4 pt-3.5 pr-4">
    <div className="flex items-baseline justify-between font-label text-[0.58rem] uppercase tracking-[0.12em] tabular-nums text-muted">
      <span>{index}</span>
      {meta && <span>{meta}</span>}
    </div>
    <div className="flex flex-col gap-1">
      <span className="num text-[clamp(2.4rem,4.4vw,3.9rem)] leading-[0.9] text-ink">
        {value}
      </span>
      <span className="font-label text-[0.625rem] uppercase tracking-widest text-muted">
        {label}
      </span>
    </div>
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/10" aria-hidden="true">
      <motion.span
        initial={{ scaleX: 0 }}
        animate={{ scaleX: Math.min(1, Math.max(0, ratio)) }}
        transition={{ duration: 0.95, delay: 0.2, ease: EASE_PROOF }}
        className="absolute inset-0 origin-left bg-accent"
      />
    </div>
  </div>
);

const OpenFolio: React.FC<{
  index: string;
  id: string;
  title: string;
  meta: string;
  link?: { to: string; label: string };
}> = ({ index, id, title, meta, link }) => (
  <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="font-label flex items-center gap-3 text-[0.6rem] uppercase tracking-[0.13em] text-muted">
          <span className="tabular-nums text-accent">{index}</span>
          <span className="h-px w-6 bg-line" aria-hidden="true" />
          {meta}
        </span>
        <h2 id={id} className="display text-[clamp(1.9rem,3.4vw,3rem)] leading-[0.95] text-ink">
          {title}
        </h2>
      </div>
      {link && (
        <Link to={link.to} className="group label link shrink-0 text-ink!">
          <span>{link.label}</span>{' '}
          <span aria-hidden="true" className="btn-arrow">→</span>
        </Link>
      )}
    </div>
    <RuleDraw strong />
  </div>
);

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, configured } = useAuth();
  const { progress, attempts, doneLessons } = useProgressData();
  const [subFilter, setSubFilter] = useState<SubmissionFilter>('all');
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  const days = useMemo(() => activityByDay(progress, attempts.map((a) => a.at)), [progress, attempts]);
  const streak = useMemo(() => currentStreak(days, new Date()), [days]);
  const activeDays = useMemo(() => Object.values(days).filter((d) => totalFor(d) > 0).length, [days]);

  const nextLesson = nextIncompleteLesson((id) => doneLessons.has(id));
  const recommendation = recommendNext(PROBLEMS, attempts);
  const solvedCount = useMemo(
    () => PROBLEMS.filter((p) => problemStatus(p.id, attempts) === 'solved').length,
    [attempts]
  );
  const isNew = doneLessons.size === 0 && attempts.length === 0;
  const score = useMemo(
    () => computeScore(verifiedOnly(attempts), (id) => getProblem(id)?.difficulty, doneLessons.size),
    [attempts, doneLessons]
  );

  const solvedRatio = PROBLEMS.length > 0 ? solvedCount / PROBLEMS.length : 0;
  const lessonRatio = TOTAL_LESSONS > 0 ? doneLessons.size / TOTAL_LESSONS : 0;

  const rawName = displayName(user);
  const recentAll = attempts.slice(0, 14);
  const recentFiltered = useMemo(() => {
    if (subFilter === 'accepted') return recentAll.filter((a) => a.verdict === 'accepted').slice(0, 7);
    if (subFilter === 'issues') return recentAll.filter((a) => a.verdict !== 'accepted').slice(0, 7);
    return recentAll.slice(0, 7);
  }, [recentAll, subFilter]);

  const acceptedInRecent = useMemo(
    () => recentAll.filter((a) => a.verdict === 'accepted').length,
    [recentAll]
  );
  const issueInRecent = recentAll.length - acceptedInRecent;

  return (
    <div className="flex flex-col">
      {/* =================================================================
          00 / UNOBSTRUCTED MONOLITH HERO (Single vermilion focal CTA)
          ================================================================= */}
      <PageBanner
        plate="monolith"
        horizon
        kicker="Command Deck"
        title={rawName ? `Welcome back, ${rawName}` : 'Your dashboard'}
        lead={
          isNew
            ? 'Every proof you read and every program you submit settles onto this sheet.'
            : 'Pick up precisely where your last run ended across challenges, contests, and notes.'
        }
        aside={
          <div className="flex flex-col gap-5 border-t border-white/25 pt-5 lg:ml-auto lg:max-w-88">
            <div className="flex items-baseline justify-between gap-4">
              <span className="font-label text-[0.6rem] uppercase tracking-[0.13em] text-ink">
                Winter Season · Open #01
              </span>
              <Link to={PAGE_PATHS.leaderboard} className="group label link text-ink!">
                Standings <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </div>

            <NewYearCountdown className="border-white/15" />

            <div className="flex items-center justify-between gap-3">
              <Link to={PAGE_PATHS.overview} className="group label link text-muted hover:text-ink!">
                Visit Home <span aria-hidden="true" className="btn-arrow">↗</span>
              </Link>
              <Link to={PAGE_PATHS.code} className="btn btn-primary btn-sm">
                <Roll>Enter Arena</Roll>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </div>
          </div>
        }
      >
        <section aria-label="Your numbers" className="grid grid-cols-2 gap-x-8 gap-y-4 lg:grid-cols-4">
          <HeroStat
            index="01"
            value={<CountUp value={streak} />}
            label="Day streak"
            ratio={Math.min(1, streak / 30)}
            meta={streak > 0 ? 'Live' : 'Start today'}
          />
          <HeroStat
            index="02"
            value={<CountUp value={solvedCount} suffix={`/${PROBLEMS.length}`} />}
            label="Problems solved"
            ratio={solvedRatio}
            meta={`${Math.round(solvedRatio * 100)}%`}
          />
          <HeroStat
            index="03"
            value={<CountUp value={doneLessons.size} suffix={`/${TOTAL_LESSONS}`} />}
            label="Lessons done"
            ratio={lessonRatio}
            meta={`${Math.round(lessonRatio * 100)}%`}
          />
          <HeroStat
            index="04"
            value={<CountUp value={activeDays} />}
            label="Active days"
            ratio={Math.min(1, activeDays / 60)}
            meta="26 wks"
          />
        </section>
      </PageBanner>

      {/* =================================================================
          OPEN ARCHITECTURAL PROOF SHEET (Zero Box Prison)
          ================================================================= */}
      <div className="container-shell flex flex-col gap-20 py-14 sm:py-20 lg:gap-28">
        {configured && !user && (
          <aside
            className="flex flex-wrap items-center justify-between gap-4 border-y border-line py-4"
            aria-label="Save your progress"
          >
            <p className="text-[0.94rem] text-ink/85">
              Progress is stored in this browser. Create a free account to sync across every device.
            </p>
            <div className="flex items-center gap-2">
              <Link
                to={`${PAGE_PATHS.signup}?next=${PAGE_PATHS.dashboard}`}
                className="btn btn-secondary btn-sm"
              >
                <Roll>Create account</Roll>
              </Link>
              <Link
                to={`${PAGE_PATHS.login}?next=${PAGE_PATHS.dashboard}`}
                className="btn btn-ghost btn-sm"
              >
                Log in
              </Link>
            </div>
          </aside>
        )}

        {/* ===============================================================
            01 / MONUMENTAL OPEN-CANVAS NEXT MISSION (Zero card borders)
            =============================================================== */}
        <Reveal as="section" aria-label="Continue" className="grid items-end gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="group flex flex-col gap-7 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-label text-[0.6rem] uppercase tracking-[0.14em]">
              <span className="text-accent">
                01 · {recommendation?.reason === 'resume' ? 'Resume Challenge' : 'Next Problem'}
              </span>
              {recommendation && (
                <span className="text-muted">
                  {recommendation.problem.difficulty} · {recommendation.problem.tags.slice(0, 2).join(' / ')}
                </span>
              )}
            </div>

            <Link
              to={recommendation ? `${PAGE_PATHS.code}?problem=${recommendation.problem.id}` : PAGE_PATHS.code}
              className="block"
            >
              <h2 className="display text-[clamp(2.8rem,5.8vw,5.1rem)] leading-[0.91] text-ink transition-colors duration-300 group-hover:text-accent">
                {recommendation ? recommendation.problem.title : 'Every problem solved.'}
              </h2>
            </Link>

            <div className="flex flex-wrap items-center gap-6 border-t border-ink/35 pt-5">
              <Link
                to={recommendation ? `${PAGE_PATHS.code}?problem=${recommendation.problem.id}` : PAGE_PATHS.code}
                className="btn btn-secondary"
              >
                <Roll>
                  {recommendation
                    ? recommendation.reason === 'resume'
                      ? 'Resume problem'
                      : 'Open problem'
                    : 'Browse problems'}
                </Roll>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
              <span className="max-w-[38ch] text-[0.9rem] leading-snug text-muted">
                {recommendation
                  ? 'Recommended next from the archive to widen your coverage past your current tier.'
                  : 'All curated challenges accepted.'}
              </span>
            </div>
          </div>

          {/* Offset quiet reading slip */}
          <div className="flex flex-col gap-5 border-t border-line pt-6 lg:col-span-4 lg:col-start-9 lg:mb-2">
            <div className="flex items-center justify-between font-label text-[0.58rem] uppercase tracking-[0.13em] text-muted">
              <span>02 · {isNew ? 'Start Reading' : 'Next Lesson'}</span>
              {nextLesson && <span className="tabular-nums">{nextLesson.minutes} min</span>}
            </div>

            <h3 className="display text-[clamp(1.65rem,2.6vw,2.25rem)] leading-[1.03] text-ink">
              {nextLesson ? nextLesson.title : 'Every lesson complete.'}
            </h3>

            <p className="text-[0.9rem] text-muted">
              {nextLesson ? getTrack(nextLesson.trackId)?.title : 'Full curriculum completed.'}
            </p>

            <div className="pt-1">
              <Link
                to={nextLesson ? lessonPath(nextLesson.trackId, nextLesson.slug) : PAGE_PATHS.curriculum}
                className="group label link text-ink!"
              >
                <span>{nextLesson ? (isNew ? 'Start lesson' : 'Continue reading') : 'Review lessons'}</span>{' '}
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </div>
          </div>
        </Reveal>

        {/* ===============================================================
            02 / STANDING & RHYTHM (Open edge-to-edge ledger, zero boxes)
            =============================================================== */}
        <Reveal as="section" aria-labelledby="activity-heading" className="flex flex-col gap-10">
          <OpenFolio index="02" id="activity-heading" title="Standing & Rhythm" meta="Performance" />

          <div className="grid gap-12 lg:grid-cols-12 lg:gap-0">
            <div className="lg:col-span-4 lg:border-r lg:border-line lg:pr-10">
              <RatingSection rating={score.rating} xp={score.xp} />
            </div>

            <div className="border-t border-line pt-8 lg:col-span-8 lg:border-t-0 lg:pl-10 lg:pt-0">
              <ActivityHeatmap days={days} />
            </div>
          </div>
        </Reveal>

        {/* ===============================================================
            03 / ARENA MASTERY — 3-Column Monumental Fractions (No Dead Void!)
            =============================================================== */}
        <Reveal as="section" aria-labelledby="problems-heading" className="flex flex-col gap-10">
          <OpenFolio
            index="03"
            id="problems-heading"
            title="Arena mastery"
            meta="Coding Problems"
            link={{ to: PAGE_PATHS.code, label: 'All problems' }}
          />

          <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {DIFFICULTIES.map((difficulty, idx) => {
              const group = PROBLEMS.filter((p) => p.difficulty === difficulty);
              if (group.length === 0) return null;
              const solved = group.filter((p) => problemStatus(p.id, attempts) === 'solved').length;
              const pct = Math.round((solved / group.length) * 100);

              return (
                <div
                  key={difficulty}
                  className={`flex flex-col justify-between gap-7 py-6 sm:py-2 ${idx === 0 ? 'sm:pr-8' : idx === 1 ? 'sm:px-8' : 'sm:pl-8'
                    }`}
                >
                  <div className="flex items-baseline justify-between font-label text-[0.6rem] uppercase tracking-[0.13em] text-muted">
                    <span className="capitalize text-ink">{difficulty}</span>
                    <span className="tabular-nums">{pct}%</span>
                  </div>

                  <p className="num text-[clamp(2.8rem,4.5vw,4rem)] leading-none text-ink">
                    {solved}
                    <span className="text-[0.48em] text-muted">/{group.length}</span>
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {group.map((p) => {
                      const status = problemStatus(p.id, attempts);
                      const text =
                        status === 'solved' ? 'solved' : status === 'tried' ? 'tried' : 'not started';
                      return (
                        <ProgressSquare
                          key={p.id}
                          tone="success"
                          level={STATUS_LEVEL[status]}
                          label={`${p.title}, ${text}`}
                          onClick={() => navigate(`${PAGE_PATHS.code}?problem=${p.id}`)}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end border-t border-line pt-4">
            <SquareLegend tone="success" lessText="Not started" moreText="Solved" />
          </div>
        </Reveal>

        {/* ===============================================================
            04 / CURRICULUM INDEX — Compact 2-Column Ruled Track Ledger
            =============================================================== */}
        <Reveal as="section" aria-labelledby="lessons-heading" className="flex flex-col gap-8">
          <OpenFolio
            index="04"
            id="lessons-heading"
            title="Curriculum tracks"
            meta="Lessons"
            link={{ to: PAGE_PATHS.curriculum, label: 'All lessons' }}
          />

          <div className="grid grid-cols-1 gap-x-14 md:grid-cols-2">
            {TRACKS.map((track) => {
              const done = track.lessons.filter((l) => doneLessons.has(l.id)).length;
              const pct = track.lessons.length > 0 ? done / track.lessons.length : 0;

              return (
                <div
                  key={track.id}
                  className="row-proof relative grid grid-cols-[minmax(7rem,1fr)_auto_auto] items-center gap-5 border-b border-line/75 py-4"
                >
                  <span className="truncate font-display text-[1.2rem] text-ink">
                    {track.title}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {track.lessons.map((lesson) => {
                      const status = lessonStatus(progress, lesson.id);
                      const text =
                        status === 'done' ? 'done' : status === 'tried' ? 'in progress' : 'not started';
                      return (
                        <ProgressSquare
                          key={lesson.id}
                          level={STATUS_LEVEL[status]}
                          label={`${track.title}: ${lesson.title}, ${text}`}
                          onClick={() => navigate(lessonPath(lesson.trackId, lesson.slug))}
                        />
                      );
                    })}
                  </div>

                  <span className="min-w-[2.4rem] text-right font-mono text-[0.76rem] tabular-nums text-muted">
                    {done}/{track.lessons.length}
                  </span>

                  <motion.span
                    aria-hidden="true"
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: pct }}
                    viewport={{ once: true, amount: 'some' }}
                    transition={{ duration: 0.7, ease: EASE_PROOF }}
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left bg-ink"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end">
            <SquareLegend lessText="Not started" moreText="Done" />
          </div>
        </Reveal>

        {/* ===============================================================
            05 / FIXED-AXIS JUDGE LOG (Spotlight Row Focus Isolation!)
            =============================================================== */}
        <Reveal as="section" aria-labelledby="recent-heading" className="flex flex-col gap-5">
          <div className="flex flex-col gap-4">
            <OpenFolio
              index="05"
              id="recent-heading"
              title="Recent submissions"
              meta="Judge Log"
              link={{ to: PAGE_PATHS.code, label: 'Open Arena' }}
            />

            {recentAll.length > 0 && (
              <LayoutGroup id="dashboard-sub-filter">
                <div className="flex items-center border-b border-line">
                  <div className="flex items-center" role="tablist" aria-label="Filter submissions">
                    {(
                      [
                        { id: 'all', label: `All (${recentAll.length})` },
                        { id: 'accepted', label: `Accepted (${acceptedInRecent})` },
                        { id: 'issues', label: `Needs fix (${issueInRecent})` },
                      ] as const
                    ).map((item) => {
                      const active = subFilter === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSubFilter(item.id)}
                          className={`tab tab-motion first:ml-0 ${active ? 'is-active' : ''}`}
                        >
                          <span className="tabular-nums">{item.label}</span>
                          {active && (
                            <motion.span
                              layoutId="dashboard-sub-rule"
                              transition={TRANSITION_LAYOUT}
                              className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-accent"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </LayoutGroup>
            )}
          </div>

          {recentAll.length === 0 ? (
            <div className="flex flex-col items-start gap-4 border-b border-line py-10">
              <p className="font-display text-[1.45rem] text-ink">No submissions on record yet.</p>
              <p className="max-w-[52ch] text-[0.94rem] text-muted">
                Open a problem in the coding arena, write a solution, and press Submit to inspect verdicts here.
              </p>
              <Link to={PAGE_PATHS.code} className="btn btn-secondary btn-sm">
                <Roll>Open first problem</Roll>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </div>
          ) : recentFiltered.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line py-8">
              <p className="font-display text-[1.25rem] text-muted">
                No submissions match this filter.
              </p>
              <button
                type="button"
                onClick={() => setSubFilter('all')}
                className="btn btn-secondary btn-sm"
              >
                Reset filter
              </button>
            </div>
          ) : (
            <div>
              <div className="hidden grid-cols-[1fr_11.5rem_4.2rem_7.6rem] gap-x-4 border-b border-line pb-2.5 font-label text-[0.55rem] uppercase tracking-[0.12em] text-muted sm:grid">
                <span>Problem</span>
                <span>Verdict</span>
                <span className="text-right">Tests</span>
                <span className="text-right">Timestamp</span>
              </div>

              <ul
                className="divide-y divide-line border-b border-line"
                onMouseLeave={() => setHoveredSubId(null)}
              >
                <AnimatePresence initial={false} mode="popLayout">
                  {recentFiltered.map((a) => {
                    const p = getProblem(a.problemId);
                    const dimmed = hoveredSubId !== null && hoveredSubId !== a.id;
                    return (
                      <motion.li
                        key={a.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: dimmed ? 0.42 : 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.24, ease: EASE_PROOF }}
                        onMouseEnter={() => setHoveredSubId(a.id)}
                      >
                        <Link
                          to={`${PAGE_PATHS.code}?problem=${a.problemId}`}
                          className="row-proof grid grid-cols-1 items-center gap-x-4 gap-y-2 py-4 sm:grid-cols-[1fr_11.5rem_4.2rem_7.6rem]"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="display truncate text-[1.35rem] leading-tight text-ink">
                              {p?.title ?? a.problemId}
                            </span>
                            <span className="font-label text-[0.58rem] uppercase tracking-[0.11em] text-muted">
                              {LANGUAGE_META[a.language].label}
                              {p?.difficulty ? ` · ${p.difficulty}` : ''}
                            </span>
                          </div>

                          <div>
                            <span
                              title={VERDICT_TEXT[a.verdict]}
                              className={`inline-flex w-full max-w-44 items-center justify-center border px-2 py-1 font-label text-[0.5625rem] font-medium uppercase tracking-[0.11em] whitespace-nowrap ${verdictStampClass(a.verdict)}`}
                            >
                              {VERDICT_SHORT[a.verdict]} · {VERDICT_TEXT[a.verdict]}
                            </span>
                          </div>

                          <span className="font-mono text-[0.8rem] tabular-nums text-ink sm:text-right">
                            {a.passed}/{a.total}
                          </span>

                          <time
                            dateTime={new Date(a.at).toISOString()}
                            className="font-label text-[0.58rem] uppercase tracking-[0.08em] tabular-nums text-muted sm:text-right"
                          >
                            {new Date(a.at).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                        </Link>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            </div>
          )}
        </Reveal>

        {!configured && (
          <p className="label pt-2 text-center">Progress is saved in this browser.</p>
        )}
      </div>
    </div>
  );
};