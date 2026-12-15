import React, { useEffect, useRef, useState } from 'react';
import type { AppTab } from '../lib/routes';
import { gsap } from './gsap';

const TAB_TITLES: Record<AppTab, { code: string; label: string }> = {
  overview: { code: '00', label: 'Uzbit · Index' },
  dashboard: { code: '01', label: 'Dashboard' },
  curriculum: { code: '02', label: 'Learning Paths' },
  track: { code: '02', label: 'Learning Track' },
  lesson: { code: '02', label: 'Lesson' },
  reference: { code: '02', label: 'Formulas' },
  graphing: { code: '03', label: 'Grapher' },
  geometry: { code: '03', label: '3D Geometry' },
  code: { code: '04', label: 'Coding Arena' },
  leaderboard: { code: '05', label: 'Standings' },
  profile: { code: '06', label: 'Profile' },
  login: { code: '07', label: 'Log In' },
  signup: { code: '07', label: 'Create Account' },
};

interface RouteCurtainProps {
  pageKey: string;
  activeTab: AppTab;
}

/**
 * Architectural page-transition curtain across all routes.
 * Sweeps an obsidian plate with a 1px vermilion leading edge cleanly across the viewport
 * on route changes while Lenis resets scroll underneath. Never blocks clicks after exit.
 */
export const RouteCurtain: React.FC<RouteCurtainProps> = ({ pageKey, activeTab }) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const firstMount = useRef(true);
  const [meta, setMeta] = useState(() => TAB_TITLES[activeTab]);

  useEffect(() => {
    if (firstMount.current) {
      firstMount.current = false;
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    setMeta(TAB_TITLES[activeTab]);

    const overlay = overlayRef.current;
    const label = labelRef.current;
    if (!overlay || !label) return;

    gsap.killTweensOf([overlay, label]);

    const tl = gsap.timeline();
    tl.set(overlay, {
      display: 'flex',
      clipPath: 'inset(100% 0% 0% 0%)',
      opacity: 1,
    })
      .set(label, { opacity: 0, y: 14 })
      .to(overlay, {
        clipPath: 'inset(0% 0% 0% 0%)',
        duration: 0.28,
        ease: 'pressInOut',
      })
      .to(
        label,
        {
          opacity: 1,
          y: 0,
          duration: 0.2,
          ease: 'pressProof',
        },
        '-=0.14',
      )
      .to(overlay, {
        clipPath: 'inset(0% 0% 100% 0%)',
        duration: 0.42,
        delay: 0.06,
        ease: 'pressProof',
      })
      .set(overlay, { display: 'none' });

    return () => {
      tl.kill();
    };
  }, [pageKey, activeTab]);

  return (
    <div
      ref={overlayRef}
      aria-hidden="true"
      style={{ display: 'none' }}
      className="pointer-events-none fixed inset-0 z-[95] flex-col items-center justify-center border-t-2 border-accent bg-[#0C0B0A] text-[#F4F3EF]"
    >
      <div ref={labelRef} className="flex items-center gap-4">
        <span className="font-label text-[0.75rem] tabular-nums text-accent">{meta.code}</span>
        <span className="h-px w-8 bg-[#34322E]" />
        <span className="display text-[clamp(1.75rem,3.5vw,2.75rem)] tracking-tight">{meta.label}</span>
      </div>
    </div>
  );
};

export default RouteCurtain;
