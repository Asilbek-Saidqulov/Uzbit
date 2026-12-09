import { useEffect } from 'react';
import Lenis from 'lenis';

/** The running Lenis instance, if any. Kept at module level so any page can ask for a scroll reset. */
let instance: Lenis | null = null;

/** Jumps to the top of the page without animating, whether or not smooth scrolling is running. */
export function scrollToTop(): void {
    if (instance) {
        instance.scrollTo(0, { immediate: true, force: true });
    } else {
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
}

/**
 * Inertial scrolling for reading pages.
 *
 * - Off for people who prefer reduced motion (native scrolling stays untouched).
 * - Off when `enabled` is false: instruments (graph, geometry, 3D, code editor) own their wheel and
 *   drag input, so they get the browser's native scrolling.
 * - Touch scrolling is never replaced.
 * The CSS that goes with it lives in index.css under "Lenis".
 */
export function SmoothScroll({ enabled }: { enabled: boolean }): null {
    useEffect(() => {
        if (!enabled) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        const lenis = new Lenis({
            duration: 1.15,
            // Exponential ease-out: the page arrives with weight and settles without a tail.
            easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
            smoothWheel: true,
            wheelMultiplier: 0.95,
        });
        instance = lenis;

        let frame = 0;
        const raf = (time: number) => {
            lenis.raf(time);
            frame = requestAnimationFrame(raf);
        };
        frame = requestAnimationFrame(raf);

        return () => {
            cancelAnimationFrame(frame);
            lenis.destroy();
            if (instance === lenis) instance = null;
        };
    }, [enabled]);

    return null;
}