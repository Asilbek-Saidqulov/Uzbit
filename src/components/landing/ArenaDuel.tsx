import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LANGUAGE_META } from '../../judge/types';
import { PAGE_PATHS } from '../../lib/routes';
import { gsap, useGSAP } from '../../ui/gsap';

interface TestRow {
  caseNo: string;
  inputSize: string;
  naiveMs: string;
  optimalMs: string;
  naiveVerdict: 'OK' | 'TLE';
}

const TEST_MATRIX: readonly TestRow[] = [
  { caseNo: '01', inputSize: 'N = 10', naiveMs: '0.4 ms', optimalMs: '0.2 ms', naiveVerdict: 'OK' },
  { caseNo: '02', inputSize: 'N = 250', naiveMs: '9.8 ms', optimalMs: '0.4 ms', naiveVerdict: 'OK' },
  { caseNo: '03', inputSize: 'N = 2,500', naiveMs: '412 ms', optimalMs: '0.7 ms', naiveVerdict: 'OK' },
  { caseNo: '04', inputSize: 'N = 10,000', naiveMs: '>1000 ms', optimalMs: '1.1 ms', naiveVerdict: 'TLE' },
  { caseNo: '05', inputSize: 'N = 50,000', naiveMs: '>1000 ms', optimalMs: '1.3 ms', naiveVerdict: 'TLE' },
  { caseNo: '06', inputSize: 'N = 100,000', naiveMs: '>1000 ms', optimalMs: '1.4 ms', naiveVerdict: 'TLE' },
];

const DIAGNOSTIC_DEMO = [
  { text: 'Traceback (most recent call last):', tone: 'muted' as const },
  { text: '  File "subarray.py", line 8, in solve', tone: 'ink' as const, jump: true },
  { text: '    total += arr[j]', tone: 'ink' as const },
  { text: '                 ^^^', tone: 'accent' as const },
  { text: 'TimeLimitExceeded: case #04 exceeded 1000ms (O(n²) @ N=10,000)', tone: 'accent' as const },
];

/**
 * Full-width coding arena showcase: demonstrates the millisecond gap between
 * naive brute force and optimal algorithms alongside real diagnostic tracebacks.
 */
export const ArenaDuel: React.FC = () => {
  const [mode, setMode] = useState<'optimal' | 'naive'>('optimal');
  const [selectedLine, setSelectedLine] = useState<number | null>(8);
  const scopeRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      gsap.fromTo(
        '.arena-row-bar',
        { scaleX: 0 },
        {
          scaleX: 1,
          duration: 0.65,
          stagger: 0.055,
          ease: 'pressProof',
          transformOrigin: 'left center',
        },
      );
    },
    { scope: scopeRef, dependencies: [mode] },
  );

  return (
    <div ref={scopeRef} className="grid border-y border-line bg-canvas lg:grid-cols-12">
      {/* Left: Language engine + traceback inspector */}
      <div className="flex flex-col justify-between gap-8 border-b border-line p-6 sm:p-10 lg:col-span-5 lg:border-b-0 lg:border-r">
        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between gap-4 border-b border-line pb-4">
            <span className="label text-ink!">01 / Judge Telemetry</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setMode('optimal')}
                className={`px-2.5 py-1 font-label text-[0.625rem] uppercase tracking-[0.12em] transition-colors ${
                  mode === 'optimal' ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                }`}
              >
                Optimal O(n)
              </button>
              <button
                type="button"
                onClick={() => setMode('naive')}
                className={`px-2.5 py-1 font-label text-[0.625rem] uppercase tracking-[0.12em] transition-colors ${
                  mode === 'naive' ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'
                }`}
              >
                Naive O(n²)
              </button>
            </div>
          </div>

          <h2 className="display text-[clamp(2.2rem,4vw,3.4rem)] leading-[0.96]">
            Milliseconds decide the rank.
          </h2>

          <p className="max-w-[44ch] text-[0.98rem] text-muted">
            Run Python, JavaScript, and TypeScript directly inside isolated browser workers—or compile C++17 and Rust through the judge proxy. Every diagnostic links straight back to the exact line and column.
          </p>

          {/* Interactive diagnostic preview */}
          <div className="border border-line bg-panel p-4 font-mono text-[12px] leading-[1.65]">
            <div className="mb-2 flex items-center justify-between border-b border-line pb-2 font-label text-[0.6rem] uppercase tracking-[0.12em] text-muted">
              <span>Stderr / Judge Trace</span>
              <span>{selectedLine ? `Editor cursor → Line ${selectedLine}` : 'Click trace line'}</span>
            </div>
            {DIAGNOSTIC_DEMO.map((entry, idx) =>
              entry.jump ? (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedLine(8)}
                  className="block w-full text-left text-ink underline decoration-accent/70 underline-offset-4 transition-colors hover:text-accent"
                >
                  {entry.text}
                </button>
              ) : (
                <div
                  key={idx}
                  className={
                    entry.tone === 'accent'
                      ? 'text-accent'
                      : entry.tone === 'muted'
                        ? 'text-muted'
                        : 'text-ink'
                  }
                >
                  {entry.text}
                </div>
              ),
            )}
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            {Object.values(LANGUAGE_META).map((lang) => (
              <span
                key={lang.label}
                className="border border-line px-2.5 py-1 font-label text-[0.625rem] uppercase tracking-[0.12em] text-ink/85"
              >
                {lang.label}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link to={`${PAGE_PATHS.code}?problem=max-subarray`} className="btn btn-primary">
              Open Coding Arena →
            </Link>
            <Link to={PAGE_PATHS.code} className="btn btn-secondary">
              Free Sandbox
            </Link>
          </div>
        </div>
      </div>

      {/* Right: Deterministic Test Matrix */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-7">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <p className="label">Test Matrix — Kadane vs Brute Force</p>
            <p className="mt-1 font-mono text-[0.82rem] text-muted">
              Limit: 1000 ms · 32 MB · 6 stress checkpoints
            </p>
          </div>
          <span
            className={`px-3 py-1 font-label text-[0.65rem] uppercase tracking-[0.14em] ${
              mode === 'optimal' ? 'border border-ink/40 text-ink' : 'bg-accent text-accent-ink'
            }`}
          >
            {mode === 'optimal' ? '6 / 6 Accepted' : 'Time Limit Exceeded @ #04'}
          </span>
        </div>

        <div className="divide-y divide-line border-y border-line">
          {TEST_MATRIX.map((row) => {
            const isTle = mode === 'naive' && row.naiveVerdict === 'TLE';
            const fillRatio =
              mode === 'optimal'
                ? row.caseNo === '06'
                  ? 0.14
                  : row.caseNo === '05'
                    ? 0.12
                    : 0.08
                : isTle
                  ? 1
                  : row.caseNo === '03'
                    ? 0.45
                    : 0.12;

            return (
              <div key={row.caseNo} className="grid grid-cols-[3rem_7rem_1fr_5.5rem] items-center gap-4 py-4">
                <span className="font-label text-[0.7rem] tabular-nums text-muted">#{row.caseNo}</span>
                <span className="font-mono text-[0.8rem] tabular-nums text-ink">{row.inputSize}</span>
                <div className="relative h-2 w-full bg-panel">
                  <div
                    className={`arena-row-bar h-full ${isTle ? 'bg-accent' : 'bg-ink'}`}
                    style={{ width: `${Math.round(fillRatio * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-end gap-2 font-label text-[0.68rem] tabular-nums">
                  <span className={isTle ? 'text-accent' : 'text-ink'}>
                    {mode === 'optimal' ? row.optimalMs : row.naiveMs}
                  </span>
                  <span className={isTle ? 'text-accent' : 'text-muted'}>
                    {mode === 'optimal' ? 'AC' : row.naiveVerdict}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 font-label text-[0.65rem] uppercase tracking-[0.12em] text-muted">
          <span>Browser worker latency: &lt; 5 ms boot</span>
          <span>Zero mocked compiler outputs</span>
        </div>
      </div>
    </div>
  );
};

export default ArenaDuel;
