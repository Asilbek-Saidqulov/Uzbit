
import { useEffect, type RefObject } from 'react';

interface RevealOnViewOptions {
    /** Expands the observer viewport so elements reveal slightly before entering it. */
    rootMargin?: string;

    /** Fraction of the element that must be visible. Zero detects any intersection. */
    threshold?: number;

    /** When false, the hook does nothing. */
    enabled?: boolean;

    /** Reveal when something inside receives keyboard focus. */
    revealOnFocus?: boolean;

    /** Time after which is-done is added. */
    settleMs?: number;
}

/**
 * Reveals elements when they approach the viewport.
 *
 * Handles:
 * - Tall elements that exceed viewport height.
 * - Small and large viewport sizes.
 * - Keyboard focus.
 * - Browsers without IntersectionObserver.
 * - Cleanup of observers and timers.
 */
export function useRevealOnView<T extends HTMLElement>(
    ref: RefObject<T | null>,
    {
        rootMargin = '0px 0px 120px 0px',
        threshold = 0,
        enabled = true,
        revealOnFocus = false,
        settleMs,
    }: RevealOnViewOptions = {}
): void {
    useEffect(() => {
        const el = ref.current;

        if (!enabled || !el) return;

        let timer: number | undefined;
        let io: IntersectionObserver | undefined;
        let revealed = false;

        const cleanupFocus = () => {
            if (revealOnFocus) {
                el.removeEventListener('focusin', show);
            }
        };

        const show = () => {
            if (!el.classList.contains('is-in')) {
                el.classList.add('is-in');
            }

            if (revealed) return;

            revealed = true;

            io?.disconnect();
            cleanupFocus();

            if (settleMs !== undefined) {
                timer = window.setTimeout(() => {
                    el.classList.add('is-done');
                }, Math.max(0, settleMs));
            }
        };

        // Recover immediately if IntersectionObserver is unavailable.
        if (typeof IntersectionObserver === 'undefined') {
            show();

            return () => {
                cleanupFocus();
                if (timer !== undefined) window.clearTimeout(timer);
            };
        }

        // Recover elements already revealed by another process.
        if (el.classList.contains('is-in')) {
            show();
        } else {
            io = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        if (
                            entry.target === el &&
                            (entry.isIntersecting || entry.intersectionRatio > 0)
                        ) {
                            show();
                            break;
                        }
                    }
                },
                {
                    root: null,
                    rootMargin,
                    threshold,
                }
            );

            io.observe(el);
        }

        if (revealOnFocus && !revealed) {
            el.addEventListener('focusin', show);
        }

        return () => {
            io?.disconnect();
            cleanupFocus();

            if (timer !== undefined) {
                window.clearTimeout(timer);
            }
        };
    }, [
        ref,
        rootMargin,
        threshold,
        enabled,
        revealOnFocus,
        settleMs,
    ]);
}
