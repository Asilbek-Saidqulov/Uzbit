import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { ActivityHeatmap } from './progress/ActivityHeatmap';
import { ProgressSquare, SquareLegend, STATUS_LEVEL } from './progress/ProgressSquare';
import { CountUp } from './profile/CountUp';
import { RatingSection } from './profile/RatingSection';
import { NewYearCountdown } from '../snow/NewYearCountdown';

const VERDICT_TEXT: Record<Verdict, string> = {
  accepted: 'Accepted',
  wrong_answer: 'Wrong answer',
  runtime_error: 'Runtime error',
  compile_error: 'Compile error',
  time_limit: 'Time limit',
  memory_limit: 'Memory limit',
  unavailable: 'Runner unavailable',
};

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

const Stat: React.FC<{ value: React.ReactNode; label: string }> = ({ value, label }) => (
  <div className="flex flex-col gap-2 border-t border-line py-4 pr-4">
    <span className="num text-[clamp(2.2rem,4vw,3.4rem)] leading-none text-ink">{value}</span>
    <span className="label">{label}</span>
  </div>
);

const SectionHead: React.FC<{ id: string; title: string; link?: { to: string; label: string } }> = ({ id, title, link }) => (
  <div className="flex flex-col gap-3">
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="display text-[1.9rem]">
        {title}
      </h2>
      {link && (
        <Link to={link.to} className="label link text-ink!">
          {link.label}
        </Link>
      )}
    </div>
    <RuleDraw />
  </div>
);

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, configured } = useAuth();
  const { progress, attempts, doneLessons } = useProgressData();

  const days = useMemo(() => activityByDay(progress, attempts.map((a) => a.at)), [progress, attempts]);
  const streak = useMemo(() => currentStreak(days, new Date()), [days]);
  const activeDays = useMemo(() => Object.values(days).filter((d) => totalFor(d) > 0).length, [days]);

  const nextLesson = nextIncompleteLesson((id) => doneLessons.has(id));
  const recommendation = recommendNext(PROBLEMS, attempts);
  const solvedCount = PROBLEMS.filter((p) => problemStatus(p.id, attempts) === 'solved').length;
  const isNew = doneLessons.size === 0 && attempts.length === 0;
  const score = useMemo(() => computeScore(verifiedOnly(attempts), (id) => getProblem(id)?.difficulty, doneLessons.size), [attempts, doneLessons]);

  const rawName = displayName(user);
  const recent = attempts.slice(0, 5);

  return (
    <div className="flex flex-col">
      {/* Full-Bleed Obsidian Command Deck */}
      <PageBanner
        plate="monolith"
        horizon
        kicker="01 / Command Deck"
        title={rawName ? `Welcome back, ${rawName}` : 'Your dashboard'}
        lead={isNew ? 'Everything you do here shows up on this page. Start with a coding problem or lesson below.' : 'Pick up right where you left off across problems, contests, and lessons.'}
        aside={
          <div className="flex flex-col gap-5 border border-line bg-slate-950/85 p-6">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <span className="label flex items-center gap-2 text-accent!">
                <span className="h-1.5 w-1.5 bg-accent" aria-hidden="true" />
                Arena &amp; Contest Pulse
              </span>
              <Link to={PAGE_PATHS.leaderboard} className="label link text-ink!">
                Standings ↗
              </Link>
            </div>
            <NewYearCountdown />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <span className="font-label text-[0.625rem] uppercase tracking-widest text-muted">
                Uzbit Open #01 · 5 Challenges
              </span>
              <Link to={PAGE_PATHS.code} className="btn btn-primary btn-sm">
                Enter Arena →
              </Link>
            </div>
          </div>
        }
      >
        <section aria-label="Your numbers" className="grid grid-cols-2 gap-x-6 lg:grid-cols-4">
          <Stat value={<CountUp value={streak} />} label="Day streak" />
          <Stat value={<CountUp value={solvedCount} suffix={`/${PROBLEMS.length}`} />} label="Problems solved" />
          <Stat value={<CountUp value={doneLessons.size} suffix={`/${TOTAL_LESSONS}`} />} label="Lessons done" />
          <Stat value={<CountUp value={activeDays} />} label="Active days" />
        </section>
      </PageBanner>

      <div className="container-shell flex flex-col gap-16 py-12">
        {configured && !user && (
          <aside className="flex flex-wrap items-center justify-between gap-4 border-y border-line bg-panel/45 px-5 py-4" aria-label="Save your progress">
            <p className="text-[0.95rem]">Progress is saved in this browser. Create a free account to keep it on every device.</p>
            <div className="flex gap-2">
              <Link to={`${PAGE_PATHS.signup}?next=${PAGE_PATHS.dashboard}`} className="btn btn-primary btn-sm">
                Create account
              </Link>
              <Link to={`${PAGE_PATHS.login}?next=${PAGE_PATHS.dashboard}`} className="btn btn-ghost btn-sm">
                Log in
              </Link>
            </div>
          </aside>
        )}

        {/* Next Mission Split: Coding first, Math/CS second */}
        <section aria-label="Continue" className="snow-ledge grid border-y border-ink md:grid-cols-2">
          <div className="flex flex-col justify-between gap-10 py-8 md:pr-10">
            <div className="flex flex-col gap-4">
              <span className="label text-accent">{recommendation?.reason === 'resume' ? 'Pick up where you left off' : 'Next coding problem'}</span>
              {recommendation ? (
                <>
                  <h2 className="display text-[clamp(2rem,3.4vw,2.8rem)]">{recommendation.problem.title}</h2>
                  <p className="label">
                    {recommendation.problem.difficulty} · <span className="normal-case tracking-normal">{recommendation.problem.tags.slice(0, 2).join(', ')}</span>
                  </p>
                </>
              ) : (
                <h2 className="display text-[clamp(2rem,3.4vw,2.8rem)]">Every problem solved. Impressive.</h2>
              )}
            </div>
            {recommendation ? (
              <Link to={`${PAGE_PATHS.code}?problem=${recommendation.problem.id}`} className="btn btn-primary self-start">
                {recommendation.reason === 'resume' ? 'Resume problem' : 'Open problem'}
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            ) : (
              <Link to={PAGE_PATHS.code} className="btn btn-primary self-start">
                Browse problems
              </Link>
            )}
          </div>

          <div className="flex flex-col justify-between gap-10 border-t border-line py-8 md:border-l md:border-t-0 md:pl-10">
            <div className="flex flex-col gap-4">
              <span className="label">{isNew ? 'Start here' : 'Next lesson'}</span>
              {nextLesson ? (
                <>
                  <h2 className="display text-[clamp(2rem,3.4vw,2.8rem)]">{nextLesson.title}</h2>
                  <p className="label normal-case tracking-normal">
                    {getTrack(nextLesson.trackId)?.title} · {nextLesson.minutes} min
                  </p>
                </>
              ) : (
                <h2 className="display text-[clamp(2rem,3.4vw,2.8rem)]">Every lesson complete. Nicely done.</h2>
              )}
            </div>
            {nextLesson ? (
              <Link to={lessonPath(nextLesson.trackId, nextLesson.slug)} className="btn btn-secondary self-start">
                {isNew ? 'Start lesson' : 'Continue'}
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            ) : (
              <Link to={PAGE_PATHS.curriculum} className="btn btn-secondary self-start">
                Review lessons
              </Link>
            )}
          </div>
        </section>

        {/* Rating and XP */}
        <RatingSection rating={score.rating} xp={score.xp} />

        {/* Activity grid */}
        <Reveal as="section" aria-labelledby="activity-heading" className="flex flex-col gap-6">
          <SectionHead id="activity-heading" title="Activity" />
          <ActivityHeatmap days={days} />
        </Reveal>

        <div className="grid gap-14 lg:grid-cols-2 lg:gap-16">
          {/* Problems */}
          <Reveal as="section" aria-labelledby="problems-heading" className="flex flex-col gap-6">
            <SectionHead id="problems-heading" title="Coding problems" link={{ to: PAGE_PATHS.code, label: 'All problems' }} />
            <div className="flex flex-col gap-5">
              {DIFFICULTIES.map((difficulty) => {
                const group = PROBLEMS.filter((p) => p.difficulty === difficulty);
                if (group.length === 0) return null;
                const solved = group.filter((p) => problemStatus(p.id, attempts) === 'solved').length;
                return (
                  <div key={difficulty} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3">
                    <span className="text-[0.95rem] capitalize">{difficulty}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {group.map((p) => {
                        const status = problemStatus(p.id, attempts);
                        const text = status === 'solved' ? 'solved' : status === 'tried' ? 'tried' : 'not started';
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
                    <span className="label tabular-nums">
                      {solved}/{group.length}
                    </span>
                  </div>
                );
              })}
            </div>
            <SquareLegend tone="success" lessText="Not started" moreText="Solved" />
          </Reveal>

          {/* Lessons */}
          <Reveal as="section" index={1} aria-labelledby="lessons-heading" className="flex flex-col gap-6">
            <SectionHead id="lessons-heading" title="Lessons" link={{ to: PAGE_PATHS.curriculum, label: 'All lessons' }} />
            <div className="flex flex-col gap-5">
              {TRACKS.map((track) => {
                const done = track.lessons.filter((l) => doneLessons.has(l.id)).length;
                return (
                  <div key={track.id} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3">
                    <span className="text-[0.95rem]">{track.title}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {track.lessons.map((lesson) => {
                        const status = lessonStatus(progress, lesson.id);
                        const text = status === 'done' ? 'done' : status === 'tried' ? 'in progress' : 'not started';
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
                    <span className="label tabular-nums">
                      {done}/{track.lessons.length}
                    </span>
                  </div>
                );
              })}
            </div>
            <SquareLegend lessText="Not started" moreText="Done" />
          </Reveal>
        </div>

        {/* Recent submissions */}
        <Reveal as="section" aria-labelledby="recent-heading" className="flex flex-col gap-2">
          <SectionHead id="recent-heading" title="Recent submissions" />
          {recent.length === 0 ? (
            <p className="max-w-[52ch] pt-4 text-muted">No submissions yet. Open a problem, write a solution, and press Submit to see it here.</p>
          ) : (
            <ul>
              {recent.map((a) => {
                const p = getProblem(a.problemId);
                const ok = a.verdict === 'accepted';
                return (
                  <li key={a.id} className="row-proof grid grid-cols-1 items-baseline gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[1fr_auto]">
                    <Link to={`${PAGE_PATHS.code}?problem=${a.problemId}`} className="display link w-fit text-[1.4rem]">
                      {p?.title ?? a.problemId}
                    </Link>
                    <span className="label flex flex-wrap items-center gap-x-5 tabular-nums">
                      <span>{LANGUAGE_META[a.language].label}</span>
                      <span className={ok ? 'text-ink!' : 'text-accent!'}>
                        {VERDICT_TEXT[a.verdict]} · {a.passed}/{a.total}
                      </span>
                      <time dateTime={new Date(a.at).toISOString()}>
                        {new Date(a.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Reveal>

        {!configured && <p className="label text-center">Progress is saved in this browser.</p>}
      </div>
    </div>
  );
};
