import React from 'react';
import { Link } from 'react-router-dom';
import { PAGE_PATHS } from '../lib/routes';
import { TONES, TONE_ORDER, type Tone } from '../lib/tone';

interface FooterProps {
  tone: Tone;
  onToneChange: (tone: Tone) => void;
  /** Whether the snowfall is on. Leave both snow props out to hide the switch. */
  snow?: boolean;
  onSnowChange?: (on: boolean) => void;
}

const LINK = 'link w-fit text-[0.9rem] text-ink/80 hover:text-ink';
const HEADING = 'label mb-1 block';

/** The colophon. Always night, so every page ends on the same dark note. */
export const Footer: React.FC<FooterProps> = ({ tone, onToneChange, snow, onSnowChange }) => (
  <footer className="snow-roof tone-night relative z-10 border-t border-line bg-canvas pb-24 sm:pb-0">
    <div className="container-shell grid gap-12 py-14 md:grid-cols-12">
      <div className="md:col-span-5">
        <p className="display text-[2.4rem]">
          Uzbit<span aria-hidden="true" className="snow-dust ml-[3px] inline-block h-[0.22em] w-[0.22em] bg-accent" />
        </p>
        <p className="mt-4 max-w-[34ch] text-[0.95rem] text-muted">
          Lessons you can push on, a grapher, solids you can turn, and a judge that tells you which test broke.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4 md:col-span-7">
        <div className="flex flex-col gap-2.5">
          <span className={HEADING}>Learn</span>
          <Link to={PAGE_PATHS.curriculum} className={LINK}>Learning paths</Link>
          <Link to={PAGE_PATHS.reference} className={LINK}>Formulas</Link>
          <Link to={PAGE_PATHS.dashboard} className={LINK}>Your dashboard</Link>
        </div>
        <div className="flex flex-col gap-2.5">
          <span className={HEADING}>Explore</span>
          <Link to={PAGE_PATHS.graphing} className={LINK}>Graph a function</Link>
          <Link to={PAGE_PATHS.geometry} className={LINK}>Geometry calculator</Link>
          <Link to={PAGE_PATHS.threed} className={LINK}>3D shapes</Link>
        </div>
        <div className="flex flex-col gap-2.5">
          <span className={HEADING}>Practice</span>
          <Link to={PAGE_PATHS.code} className={LINK}>Coding problems</Link>
        </div>
        <div className="flex flex-col gap-2.5">
          <span className={HEADING} id="tone-label">Reading surface</span>
          <div role="group" aria-labelledby="tone-label" className="-ml-[0.7rem] flex">
            {TONE_ORDER.map((key) => (
              <button key={key} type="button" onClick={() => onToneChange(key)} aria-pressed={tone === key} className="tab">
                {TONES[key].label}
              </button>
            ))}
          </div>
          {onSnowChange && (
            <>
              <span className={`${HEADING} mt-4`} id="snow-label">Snow</span>
              <div role="group" aria-labelledby="snow-label" className="-ml-[0.7rem] flex">
                <button type="button" onClick={() => onSnowChange(true)} aria-pressed={!!snow} className="tab">On</button>
                <button type="button" onClick={() => onSnowChange(false)} aria-pressed={!snow} className="tab">Off</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>

    <div className="border-t border-line">
      <div className="container-shell label flex flex-col justify-between gap-1 py-5 tabular-nums sm:flex-row">
        <span>&copy; {new Date().getFullYear()} Uzbit</span>
        <span>Set in Newsreader, Hanken Grotesk and Martian Mono</span>
      </div>
    </div>
  </footer>
);
