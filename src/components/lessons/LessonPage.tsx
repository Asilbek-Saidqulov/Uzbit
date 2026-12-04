import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KaTeX } from '../KaTeX';
import { LessonDemo } from './LessonDemos';
import { StaticSquare } from '../progress/ProgressSquare';
import { SplitReveal } from '../../ui/SplitReveal';
import { Reveal } from '../../ui/Reveal';
import { getLesson, getTrack, lessonNeighbors } from '../../data/mathLessons';
import { fromState, graphPath, lessonPath, PAGE_PATHS } from '../../lib/routes';
import { lessonStatus } from '../../lib/progress';
import { useProgressData } from '../../lib/ProgressProvider';
import { LESSON_XP } from '../../lib/scoring';

/** A numbered section label in the reading column. */
const SectionLabel: React.FC<{ n: string; id?: string; children: React.ReactNode }> = ({ n, id, children }) => (
  <h2 id={id} className="label flex items-center gap-4 !font-normal">
    <span className="tabular-nums !text-ink">{n}</span>
    <span aria-hidden="true" className="h-px w-8 bg-line" />
    {children}
  </h2>
);

export const LessonPage: React.FC<{ trackId: string; slug: string }> = ({ trackId, slug }) => {
  const navigate = useNavigate();
  const { progress, recordLesson } = useProgressData();
  const lesson = getLesson(trackId, slug);
  const track = getTrack(trackId);

  const alreadyDone = lesson ? lessonStatus(progress, lesson.id) === 'done' : false;
  const [picked, setPicked] = useState<number | null>(null);
  const [wrong, setWrong] = useState<number[]>([]);
  const [solved, setSolved] = useState(alreadyDone);
  // XP is given once, the first time a lesson is answered correctly. This is true only for that answer.
  const [earnedXp, setEarnedXp] = useState(false);

  // A different lesson starts fresh. A finished one opens already answered.
  useEffect(() => {
    setPicked(null);
    setWrong([]);
    setSolved(lesson ? lessonStatus(progress, lesson.id) === 'done' : false);
    setEarnedXp(false);
    // Only the lesson matters here; progress changes while answering must not reset the card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id]);

  if (!lesson || !track) return null;

  const position = track.lessons.findIndex((l) => l.id === lesson.id) + 1;
  const isCheckpoint = lesson.slug === 'checkpoint';
  const { prev, next } = lessonNeighbors(lesson.id);
  const { check } = lesson;
  const showExplanation = solved || wrong.length >= 2;
  const hasTry = Boolean(lesson.demo || lesson.tryIt);

  const answer = (i: number) => {
    if (solved) return;
    const correct = i === check.correctIndex;
    const firstTime = correct && lessonStatus(progress, lesson.id) !== 'done';
    setPicked(i);
    recordLesson(lesson.id, correct);
    if (firstTime) setEarnedXp(true);
    if (correct) setSolved(true);
    else setWrong((w) => (w.includes(i) ? w : [...w, i]));
  };

  const openTryIt = () => {
    const t = lesson.tryIt;
    if (!t) return;
    const state = fromState(lessonPath(lesson.trackId, lesson.slug), lesson.title);
    if (t.to === 'graph') navigate(graphPath(t.expressions ?? []), { state });
    else navigate(t.to === 'geometry' ? PAGE_PATHS.geometry : PAGE_PATHS.threed, { state });
  };

  const optionTone = (i: number) => {
    if (solved && i === check.correctIndex) return 'bg-ink text-canvas';
    if (wrong.includes(i)) return 'text-muted line-through decoration-accent decoration-2';
    if (!solved && wrong.length >= 2 && i === check.correctIndex) return 'bg-ink/[0.07]';
    return 'hover:bg-ink/[0.05]';
  };

  return (
    <article className="grid gap-10 lg:grid-cols-12 lg:gap-14">
      {/* Margin: where this lesson sits */}
      <aside aria-label="About this lesson" className="flex flex-col gap-3 lg:sticky lg:top-32 lg:col-span-3 lg:self-start">
        <p className="label !text-accent">{track.title}</p>
        <p className="label tabular-nums">{isCheckpoint ? 'Checkpoint' : `Lesson ${position} of ${track.lessons.length - 1}`}</p>
        <p className="label tabular-nums">{lesson.minutes} min</p>
        {alreadyDone && (
          <p className="label flex items-center gap-2 !text-ink">
            <StaticSquare level={4} tone="success" size="sm" /> Completed
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-col gap-14 lg:col-span-8 lg:col-start-4">
        <header className="flex flex-col gap-6">
          <SplitReveal as="h1" text={lesson.title} className="display block text-[clamp(2.6rem,6vw,5rem)]" />
          <p className="lede enter max-w-[34ch] !text-[1.55rem]" style={{ '--i': 4 } as React.CSSProperties}>
            {lesson.hook}
          </p>
        </header>

        {lesson.tex && (
          <Reveal as="section" aria-label="The key formula" className="overflow-x-auto border-y border-ink py-10 text-[1.35rem] sm:text-[1.7rem]">
            <KaTeX math={lesson.tex} block />
          </Reveal>
        )}

        {hasTry && (
          <Reveal as="section" aria-labelledby="try-heading" className="flex flex-col gap-5">
            <SectionLabel n="01" id="try-heading">
              Try it
            </SectionLabel>
            {lesson.demo && <LessonDemo demo={lesson.demo} />}
            {lesson.tryIt && (
              <div className="flex flex-col items-start gap-5">
                <p className="max-w-[56ch] text-[1.02rem] leading-relaxed">{lesson.tryIt.look}</p>
                <button type="button" onClick={openTryIt} className="btn btn-secondary">
                  {lesson.tryIt.label}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </Reveal>
        )}

        <Reveal as="section" className="flex flex-col gap-5" aria-labelledby="check-heading">
          <SectionLabel n={hasTry ? '02' : '01'} id="check-heading">
            Check yourself
          </SectionLabel>
          <p className="display max-w-[30ch] text-[clamp(1.6rem,3vw,2.2rem)]">{check.question}</p>
          <div className="border-b border-line" role="group" aria-labelledby="check-heading">
            {check.options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                onClick={() => answer(i)}
                disabled={solved && i !== check.correctIndex}
                aria-pressed={picked === i}
                className={`flex w-full cursor-pointer items-start gap-5 border-t border-line px-3 py-4 text-left text-[1rem] transition-colors duration-500 disabled:cursor-default ${optionTone(i)}`}
              >
                <span className="label !text-current tabular-nums">{String.fromCharCode(65 + i)}</span>
                <span className="flex-1">{opt}</span>
                {solved && i === check.correctIndex && (
                  <span className="label !text-current">
                    <span aria-hidden="true">✓</span>
                    <span className="sr-only">Correct</span>
                  </span>
                )}
                {wrong.includes(i) && (
                  <span className="label !text-accent no-underline">
                    <span aria-hidden="true">✕</span>
                    <span className="sr-only">Not correct</span>
                  </span>
                )}
              </button>
            ))}
          </div>

          <div role="status" aria-live="polite" className="flex flex-col gap-3 text-[0.98rem]">
            {!solved && wrong.length === 1 && <p className="text-muted">Not quite. Have another look and try again.</p>}
            {!solved && wrong.length >= 2 && <p className="text-muted">Still not it. Here is the reasoning; then pick the right answer.</p>}
            {solved && (
              <p className="display flex flex-wrap items-baseline gap-x-4 text-[1.8rem]">
                That’s right.
                {earnedXp && <span className="label">+{LESSON_XP} XP</span>}
              </p>
            )}
            {showExplanation && <p className="max-w-[60ch] leading-relaxed text-muted">{check.explanation}</p>}
          </div>
        </Reveal>

        {solved && (
          <section className="enter flex flex-col gap-6 border-y border-ink py-8" aria-label="What next">
            <p className="label flex items-center gap-3 !text-ink">
              <StaticSquare level={4} tone="success" /> Lesson complete
            </p>
            <div className="flex flex-wrap gap-3">
              {next && (
                <Link to={lessonPath(next.trackId, next.slug)} className="btn btn-primary btn-lg">
                  Next: {next.title}
                  <span aria-hidden="true">→</span>
                </Link>
              )}
              {lesson.practice && (
                <Link to={`${PAGE_PATHS.code}?problem=${lesson.practice.problemId}`} className="btn btn-secondary btn-lg">
                  {lesson.practice.label}
                </Link>
              )}
              <Link to={PAGE_PATHS.dashboard} className="btn btn-ghost btn-lg">
                Back to dashboard
              </Link>
            </div>
          </section>
        )}

        {lesson.deeper && (
          <details className="group border-y border-line">
            <summary className="label flex cursor-pointer list-none items-center justify-between gap-3 py-4 !text-ink">
              Go deeper
              <span aria-hidden="true" className="transition-transform duration-500 ease-[var(--ease)] group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="max-w-[60ch] pb-6 leading-relaxed text-muted">{lesson.deeper}</div>
          </details>
        )}

        <nav aria-label="Lesson navigation" className="flex items-start justify-between gap-6">
          {prev ? (
            <Link to={lessonPath(prev.trackId, prev.slug)} className="group flex max-w-[46%] flex-col gap-2">
              <span className="label">← Previous</span>
              <span className="display link w-fit text-[1.3rem]">{prev.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next && !solved && (
            <Link to={lessonPath(next.trackId, next.slug)} className="group flex max-w-[46%] flex-col items-end gap-2 text-right">
              <span className="label">Next →</span>
              <span className="display link w-fit text-[1.3rem]">{next.title}</span>
            </Link>
          )}
        </nav>
      </div>
    </article>
  );
};
