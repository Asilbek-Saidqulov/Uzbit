import { useEffect, useState } from 'react';
import type { Transition, Variants } from 'motion/react';

/**
 * Press Proof Motion Language
 *
 * Weighted deceleration (`[0.16, 1, 0.3, 1]`) for arrivals; crisp acceleration
 * (`[0.7, 0, 0.84, 0]`) for exits. Only GPU-friendly properties (`transform`,
 * `opacity`, `clip-path`) animate.
 */

export const EASE_PROOF = [0.16, 1, 0.3, 1] as const;
export const EASE_EXIT = [0.7, 0, 0.84, 0] as const;

export const DUR_MICRO = 0.16;
export const DUR_FAST = 0.24;
export const DUR_BASE = 0.48;
export const DUR_SLOW = 0.78;
export const DUR_CLIP = 0.9;

export const TRANSITION_PROOF: Transition = {
  duration: DUR_BASE,
  ease: EASE_PROOF,
};

export const TRANSITION_SLOW: Transition = {
  duration: DUR_SLOW,
  ease: EASE_PROOF,
};

export const TRANSITION_EXIT: Transition = {
  duration: DUR_FAST,
  ease: EASE_EXIT,
};

export const TRANSITION_LAYOUT: Transition = {
  duration: 0.42,
  ease: EASE_PROOF,
};

/** Route / page transition: crisp exit, weighted editorial arrival. */
export const pageVariants: Variants = {
  initial: { opacity: 0, y: 10 },
  enter: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.42, ease: EASE_PROOF },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.18, ease: EASE_EXIT },
  },
};

/** View swap inside workspaces (e.g. Judge tabs, tabs content). */
export const viewVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  enter: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.34, ease: EASE_PROOF },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.14, ease: EASE_EXIT },
  },
};

/** Backdrop fade for modals, sheets, and drawers. */
export const backdropVariants: Variants = {
  initial: { opacity: 0 },
  enter: { opacity: 1, transition: { duration: 0.28, ease: EASE_PROOF } },
  exit: { opacity: 0, transition: { duration: 0.2, ease: EASE_EXIT } },
};

/** Bottom sheet / drawer entrance & exit. */
export const sheetVariants: Variants = {
  initial: { opacity: 0, y: 36 },
  enter: { opacity: 1, y: 0, transition: { duration: 0.44, ease: EASE_PROOF } },
  exit: { opacity: 0, y: 24, transition: { duration: 0.2, ease: EASE_EXIT } },
};

/** Popover & dropdown menu entrance & exit. */
export const popoverVariants: Variants = {
  initial: { opacity: 0, y: -6, scale: 0.98 },
  enter: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.26, ease: EASE_PROOF } },
  exit: { opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.15, ease: EASE_EXIT } },
};

/** Expandable accordion / details content. */
export const collapseVariants: Variants = {
  initial: { opacity: 0, height: 0 },
  enter: {
    opacity: 1,
    height: 'auto',
    transition: {
      height: { duration: 0.44, ease: EASE_PROOF },
      opacity: { duration: 0.32, delay: 0.06, ease: EASE_PROOF },
    },
  },
  exit: {
    opacity: 0,
    height: 0,
    transition: {
      height: { duration: 0.26, ease: EASE_EXIT },
      opacity: { duration: 0.14, ease: EASE_EXIT },
    },
  },
};

/** Inline alert / status banner entrance & exit. */
export const statusVariants: Variants = {
  initial: { opacity: 0, y: 6 },
  enter: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE_PROOF } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.16, ease: EASE_EXIT } },
};

/** Clip-path editorial wipe (top to bottom). */
export const clipRevealVariants: Variants = {
  initial: { clipPath: 'inset(0 0 100% 0)', opacity: 0 },
  enter: {
    clipPath: 'inset(0 0 0% 0)',
    opacity: 1,
    transition: { duration: 0.72, ease: EASE_PROOF },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.16, ease: EASE_EXIT },
  },
};

/** Stagger container & item for ruled lists and colophon columns. */
export const staggerContainerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.06,
      delayChildren: 0.04,
    },
  },
};

export const staggerItemVariants: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.65, ease: EASE_PROOF },
  },
};

/** SSR-safe, reactive reduced-motion check. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}
