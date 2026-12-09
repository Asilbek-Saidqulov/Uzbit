import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useProgressData } from '../lib/ProgressProvider';
import { getTrack, nextIncompleteLesson, TOTAL_LESSONS, TRACKS } from '../data/mathLessons';
import { PROBLEMS } from '../judge/data/problems';
import { LANGUAGE_META } from '../judge/types';
import { lessonPath, PAGE_PATHS } from '../lib/routes';
import { Reveal } from '../ui/Reveal';
import { RuleDraw } from '../ui/RuleDraw';
import { SplitReveal } from '../ui/SplitReveal';
import { Magnetic } from '../ui/Magnetic';
import { CountUp } from './profile/CountUp';
import { LandingLab } from './landing/LandingLab';
import { NewYearCountdown } from '../snow/NewYearCountdown';
import { KaTeX } from './KaTeX.tsx';

// The 3D scene stays out of the landing-page request until it is near the viewport.
const SolidShowcase = React.lazy(() => import('./landing/SolidShowcase'));
const SOLID_SHOWCASE_PLACEHOLDER = <div className="tone-night aspect-2/1 w-full border border-line bg-panel" aria-hidden="true" />;

const LazySolidShowcase: React.FC = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '0px 0px 180px 0px' },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={hostRef}
      role="region"
      aria-label="Interactive 3D model"
      tabIndex={visible ? undefined : 0}
      onFocus={() => setVisible(true)}
      data-cursor="view"
      data-cursor-label="Drag"
    >
      {visible ? <Suspense fallback={SOLID_SHOWCASE_PLACEHOLDER}><SolidShowcase /></Suspense> : SOLID_SHOWCASE_PLACEHOLDER}
    </div>
  );
};

const judgeServiceOn = Boolean((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_JUDGE0_URL);

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;
const pad = (n: number) => String(n).padStart(2, '0');

/** What drifts past in the ticker between the opening and the first section. Purely decorative. */
const FORMULAS = [
  'a^2 + b^2 = c^2',
  'e^{i\\pi} + 1 = 0',
  'V = \\frac{1}{3}\\pi r^2 h',
  '\\sin^2\\theta + \\cos^2\\theta = 1',
  '\\frac{\\Delta y}{\\Delta x} = f\'(x)',
];

/** A section's running head: its number, its name, and a hairline that carries the eye across. */
const Folio: React.FC<{ n: string; name: string }> = ({ n, name }) => (
  <div className="label flex items-center gap-4">
    <span className="text-ink! tabular-nums">{n}</span>
    <RuleDraw className="w-10! shrink-0" />
    {name}
  </div>
);


/**
 * The section number, set huge and printed in the hairline colour so it reads as paper texture rather than content.
 * It sits behind the section (-z-10), drifts a little against the scroll where the browser supports it, and is hidden
 * from assistive technology. Place it inside a `relative` section.
 */
const Numeral: React.FC<{ n: string; className?: string }> = ({ n, className = '' }) => (
  <span
    aria-hidden="true"
    className={`num drift pointer-events-none absolute -z-10 select-none text-[clamp(9rem,22vw,20rem)] leading-none text-line ${className}`}
  >
    {n}
  </span>
);

/** Button text that rolls up on hover and is replaced by an identical copy (see .roll in index.css). */
const Roll: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="roll">
    <span>{children}</span>
    <span aria-hidden="true">{children}</span>
  </span>
);

/** A full-bleed ticker of formulas, set between hairlines. Decorative, so it is hidden from screen readers. */
const Interlude: React.FC = () => (
  <div className="relative left-1/2 w-screen -translate-x-1/2" aria-hidden="true">
    <div className="marquee border-y border-line py-5" style={{ '--marquee-gap': '4rem' } as React.CSSProperties}>
      {[0, 1].map((copy) => (
        <div key={copy} className="marquee-track items-center">
          {FORMULAS.map((formula) => (
            <React.Fragment key={formula}>
              <span className="display shrink-0 whitespace-nowrap text-[clamp(2.2rem,5vw,4.5rem)] leading-none text-ink/85">
                <KaTeX math={formula} />
              </span>
              <i className="block h-2 w-2 shrink-0 bg-accent" />
            </React.Fragment>
          ))}
        </div>
      ))}
    </div>
  </div>
);

const Meter: React.FC<{ level: 1 | 2 | 3 }> = ({ level }) => (
  <span className="inline-flex gap-0.75" aria-hidden="true">
    {[1, 2, 3].map((n) => (
      <i key={n} className={`block h-0.75 w-3 ${n <= level ? 'bg-ink' : 'bg-line'}`} />
    ))}
  </span>
);

/**
 * The front page, for people who are new here. Signed-in learners never see it: they go straight to their dashboard.
 * It leads with something to do (change a number, break a program) rather than something to read.
 */
export const Landing: React.FC = () => {
  const { user, loading, configured } = useAuth();
  const { doneLessons, attempts } = useProgressData();

  if (user) return <Navigate to={PAGE_PATHS.dashboard} replace />;
  if (loading) {
    return (
      <p role="status" className="label py-24 text-center">
        Opening Uzbit…
      </p>
    );
  }

  const hasLocalProgress = doneLessons.size > 0 || attempts.length > 0;
  const next = nextIncompleteLesson((id) => doneLessons.has(id));
  const firstTrack = TRACKS[0];
  const path = firstTrack.lessons.slice(0, 5);
  const sample = PROBLEMS.filter((p) => p.tests.some((t) => t.example)).slice(0, 5);

  const facts: [number, string][] = [
    [TRACKS.length, 'learning paths'],
    [TOTAL_LESSONS, 'short lessons'],
    [PROBLEMS.length, 'coding problems'],
    [Object.keys(LANGUAGE_META).length, 'programming languages'],
  ];

  // With accounts on, the way in is to sign up. Without a backend, there is nothing to sign up to.
  const primary = configured ? { to: PAGE_PATHS.signup, label: 'Create a free account' } : { to: PAGE_PATHS.curriculum, label: 'Start learning' };
  const secondary = configured ? { to: PAGE_PATHS.login, label: 'Log in' } : { to: PAGE_PATHS.code, label: 'Try the coding practice' };

  return (
    <div className="flex flex-col gap-24 sm:gap-32">
      {hasLocalProgress && (
        <aside aria-label="Welcome back" className="-mb-10 flex w-full flex-wrap items-center justify-between gap-4 border-y border-line py-4">
          <p className="text-[0.95rem]">
            Welcome back.{' '}
            {next && (
              <>
                Next up: <strong className="font-semibold">{next.title}</strong>, in {getTrack(next.trackId)?.title}.
              </>
            )}
          </p>
          <div className="flex gap-2">
            {next && (
              <Link to={lessonPath(next.trackId, next.slug)} className="btn btn-primary btn-sm">
                Continue
              </Link>
            )}
            <Link to={PAGE_PATHS.dashboard} className="btn btn-secondary btn-sm">
              Open dashboard
            </Link>
          </div>
        </aside>
      )}

      {/* Opening: the promise, then the proof, right away */}
      <section aria-labelledby="hero-heading" className="flex flex-col gap-14">
        <div className="flex flex-col gap-10">
          <p className="label enter" style={{ '--i': 0 } as React.CSSProperties}>
            A free workbench for math and code
          </p>
          {/* Two lines on purpose: the second steps in by one grid column (on wide screens), so the headline is not a flat block. */}
          <h1 id="hero-heading" className="display text-[clamp(3rem,8.4vw,7.5rem)] leading-[0.92]">
            <SplitReveal as="span" text="Math you can move." className="block" />
            <SplitReveal as="span" text="Code you can break." delay={380} className="block lg:pl-[8.33%]" />
          </h1>
        </div>

        <div className="grid gap-10 lg:grid-cols-12">
          <div className="enter flex flex-col gap-8 lg:col-span-6" style={{ '--i': 5 } as React.CSSProperties}>
            <p className="lede max-w-[34ch] text-[1.5rem]!">
              Algebra, geometry, calculus and programming, learned by pushing on them. When something breaks, you see where and why.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Magnetic>
                <Link to={primary.to} className="btn btn-primary btn-lg">
                  <Roll>{primary.label}</Roll>
                  <span aria-hidden="true" className="btn-arrow">→</span>
                </Link>
              </Magnetic>
              <Link to={secondary.to} className="btn btn-secondary btn-lg">
                <Roll>{secondary.label}</Roll>
              </Link>
            </div>
            <p className="label">{configured ? 'No card needed. Your progress follows you to every device.' : 'Free to use. Your progress is saved in this browser.'}</p>
          </div>

          <div className="flex flex-col lg:col-span-5 lg:col-start-8">
            {/* A definition list reads label, then value. flex-col-reverse puts the big number on top visually. */}
            <dl className="enter snow-ledge grid grid-cols-2 border-t border-line" style={{ '--i': 6 } as React.CSSProperties}>
              {facts.map(([value, label], i) => (
                <div key={label} className={`flex flex-col-reverse justify-end gap-2 border-b border-line py-5 ${i % 2 === 0 ? 'border-r pr-5' : 'pl-5'}`}>
                  <dt className="label">{label}</dt>
                  <dd className="num text-[clamp(3rem,5vw,4.5rem)]">
                    <CountUp value={value} />
                  </dd>
                </div>
              ))}
            </dl>
            <NewYearCountdown className="enter mt-8" />
          </div>
        </div>

        <Reveal variant="wipe-up" className="flex flex-col gap-4">
          <div className="label flex items-center gap-4">
            <span className="text-ink!">Plate 01</span>
            <RuleDraw className="w-10! shrink-0" />
            Drag a slider. The curve and the program change together.
          </div>
          <LandingLab />
        </Reveal>
      </section>

      <Interlude />

      {/* 01 Learn: a real path, with real lessons */}
      <section aria-labelledby="learn-heading" className="relative grid gap-12 lg:grid-cols-12">
        <Numeral n="01" className="-top-20 right-0" />
        <Reveal className="flex flex-col gap-6 lg:col-span-5 lg:sticky lg:top-[calc(var(--header-h)+2rem)] lg:self-start">
          <Folio n="01" name="Learn" />
          <SplitReveal as="h2" id="learn-heading" text="One idea per lesson." inView className="display block text-[clamp(2.4rem,4.6vw,4rem)]" />
          <p className="max-w-[40ch] text-[1.02rem] text-muted">
            Each lesson gives you something to move and a question to check that it landed. Work down a path, or jump to what you need this week.
          </p>
          <Link to={PAGE_PATHS.curriculum} className="btn btn-secondary self-start">
            <Roll>See all {TOTAL_LESSONS} lessons</Roll>
            <span aria-hidden="true" className="btn-arrow">→</span>
          </Link>
        </Reveal>

        <div className="lg:col-span-6 lg:col-start-7">
          <Reveal>
            <p className="label border-b border-line pb-3">
              <span className="text-ink!">{firstTrack.title}</span>
              <span className="mx-3" aria-hidden="true">
                /
              </span>
              {firstTrack.blurb}
            </p>
          </Reveal>
          <ol>
            {path.map((lesson, i) => (
              <Reveal as="li" key={lesson.id} index={i} className="border-b border-line">
                <Link
                  to={lessonPath(lesson.trackId, lesson.slug)}
                  className="row-proof group grid grid-cols-[2.5rem_1fr_auto] items-baseline gap-3 py-5"
                >
                  <span className="label tabular-nums">{pad(i + 1)}</span>
                  <span className="display text-[1.6rem] sm:text-[1.9rem]">{lesson.title}</span>
                  <span className="label tabular-nums">{lesson.minutes} min</span>
                </Link>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* 02 Explore: a real 3D solid */}
      <section aria-labelledby="explore-heading" className="relative flex flex-col gap-10">
        <Numeral n="02" className="-left-2 -top-20" />
        <Reveal className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Folio n="02" name="Explore" />
          </div>
          <div className="flex flex-col gap-5 lg:col-span-7">
            <SplitReveal as="h2" id="explore-heading" text="Every shape, from every side." inView className="display block text-[clamp(2.4rem,4.6vw,4rem)]" />
            <p className="max-w-[52ch] text-[1.02rem] text-muted">
              Turn a solid with your mouse or finger. Change an edge or a height and the volume and surface area follow, with each step of the working shown.
            </p>
          </div>
        </Reveal>
        <Reveal variant="wipe-up" className="flex flex-col gap-4">
          <div className="label flex items-center gap-4">
            <span className="text-ink!">Plate 02</span>
            <RuleDraw className="w-10! shrink-0" />
            Turn the solid. The numbers follow.
          </div>
          {/* The page cursor grows over the scene and says what to do. */}
          <LazySolidShowcase />
        </Reveal>
      </section>

      {/* 03 Practice: the terminal */}
      <section aria-labelledby="practice-heading" className="relative grid gap-12 lg:grid-cols-12">
        <Numeral n="03" className="-top-20 right-0" />
        <Reveal className="order-1 flex flex-col gap-6 lg:order-2 lg:col-span-5 lg:col-start-8">
          <Folio n="03" name="Practice" />
          <SplitReveal as="h2" id="practice-heading" text="Run it. Read the error." inView className="display block text-[clamp(2.4rem,4.6vw,4rem)]" />
          <p className="max-w-[40ch] text-[1.02rem] text-muted">The terminal prints what a real one prints, so you learn to read errors the way programmers do.</p>
          <ol className="flex flex-col">
            {[
              'Every error names its file, line and column, with a marker under the exact spot.',
              'Click a line in the error and the editor jumps to it.',
              'Wrong lines are underlined in your code, where you wrote them.',
            ].map((t, i) => (
              <Reveal as="li" key={t} index={i} className="grid grid-cols-[2rem_1fr] gap-2 border-t border-line py-3 text-[0.95rem]">
                <span className="label tabular-nums">{pad(i + 1)}</span>
                {t}
              </Reveal>
            ))}
          </ol>
          <Link to={PAGE_PATHS.code} className="btn btn-secondary self-start">
            <Roll>Open the coding practice</Roll>
            <span aria-hidden="true" className="btn-arrow">→</span>
          </Link>
        </Reveal>

        <div className="order-2 lg:order-1 lg:col-span-6">
          <Reveal>
            <p className="label border-b border-line pb-3">
              <span className="text-ink!">Problems to start with</span>
            </p>
          </Reveal>
          <ul>
            {sample.map((p, i) => (
              <Reveal as="li" key={p.id} index={i} className="border-b border-line">
                <Link
                  to={`${PAGE_PATHS.code}?problem=${p.id}`}
                  className="row-proof group grid grid-cols-[1fr_auto] items-center gap-4 py-4"
                >
                  <span className="display text-[1.4rem]">{p.title}</span>
                  <span className="label flex items-center gap-3">
                    {p.difficulty}
                    <Meter level={LEVEL[p.difficulty]} />
                  </span>
                </Link>
              </Reveal>
            ))}
          </ul>
          <p className="label mt-4 normal-case tracking-normal">
            {Object.values(LANGUAGE_META)
              .map((l) => l.label)
              .join(' · ')}
            {' — '}
            {judgeServiceOn ? 'in-browser sandbox + live judge server.' : 'runs directly in your browser.'}
          </p>
        </div>
      </section>

      {/* Close */}
      <section aria-labelledby="final-heading" className="relative pt-10">
        <RuleDraw strong className="mb-10" />
        <Reveal className="flex flex-col items-start gap-10">
          <SplitReveal
            as="h2"
            id="final-heading"
            inView
            text={`Your first lesson takes about ${TRACKS[0].lessons[0].minutes} minutes.`}
            className="display block max-w-[18ch] text-[clamp(2.8rem,7vw,6.5rem)] leading-[0.92]"
          />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Magnetic>
              <Link to={primary.to} className="btn btn-primary btn-lg">
                <Roll>{primary.label}</Roll>
                <span aria-hidden="true" className="btn-arrow">→</span>
              </Link>
            </Magnetic>
            <Link to={secondary.to} className="btn btn-secondary btn-lg">
              <Roll>{secondary.label}</Roll>
            </Link>
          </div>
        </Reveal>
      </section>
    </div>
  );
};