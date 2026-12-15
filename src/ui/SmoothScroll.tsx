import { useEffect } from 'react';
import Lenis from 'lenis';
import { gsap, ScrollTrigger } from './gsap';

/** The running Lenis instance, if any. Kept at module level so any page can ask for a scroll reset. */
let instance: Lenis | null = null;
let currentVelocity = 0;

/** Current scroll velocity (px/frame-ish) for velocity-reactive tickers and shaders. */
export function getScrollVelocity(): number {
  return currentVelocity;
}

/** Jumps to the top of the page without animating, whether or not smooth scrolling is running. */
export function scrollToTop(): void {
  currentVelocity = 0;
  if (instance) {
    instance.scrollTo(0, { immediate: true, force: true });
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  ScrollTrigger.refresh();
}

/**
 * Inertial scrolling for reading and showcase pages, synchronized with GSAP's ticker
 * so ScrollTrigger, Three.js, and WebGL2 shaders share a single deterministic frame clock.
 *
 * - Off for people who prefer reduced motion (native scrolling stays untouched).
 * - Off when `enabled` is false: instruments (graph, geometry, code editor) own their wheel and
 *   drag input, so they get the browser's native scrolling.
 */
export function SmoothScroll({ enabled }: { enabled: boolean }): null {
  useEffect(() => {
    if (!enabled) {
      currentVelocity = 0;
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({
      duration: 1.15,
      // Exponential ease-out: the page arrives with weight and settles without a tail.
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.95,
    });
    instance = lenis;

    const onLenisScroll = (e: { velocity?: number }) => {
      currentVelocity = e.velocity ?? 0;
      ScrollTrigger.update();
    };
    lenis.on('scroll', onLenisScroll);

    const tick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      lenis.off('scroll', onLenisScroll);
      lenis.destroy();
      currentVelocity = 0;
      if (instance === lenis) instance = null;
    };
  }, [enabled]);

  return null;
}
