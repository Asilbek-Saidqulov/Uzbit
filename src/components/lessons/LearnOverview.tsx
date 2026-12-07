import React from 'react';
import { Link } from 'react-router-dom';
import { ALL_LESSONS, nextIncompleteLesson, TOTAL_LESSONS, TRACKS } from '../../data/mathLessons';
import { lessonPath } from '../../lib/routes';
import { lessonStatus } from '../../lib/progress';
import { useProgressData } from '../../lib/ProgressProvider';
import { Reveal } from '../../ui/Reveal';
import { CountUp } from '../profile/CountUp';
import { StaticSquare, STATUS_LEVEL } from '../progress/ProgressSquare';

const STATUS_TEXT = { todo: 'not started', tried: 'in progress', done: 'done' } as const;
const pad = (n: number) => String(n).padStart(2, '0');

/** The math tracks as an index: a numbered heading on the left, the lessons as ruled rows on the right. */
export const LearnOverview: React.FC = () => {
  const { progress, doneLessons } = useProgressData();
  const next = nextIncompleteLesson((id) => doneLessons.has(id));
  const started = doneLessons.size > 0;

  return (
    <div className="flex flex-col gap-14">
      <div className="enter flex flex-wrap items-end justify-between gap-6 border-b border-ink pb-6" style={{ '--i': 1 } as React.CSSProperties}>
        <div className="flex flex-col gap-4">
          <span className="num text-[2.4rem]">
            <CountUp value={doneLessons.size} /> <span className="text-muted">of</span> {TOTAL_LESSONS}
            <span className="label ml-3 align-middle">lessons done</span>
          </span>
          <div className="flex max-w-[34rem] flex-wrap gap-1" aria-hidden="true">
            {ALL_LESSONS.map((l) => (
              <StaticSquare key={l.id} size="sm" level={STATUS_LEVEL[lessonStatus(progress, l.id)]} />
            ))}
          </div>
        </div>
        {next ? (
          <Link to={lessonPath(next.trackId, next.slug)} className="btn btn-primary btn-lg !h-auto min-h-12 max-w-full !whitespace-normal py-3 text-left sm:text-center">
            {started ? 'Continue' : 'Start with'}: {next.title}
            <span aria-hidden="true" className="btn-arrow">→</span>
          </Link>
        ) : (
          <span className="label !text-ink">Every lesson complete</span>
        )}
      </div>

      <div className="flex flex-col">
        {TRACKS.map((track, ti) => {
          const done = track.lessons.filter((l) => doneLessons.has(l.id)).length;
          return (
            <section
              key={track.id}
              id={track.id}
              aria-labelledby={`track-${track.id}`}
              className="grid gap-6 border-b border-line py-10 first:pt-0 lg:grid-cols-12 lg:gap-10"
            >
              <Reveal className="flex flex-col gap-3 lg:sticky lg:top-32 lg:col-span-4 lg:self-start">
                <span className="label tabular-nums !text-ink">{pad(ti + 1)}</span>
                <h2 id={`track-${track.id}`} className="display text-[clamp(2rem,3.4vw,3rem)]">
                  {track.title}
                </h2>
                <p className="max-w-[30ch] text-[0.95rem] text-muted">{track.blurb}</p>
                <p className="label tabular-nums">
                  {done}/{track.lessons.length} done
                </p>
              </Reveal>

              <ul className="lg:col-span-8">
                {track.lessons.map((lesson, li) => {
                  const status = lessonStatus(progress, lesson.id);
                  return (
                    <Reveal as="li" key={lesson.id} index={Math.min(li, 4)} className="border-t border-line first:border-t-0 lg:first:border-t">
                      <Link
                        to={lessonPath(lesson.trackId, lesson.slug)}
                        className="row-proof grid grid-cols-[1rem_1fr_auto] items-center gap-4 py-4"
                      >
                        <StaticSquare level={STATUS_LEVEL[status]} />
                        <span className="display text-[1.35rem] sm:text-[1.55rem]">{lesson.title}</span>
                        <span className="sr-only">, {STATUS_TEXT[status]}</span>
                        <span className="label tabular-nums">{lesson.minutes} min</span>
                      </Link>
                    </Reveal>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="label flex flex-wrap justify-end gap-x-6 gap-y-2">
        <span className="flex items-center gap-2">
          <StaticSquare size="sm" level={0} /> Not started
        </span>
        <span className="flex items-center gap-2">
          <StaticSquare size="sm" level={2} /> In progress
        </span>
        <span className="flex items-center gap-2">
          <StaticSquare size="sm" level={4} /> Done
        </span>
      </div>
    </div>
  );
};
