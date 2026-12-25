import React from 'react';
import { Link } from 'react-router-dom';
import { ALL_LESSONS, nextIncompleteLesson, TOTAL_LESSONS, TRACKS } from '../../data/mathLessons';
import { lessonPath } from '../../lib/routes';
import { lessonStatus } from '../../lib/progress';
import { useProgressData } from '../../lib/ProgressProvider';
import { PageBanner } from '../../ui/PageBanner';
import { Reveal } from '../../ui/Reveal';
import { CountUp } from '../profile/CountUp';
import { StaticSquare, STATUS_LEVEL } from '../progress/ProgressSquare';

const STATUS_TEXT = { todo: 'not started', tried: 'in progress', done: 'done' } as const;
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Full-bleed Knowledge Index Hero + sticky numbered curriculum tracks.
 */
export const LearnOverview: React.FC = () => {
  const { progress, doneLessons } = useProgressData();
  const next = nextIncompleteLesson((id) => doneLessons.has(id));
  const started = doneLessons.size > 0;

  return (
    <div className="flex flex-col">
      <PageBanner
        plate="prism"
        horizon
        kicker="02 / Learn"
        title="Learning paths"
        lead="Short interactive lessons. Each gives you something to manipulate and a checkpoint question to verify understanding."
        aside={
          <div className="flex flex-col gap-5 border border-line bg-[#0C0B0A]/85 p-6">
            <div className="flex items-baseline justify-between border-b border-line pb-3">
              <span className="num text-[2.2rem] leading-none text-ink">
                <CountUp value={doneLessons.size} /> <span className="text-muted">of</span> {TOTAL_LESSONS}
              </span>
              <span className="label">lessons done</span>
            </div>

            <div className="flex flex-wrap gap-1.5" aria-hidden="true">
              {ALL_LESSONS.map((l) => (
                <StaticSquare key={l.id} size="sm" level={STATUS_LEVEL[lessonStatus(progress, l.id)]} />
              ))}
            </div>

            {next ? (
              <Link
                to={lessonPath(next.trackId, next.slug)}
                className="btn btn-primary !h-auto min-h-11 w-full justify-between !whitespace-normal py-2.5 text-left"
              >
                <span>{started ? 'Continue' : 'Start with'}: {next.title}</span>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            ) : (
              <span className="label !text-accent">Every lesson complete</span>
            )}
          </div>
        }
      />

      <div className="container-shell flex flex-col gap-12 py-12">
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
                <Reveal className="flex flex-col gap-3 lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
                  <span className="label tabular-nums !text-accent">{pad(ti + 1)}</span>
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
    </div>
  );
};
