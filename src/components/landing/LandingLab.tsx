import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Terminal, type TermEntry } from '../../judge/components/Terminal';
import { FAIL_LINE, LAB_FILE, labSource, realRoots, runLab, type LabState } from '../../lib/rootsLab';
import { EASE_PROOF } from '../../ui/motion';

const X_MIN = -6;
const X_MAX = 6;
const Y_MIN = -12;
const Y_MAX = 12;
const W = 440;
const H = 320;
const START: LabState = { a: 1, b: -2, c: -3 };

const sx = (x: number) => ((x - X_MIN) / (X_MAX - X_MIN)) * W;
const sy = (y: number) => H - ((y - Y_MIN) / (Y_MAX - Y_MIN)) * H;

const MINUS = '\u2212';
const signed = (n: number) => (n < 0 ? `${MINUS}${Math.abs(n)}` : String(n));

/** y = ax² + bx + c, written the way it would be on paper. */
function equation({ a, b, c }: LabState): string {
  const terms: string[] = [];
  const add = (coef: number, body: string) => {
    if (coef === 0) return;
    const mag = Math.abs(coef) === 1 && body ? '' : String(Math.abs(coef));
    terms.push(`${terms.length === 0 ? (coef < 0 ? MINUS : '') : coef < 0 ? ` ${MINUS} ` : ' + '}${mag}${body}`);
  };
  add(a, 'x²');
  add(b, 'x');
  add(c, '');
  return `y = ${terms.length ? terms.join('') : '0'}`;
}

const KEYWORDS = /^(import|if|else)$/;

/** Light colouring for the few Python tokens the lab uses: keywords in the accent, literals in ochre. */
function colour(line: string): React.ReactNode[] {
  const parts = line.split(/("[^"]*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][\w.]*\b)/g);
  return parts.map((part, i) => {
    if (!part) return null;
    if (part.startsWith('"')) return <span key={i} className="text-highlight">{part}</span>;
    if (/^\d/.test(part)) return <span key={i} className="text-highlight">{part}</span>;
    if (KEYWORDS.test(part)) return <span key={i} className="text-accent">{part}</span>;
    if (part === 'print' || part === 'math.sqrt') return <span key={i} className="font-semibold">{part}</span>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const Slider: React.FC<{ name: 'a' | 'b' | 'c'; value: number; min: number; max: number; onChange: (v: number) => void }> = ({ name, value, min, max, onChange }) => (
  <label className="grid grid-cols-[4.5rem_1fr] items-center gap-4">
    <span className="label !text-ink normal-case tabular-nums">
      {name} = {signed(value)}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={1}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-valuetext={`${name} equals ${value}`}
      className="w-full"
    />
  </label>
);

/**
 * The page's one big moment: a graph and the Python that solves it, side by side. Move a slider and both change.
 * Set a to 0 and the program fails the way a real one does, with the file, line and column in the terminal.
 */
export const LandingLab: React.FC = () => {
  const [state, setState] = useState<LabState>(START);
  const set = (key: keyof LabState) => (v: number) => setState((s) => ({ ...s, [key]: v }));

  const run = useMemo(() => runLab(state), [state]);
  const roots = useMemo(() => realRoots(state), [state]);
  const source = useMemo(() => labSource(state), [state]);
  const failed = Boolean(run.traceback);

  const entries: TermEntry[] = useMemo(
    () => [
      {
        type: 'run',
        id: 1,
        command: `python3 ${LAB_FILE}`,
        stream: [
          ...(run.stdout.length ? [{ fd: 1 as const, text: run.stdout.join('\n') + '\n' }] : []),
          ...(run.traceback ? [{ fd: 2 as const, text: run.traceback.join('\n') + '\n' }] : []),
        ],
        exitCode: run.exitCode,
        timeMs: 31,
      },
    ],
    [run]
  );

  const curve = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 160; i++) {
      const x = X_MIN + ((X_MAX - X_MIN) * i) / 160;
      pts.push(`${sx(x).toFixed(1)},${sy(state.a * x * x + state.b * x + state.c).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [state]);

  const summary = `Graph of ${equation(state)}. ${roots.length ? `It crosses the x-axis at ${roots.map((r) => signed(Math.round(r * 100) / 100)).join(' and ')}.` : 'It does not cross the x-axis.'}`;

  return (
    <div className="tone-night grid border border-ink/30 bg-canvas lg:grid-cols-2">
      {/* Graph and sliders */}
      <div className="flex flex-col gap-6 border-b border-line p-5 sm:p-8 lg:border-b-0 lg:border-r">
        <div className="flex items-baseline justify-between gap-3">
          <p className="display whitespace-nowrap text-[clamp(1.35rem,2.1vw,1.95rem)] tabular-nums" aria-hidden="true">
            {equation(state)}
          </p>
          <button type="button" onClick={() => setState(START)} className="btn btn-ghost btn-sm" aria-label="Reset the sliders">
            Reset
          </button>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="w-full border border-line bg-panel">
          <defs>
            <clipPath id="lab-clip">
              <rect width={W} height={H} />
            </clipPath>
          </defs>
          {[-6, -4, -2, 2, 4, 6].map((x) => (
            <line key={`gx${x}`} x1={sx(x)} x2={sx(x)} y1={0} y2={H} className="stroke-line" strokeWidth={1} />
          ))}
          {[-8, -4, 4, 8].map((y) => (
            <line key={`gy${y}`} x1={0} x2={W} y1={sy(y)} y2={sy(y)} className="stroke-line" strokeWidth={1} />
          ))}
          <line x1={sx(0)} x2={sx(0)} y1={0} y2={H} className="stroke-ink/50" strokeWidth={1} />
          <line x1={0} x2={W} y1={sy(0)} y2={sy(0)} className="stroke-ink/50" strokeWidth={1} />
          {[-4, -2, 2, 4].map((x) => (
            <text key={`tx${x}`} x={sx(x)} y={sy(0) + 15} textAnchor="middle" fontSize={9} className="fill-muted" style={{ fontFamily: 'var(--font-label)' }}>
              {signed(x)}
            </text>
          ))}
          <g clipPath="url(#lab-clip)">
            <polyline points={curve} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
          {roots.map((r, i) => (
            <motion.g
              key={i}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.35, ease: EASE_PROOF }}
            >
              <circle cx={sx(r)} cy={sy(0)} r={5} className="fill-accent stroke-canvas transition-all duration-150" strokeWidth={2} />
              <text x={sx(r)} y={sy(0) - 12} textAnchor="middle" fontSize={11} className="fill-ink" style={{ fontFamily: 'var(--font-label)' }}>
                {signed(Math.round(r * 100) / 100)}
              </text>
            </motion.g>
          ))}
        </svg>

        <div className="flex flex-col gap-3">
          <Slider name="a" value={state.a} min={-3} max={3} onChange={set('a')} />
          <Slider name="b" value={state.b} min={-6} max={6} onChange={set('b')} />
          <Slider name="c" value={state.c} min={-6} max={6} onChange={set('c')} />
        </div>
        <p className="text-[0.9rem] text-muted">
          The red dots are where the curve crosses zero.{' '}
          {state.a !== 0 && (
            <button type="button" onClick={() => setState((s) => ({ ...s, a: 0 }))} className="link cursor-pointer font-medium text-ink">
              Set a to 0
            </button>
          )}
          {state.a === 0 && 'With a = 0 there is no curve, only a line, and the program cannot divide by 2a.'}
        </p>
      </div>

      {/* The program and its terminal */}
      <div className="flex min-w-0 flex-col gap-4 p-5 sm:p-8">
        <p className="label">{LAB_FILE}</p>
        <div
          role="region"
          tabIndex={0}
          className="overflow-x-auto border border-line bg-panel py-2 font-mono text-[12.5px] leading-[1.6]"
          aria-label={`Python program ${LAB_FILE}`}
        >
          {source.map((text, i) => {
            const n = i + 1;
            const bad = failed && n === FAIL_LINE;
            const indent = text.length - text.trimStart().length;
            return (
              <div key={n} className={`flex whitespace-pre pr-3 transition-colors duration-300 ease-[var(--ease)] ${bad ? 'bg-accent/15' : ''}`}>
                <span className={`w-9 shrink-0 select-none pr-3 text-right tabular-nums ${bad ? 'text-accent' : 'text-muted'}`} aria-hidden="true">
                  {n}
                </span>
                <span className="text-ink">
                  {bad ? (
                    <>
                      {' '.repeat(indent)}
                      <span className="underline decoration-accent decoration-wavy underline-offset-4">{colour(text.trimStart())}</span>
                    </>
                  ) : (
                    colour(text)
                  )}
                </span>
              </div>
            );
          })}
        </div>
        <div className="h-52 min-h-0">
          <Terminal entries={entries} running={null} language="python" onClear={() => {}} onJump={() => {}} toolbar={false} live={false} />
        </div>
      </div>
    </div>
  );
};
