import React from 'react';
import { Link } from 'react-router-dom';
import { LayoutGroup, motion } from 'motion/react';
import { PAGE_PATHS } from '../lib/routes';
import { TONES, TONE_ORDER, type Tone } from '../lib/tone';
import { Reveal } from '../ui/Reveal';
import { RuleDraw } from '../ui/RuleDraw';
import { TRANSITION_LAYOUT } from '../ui/motion';

interface FooterProps {
  tone: Tone;
  onToneChange: (tone: Tone) => void;
  /** Whether the snowfall is on. Leave both snow props out to hide the switch. */
  snow?: boolean;
  onSnowChange?: (on: boolean) => void;
}

const LINK =
  'group link inline-flex w-fit items-center gap-1.5 text-[0.9rem] text-ink/80 transition-[color,transform,background-size] duration-500 ease-[var(--ease)] hover:translate-x-1 hover:text-ink';
const HEADING = 'label mb-1 block';

const FooterLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className={LINK}>
    <span>{children}</span>
    <span
      aria-hidden="true"
      className="inline-block -translate-x-1 text-[0.75rem] opacity-0 transition-[opacity,transform] duration-500 ease-[var(--ease)] group-hover:translate-x-0 group-hover:opacity-70"
    >
      →
    </span>
  </Link>
);

/** The colophon. Always night, so every page ends on the same dark note. */
export const Footer: React.FC<FooterProps> = ({ tone, onToneChange, snow, onSnowChange }) => (
  <footer className="snow-roof tone-night relative z-10 border-t border-line bg-canvas pb-24 sm:pb-0">
    <RuleDraw className="pointer-events-none absolute inset-x-0 top-[-1px] !bg-ink/25" />

    <div className="container-shell grid gap-12 py-14 md:grid-cols-12">
      <Reveal className="md:col-span-5" index={0}>
        <Link to={PAGE_PATHS.overview} className="group inline-flex items-baseline" aria-label="Uzbit home">
          <span className="display text-[2.4rem]">Uzbit</span>
          <span
            aria-hidden="true"
            className="snow-dust ml-[3px] inline-block h-[0.22em] w-[0.22em] bg-accent transition-transform duration-700 ease-[var(--ease)] group-hover:rotate-90 group-hover:scale-110"
          />
        </Link>
        <p className="mt-4 max-w-[34ch] text-[0.95rem] text-muted">
          Lessons you can push on, a grapher, solids you can turn, and a judge that tells you which test broke.
        </p>
      </Reveal>

      <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4 md:col-span-7">
        <Reveal className="flex flex-col gap-2.5" index={1}>
          <span className={HEADING}>Learn</span>
          <FooterLink to={PAGE_PATHS.curriculum}>Learning paths</FooterLink>
          <FooterLink to={PAGE_PATHS.reference}>Formulas</FooterLink>
          <FooterLink to={PAGE_PATHS.dashboard}>Your dashboard</FooterLink>
        </Reveal>
        <Reveal className="flex flex-col gap-2.5" index={2}>
          <span className={HEADING}>Explore</span>
          <FooterLink to={PAGE_PATHS.graphing}>Graph a function</FooterLink>
          <FooterLink to={PAGE_PATHS.geometry}>Geometry calculator</FooterLink>
        </Reveal>
        <Reveal className="flex flex-col gap-2.5" index={3}>
          <span className={HEADING}>Practice</span>
          <FooterLink to={PAGE_PATHS.code}>Coding problems</FooterLink>
          <FooterLink to={PAGE_PATHS.leaderboard}>Leaderboard</FooterLink>
        </Reveal>
        <Reveal className="flex flex-col gap-2.5" index={4}>
          <span className={HEADING} id="tone-label">Reading surface</span>
          <LayoutGroup id="footer-tone">
            <div role="group" aria-labelledby="tone-label" className="-ml-[0.7rem] flex">
              {TONE_ORDER.map((key) => {
                const active = tone === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onToneChange(key)}
                    aria-pressed={active}
                    className="tab tab-motion"
                  >
                    {TONES[key].label}
                    {active && (
                      <motion.span
                        layoutId="footer-tone-rule"
                        aria-hidden="true"
                        transition={TRANSITION_LAYOUT}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          {onSnowChange && (
            <>
              <span className={`${HEADING} mt-4`} id="snow-label">Snow</span>
              <LayoutGroup id="footer-snow">
                <div role="group" aria-labelledby="snow-label" className="-ml-[0.7rem] flex">
                  {([
                    { on: true, label: 'On' },
                    { on: false, label: 'Off' },
                  ] as const).map((item) => {
                    const active = Boolean(snow) === item.on;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => onSnowChange(item.on)}
                        aria-pressed={active}
                        className="tab tab-motion"
                      >
                        {item.label}
                        {active && (
                          <motion.span
                            layoutId="footer-snow-rule"
                            aria-hidden="true"
                            transition={TRANSITION_LAYOUT}
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            </>
          )}
        </Reveal>
      </div>
    </div>

    <div className="relative border-t border-line">
      <RuleDraw delay={120} className="pointer-events-none absolute inset-x-0 top-[-1px] !bg-ink/15" />
      <Reveal index={2} className="container-shell label flex flex-col justify-between gap-1 py-5 tabular-nums sm:flex-row">
        <span>&copy; {new Date().getFullYear()} Uzbit</span>
        <span>Set in Newsreader, Hanken Grotesk and Martian Mono</span>
      </Reveal>
    </div>
  </footer>
);
