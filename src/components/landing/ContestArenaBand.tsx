import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PROBLEM_POINTS, TIERS } from '../../lib/scoring';
import { PAGE_PATHS } from '../../lib/routes';
import { LivePlateCanvas } from '../../ui/LivePlateCanvas';
import { gsap, ScrollTrigger, useGSAP } from '../../ui/gsap';

const arenaMonolithUrl = `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'}plates/arena-monolith.jpg`;

function nextContestTarget(): number {
  const now = new Date();
  // Next Saturday 14:00 UTC (deterministic weekly contest cadence)
  const day = now.getUTCDay();
  const daysUntilSat = (6 - day + 7) % 7 || 7;
  const target = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilSat, 14, 0, 0);
  return target;
}

function formatCountdown(ms: number): { d: string; h: string; m: string; s: string } {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { d: pad(d), h: pad(h), m: pad(m), s: pad(s) };
}

/**
 * Full-bleed Contests & Rating Ladder showcase backed by the Obsidian Monolith
 * WebGL2 live shader plate. Connects real scoring tiers to upcoming rated rounds.
 */
export const ContestArenaBand: React.FC = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const [target] = useState<number>(() => nextContestTarget());
  const [remaining, setRemaining] = useState<number>(() => Math.max(0, target - Date.now()));

  useEffect(() => {
    const id = window.setInterval(() => {
      setRemaining(Math.max(0, target - Date.now()));
    }, 1000);
    return () => window.clearInterval(id);
  }, [target]);

  useGSAP(
    () => {
      gsap.fromTo(
        '.tier-meter-fill',
        { scaleX: 0 },
        {
          scaleX: 1,
          duration: 0.9,
          stagger: 0.08,
          ease: 'pressProof',
          transformOrigin: 'left center',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 72%',
            once: true,
          },
        },
      );
    },
    { scope: sectionRef },
  );

  const cd = formatCountdown(remaining);
  const maxTier = TIERS[TIERS.length - 1].min || 300;

  return (
    <section
      ref={sectionRef}
      aria-labelledby="contests-heading"
      className="relative min-h-[42rem] overflow-hidden border-y border-line bg-canvas"
    >
      <LivePlateCanvas src={arenaMonolithUrl} focalX={0.72} focalY={0.5} refraction={0.75} parallax={0.8} />

      {/* Left readability scrim so bone type stays razor sharp against the obsidian monolith */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0C0B0A]/92 via-[#0C0B0A]/76 to-[#0C0B0A]/45"
      />

      <div className="container-shell relative z-10 grid gap-14 py-20 lg:grid-cols-12 lg:py-28">
        {/* Left: Rated Contest Announcement & Live Clock */}
        <div className="flex flex-col justify-between gap-10 lg:col-span-6">
          <div className="flex flex-col gap-6">
            <div className="label flex items-center gap-4">
              <span className="text-ink! tabular-nums">02</span>
              <span className="h-px w-10 bg-accent" aria-hidden="true" />
              <span>Contests &amp; Rating</span>
            </div>

            <h2 id="contests-heading" className="display text-[clamp(2.5rem,5.2vw,4.5rem)] leading-[0.94]">
              Compete against the clock.
            </h2>

            <p className="max-w-[44ch] text-[1.02rem] text-muted">
              Every accepted submission and upcoming rated round feeds one transparent rating ladder. Solve fast, minimize wrong-answer penalties, and climb from Newcomer to Master.
            </p>
          </div>

          {/* Upcoming Round Architectural Ticket */}
          <div className="border border-line bg-[#0C0B0A]/85 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
              <span className="font-label text-[0.65rem] uppercase tracking-[0.14em] text-accent">
                Next Rated Window · Uzbit Open #01
              </span>
              <span className="font-label text-[0.65rem] uppercase tracking-[0.12em] text-muted">
                120 min · 5 Problems
              </span>
            </div>

            <div className="my-6 grid grid-cols-4 gap-3 text-center">
              {[
                ['Days', cd.d],
                ['Hours', cd.h],
                ['Min', cd.m],
                ['Sec', cd.s],
              ].map(([unit, val]) => (
                <div key={unit} className="border border-line/80 py-3">
                  <div className="num text-[clamp(1.75rem,3vw,2.6rem)] leading-none tabular-nums text-ink">{val}</div>
                  <div className="mt-1.5 font-label text-[0.58rem] uppercase tracking-[0.14em] text-muted">{unit}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="font-label text-[0.65rem] uppercase tracking-[0.11em] text-muted">
                Easy +{PROBLEM_POINTS.easy} · Medium +{PROBLEM_POINTS.medium} · Hard +{PROBLEM_POINTS.hard}
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to={PAGE_PATHS.leaderboard} className="btn btn-secondary btn-sm">
                  View Standings
                </Link>
                <Link to={PAGE_PATHS.code} className="btn btn-primary btn-sm">
                  Warm Up Now →
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Real Rating Tier Ladder */}
        <div className="flex flex-col justify-end lg:col-span-5 lg:col-start-8">
          <div className="border border-line bg-[#0C0B0A]/85 p-6 sm:p-8">
            <div className="mb-6 flex items-baseline justify-between border-b border-line pb-4">
              <span className="label text-ink!">Official Rating Ladder</span>
              <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">
                Verified Server Judge
              </span>
            </div>

            <ol className="flex flex-col gap-5">
              {TIERS.map((tier, idx) => {
                const widthPct = Math.max(12, Math.round((tier.min / maxTier) * 100));
                const isTop = idx === TIERS.length - 1;
                return (
                  <li key={tier.name} className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between">
                      <span className="display text-[1.45rem] leading-none text-ink">{tier.name}</span>
                      <span className="font-label text-[0.7rem] tabular-nums text-muted">
                        {tier.min === 0 ? '0 pts' : `${tier.min}+ pts`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-panel">
                      <div
                        className={`tier-meter-fill h-full ${isTop ? 'bg-accent' : 'bg-ink/85'}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>

            <p className="mt-6 border-t border-line pt-4 font-label text-[0.625rem] uppercase tracking-[0.1em] text-muted">
              Only first accepted attempts score · Failed runs capped at 30% penalty
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ContestArenaBand;
