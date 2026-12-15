import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { gsap } from '../../ui/gsap';
import { PAGE_PATHS } from '../../lib/routes';

interface SnippetLine {
  code: string;
  cost: string;
  trace: string;
  hot?: boolean;
}

interface SnippetSpec {
  id: 'python' | 'rust' | 'cpp';
  lang: string;
  file: string;
  problemId: string;
  problemTitle: string;
  complexity: string;
  naiveComplexity: string;
  runtimeMs: string;
  memoryMb: string;
  lines: SnippetLine[];
}

const SNIPPETS: readonly SnippetSpec[] = [
  {
    id: 'python',
    lang: 'Python',
    file: 'kadane.py',
    problemId: 'max-subarray',
    problemTitle: 'Maximum Subarray Sum',
    complexity: 'O(n)',
    naiveComplexity: 'O(n²)',
    runtimeMs: '1.42 ms',
    memoryMb: '14.2 MB',
    lines: [
      { code: 'def max_subarray(nums: list[int]) -> int:', cost: 'ENTRY', trace: 'n = 100,000' },
      { code: '    best = cur = nums[0]', cost: 'O(1)', trace: 'best = -2, cur = -2' },
      { code: '    for x in nums[1:]:', cost: '×10⁵', trace: 'linear scan · L1 hit', hot: true },
      { code: '        cur = x if cur < 0 else cur + x', cost: '1 cyc', trace: 'cur = max(4, 3) → 4', hot: true },
      { code: '        if cur > best:', cost: '1 cyc', trace: 'branch taken 18%' },
      { code: '            best = cur', cost: 'REG', trace: 'best ← 6 (peak)' },
      { code: '    return best', cost: 'EXIT', trace: 'verdict: ACCEPTED' },
    ],
  },
  {
    id: 'rust',
    lang: 'Rust',
    file: 'bsearch.rs',
    problemId: 'binary-search',
    problemTitle: 'Binary Search',
    complexity: 'O(log n)',
    naiveComplexity: 'O(n)',
    runtimeMs: '0.18 ms',
    memoryMb: '2.1 MB',
    lines: [
      { code: 'pub fn find(a: &[i64], target: i64) -> isize {', cost: 'ENTRY', trace: 'len = 100,000' },
      { code: '    let (mut lo, mut hi) = (0usize, a.len());', cost: 'O(1)', trace: 'span = [0, 100000)' },
      { code: '    while lo < hi {', cost: '≤17×', trace: 'halves search space', hot: true },
      { code: '        let mid = lo + ((hi - lo) >> 1);', cost: '0 ovf', trace: 'mid = 50000', hot: true },
      { code: '        if a[mid] == target { return mid as isize; }', cost: 'CMOV', trace: 'hit @ iter 14' },
      { code: '        if a[mid] < target { lo = mid + 1; } else { hi = mid; }', cost: '1 cyc', trace: 'lo ← 50001' },
      { code: '    }', cost: 'LOOP', trace: 'zero heap alloc' },
      { code: '    -1', cost: 'EXIT', trace: 'verdict: ACCEPTED' },
    ],
  },
  {
    id: 'cpp',
    lang: 'C++17',
    file: 'euclid.cpp',
    problemId: 'gcd',
    problemTitle: 'Greatest Common Divisor',
    complexity: 'O(log min)',
    naiveComplexity: 'O(min)',
    runtimeMs: '0.09 ms',
    memoryMb: '1.8 MB',
    lines: [
      { code: 'long long gcd(long long a, long long b) {', cost: 'ENTRY', trace: 'a=10⁹, b=999999937' },
      { code: '    while (b != 0) {', cost: '≤44×', trace: 'fibonacci worst bound', hot: true },
      { code: '        long long r = a % b;', cost: 'IDIV', trace: 'r = 63 → 19 → 6', hot: true },
      { code: '        a = b;', cost: 'MOV', trace: 'register swap' },
      { code: '        b = r;', cost: 'MOV', trace: 'converges to 0' },
      { code: '    }', cost: 'LOOP', trace: 'stack: 24 bytes' },
      { code: '    return a;', cost: 'EXIT', trace: 'verdict: ACCEPTED' },
    ],
  },
];

function colorLine(code: string): React.ReactNode[] {
  const parts = code.split(/(\b(?:def|return|for|in|if|else|pub|fn|let|mut|while|as|long|isize|usize|i64|int)\b|\b\d+\b)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^(def|return|for|in|if|else|pub|fn|let|mut|while|as)$/.test(part)) {
      return <span key={idx} className="text-accent">{part}</span>;
    }
    if (/^(long|isize|usize|i64|int)$/.test(part)) {
      return <span key={idx} className="text-highlight">{part}</span>;
    }
    if (/^\d+$/.test(part)) {
      return <span key={idx} className="text-highlight">{part}</span>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Interactive Hero centerpiece: clean source code on the surface; hovering opens
 * an optical X-Ray lens revealing per-line machine cost, register trace, and hot paths.
 */
export const ExecutionXRay: React.FC = () => {
  const [specIdx, setSpecIdx] = useState(0);
  const [xrayLocked, setXrayLocked] = useState(false);
  const [benchState, setBenchState] = useState<'idle' | 'running' | 'done'>('done');

  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sweepRef = useRef<HTMLDivElement>(null);
  const xQuick = useRef<((v: number) => void) | null>(null);
  const yQuick = useRef<((v: number) => void) | null>(null);
  const rQuick = useRef<((v: number) => void) | null>(null);

  const spec = SNIPPETS[specIdx];

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;

    const proxy = { x: 260, y: 120, r: xrayLocked ? 900 : 0 };
    const apply = () => {
      overlay.style.setProperty('--lx', `${proxy.x.toFixed(1)}px`);
      overlay.style.setProperty('--ly', `${proxy.y.toFixed(1)}px`);
      overlay.style.setProperty('--lr', `${proxy.r.toFixed(1)}px`);
    };
    apply();

    xQuick.current = gsap.quickTo(proxy, 'x', { duration: 0.22, ease: 'power3.out', onUpdate: apply });
    yQuick.current = gsap.quickTo(proxy, 'y', { duration: 0.22, ease: 'power3.out', onUpdate: apply });
    rQuick.current = gsap.quickTo(proxy, 'r', { duration: 0.35, ease: 'power3.out', onUpdate: apply });

    return () => {
      gsap.killTweensOf(proxy);
    };
  }, []);

  useEffect(() => {
    rQuick.current?.(xrayLocked ? 900 : 0);
  }, [xrayLocked]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || xrayLocked) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    xQuick.current?.(e.clientX - rect.left);
    yQuick.current?.(e.clientY - rect.top);
    rQuick.current?.(118);
  };

  const handlePointerLeave = () => {
    if (!xrayLocked) rQuick.current?.(0);
  };

  const runBenchmark = () => {
    setBenchState('running');
    const sweep = sweepRef.current;
    if (sweep) {
      gsap.fromTo(
        sweep,
        { yPercent: -10, opacity: 0.9 },
        {
          yPercent: 520,
          opacity: 0,
          duration: 0.65,
          ease: 'power2.inOut',
          onComplete: () => setBenchState('done'),
        },
      );
    } else {
      setBenchState('done');
    }
  };

  return (
    <div className="flex flex-col border border-line bg-[#0C0B0A]/80">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-1" role="tablist" aria-label="Sample execution languages">
          {SNIPPETS.map((item, i) => {
            const active = i === specIdx;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSpecIdx(i);
                  runBenchmark();
                }}
                className={`px-2.5 py-1 font-label text-[0.65rem] uppercase tracking-[0.12em] transition-colors ${
                  active ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                }`}
              >
                {item.lang}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setXrayLocked((v) => !v)}
            aria-pressed={xrayLocked}
            className={`font-label text-[0.625rem] uppercase tracking-[0.12em] transition-colors ${
              xrayLocked ? 'text-accent' : 'text-muted hover:text-ink'
            }`}
          >
            {xrayLocked ? 'X-Ray: On' : 'Inspect X-Ray'}
          </button>
          <span className="h-3 w-px bg-line" aria-hidden="true" />
          <span className="font-label text-[0.625rem] uppercase tracking-[0.12em] text-muted">{spec.file}</span>
        </div>
      </div>

      {/* Code + Optical X-Ray lens stack */}
      <div
        ref={stageRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        data-cursor-xray={xrayLocked ? undefined : 'X-RAY'}
        className="relative overflow-hidden py-4 font-mono text-[12px] leading-[1.75] sm:text-[13px]"
      >
        {/* Execution scan line */}
        <div
          ref={sweepRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-8 bg-gradient-to-b from-transparent via-accent/25 to-transparent opacity-0"
        />

        {/* Base clean layer */}
        <div className="select-text">
          {spec.lines.map((line, i) => (
            <div key={i} className="grid grid-cols-[2.5rem_1fr] pr-4">
              <span className="select-none pr-3 text-right tabular-nums text-muted/60" aria-hidden="true">
                {i + 1}
              </span>
              <span className="whitespace-pre text-ink">{colorLine(line.code)}</span>
            </div>
          ))}
        </div>

        {/* Hidden optical X-Ray machine layer revealed inside radial lens */}
        <div
          ref={overlayRef}
          aria-hidden="true"
          style={{
            clipPath: 'circle(var(--lr, 0px) at var(--lx, 50%) var(--ly, 50%))',
          }}
          className="pointer-events-none absolute inset-0 z-10 bg-[#141210] py-4"
        >
          {spec.lines.map((line, i) => (
            <div
              key={i}
              className={`grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 pr-4 ${
                line.hot ? 'bg-accent/14' : ''
              }`}
            >
              <span className={`pr-3 text-right tabular-nums ${line.hot ? 'text-accent' : 'text-muted'}`}>
                {i + 1}
              </span>
              <span className="truncate whitespace-pre text-ink/55">{line.code}</span>
              <span className="flex items-center gap-2 font-label text-[0.6rem] uppercase tracking-[0.08em]">
                <span className={line.hot ? 'text-accent' : 'text-highlight'}>{line.cost}</span>
                <span className="hidden text-muted sm:inline">· {line.trace}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Telemetry & action footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-panel/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-label text-[0.65rem] uppercase tracking-[0.11em]">
          <span className="text-ink">
            {benchState === 'running' ? 'Running…' : `Accepted · ${spec.runtimeMs}`}
          </span>
          <span className="text-muted tabular-nums">{spec.memoryMb}</span>
          <span className="text-accent tabular-nums">
            {spec.complexity} <span className="text-muted">vs {spec.naiveComplexity} TLE</span>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={runBenchmark}
            className="font-label text-[0.65rem] uppercase tracking-[0.12em] text-ink underline decoration-accent decoration-1 underline-offset-4 transition-colors hover:text-accent"
          >
            Re-run bench
          </button>
          <Link
            to={`${PAGE_PATHS.code}?problem=${spec.problemId}`}
            className="bg-accent px-3 py-1.5 font-label text-[0.625rem] uppercase tracking-[0.12em] text-accent-ink transition-opacity hover:opacity-90"
          >
            Solve {spec.problemTitle} →
          </Link>
        </div>
      </div>
    </div>
  );
};

export default ExecutionXRay;
