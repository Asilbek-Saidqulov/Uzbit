import React, { useEffect, useRef } from 'react';

/** Things that make the follower grow. */
const LINKS = 'a[href], button, [role="button"], [role="tab"], summary, label[for], select';
/** Things where a follower would be in the way: text entry and the instruments. */
const QUIET = 'input, textarea, [contenteditable="true"], .jxgbox, canvas, .cm-editor, .monaco-editor, [data-cursor="hidden"]';

/**
 * A small vermilion follower for mouse users. It never replaces the system cursor.
 *
 * It drives the classes in index.css:
 *   html.has-cursor         visible
 *   html[data-cursor=link]  grows over links and buttons
 *   html[data-cursor=view]  grows further and shows a label
 *   html[data-cursor=hidden] fades out over inputs and instruments
 *
 * Opt a region in with data-cursor="view" data-cursor-label="Open", or out with data-cursor="hidden".
 * Does nothing on touch devices or for people who prefer reduced motion.
 */
export function PageCursor(): React.ReactElement {
    const rootRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        const root = rootRef.current;
        const label = labelRef.current;
        if (!root || !label) return;
        if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        const html = document.documentElement;
        let targetX = 0;
        let targetY = 0;
        let x = 0;
        let y = 0;
        let last = 0;
        let frame = 0;
        let seen = false;

        const place = () => {
            root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        };

        // Frame-rate independent easing; the loop stops itself once the follower has caught up.
        const tick = (now: number) => {
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            const k = 1 - Math.exp(-dt * 16);
            x += (targetX - x) * k;
            y += (targetY - y) * k;
            place();
            frame = Math.abs(targetX - x) + Math.abs(targetY - y) > 0.1 ? requestAnimationFrame(tick) : 0;
        };
        const kick = () => {
            if (frame) return;
            last = performance.now();
            frame = requestAnimationFrame(tick);
        };

        const setMode = (mode: string | null, text: string) => {
            if (mode) html.dataset.cursor = mode;
            else delete html.dataset.cursor;
            if (label.textContent !== text) label.textContent = text;
        };

        const onMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            targetX = event.clientX;
            targetY = event.clientY;
            if (!seen) {
                // First move after entering the window: appear in place instead of flying in from the corner.
                seen = true;
                x = targetX;
                y = targetY;
                place();
                html.classList.add('has-cursor');
            }
            kick();
        };

        const onOver = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            const el = event.target instanceof Element ? event.target : null;
            const tagged = el?.closest<HTMLElement>('[data-cursor]');
            if (tagged) {
                setMode(tagged.dataset.cursor ?? 'link', tagged.dataset.cursorLabel ?? '');
            } else if (el?.closest(QUIET)) {
                setMode('hidden', '');
            } else if (el?.closest(LINKS)) {
                setMode('link', '');
            } else {
                setMode(null, '');
            }
        };

        const onLeave = () => {
            seen = false;
            html.classList.remove('has-cursor');
            delete html.dataset.cursor;
            label.textContent = '';
        };

        window.addEventListener('pointermove', onMove, { passive: true });
        document.addEventListener('pointerover', onOver, { passive: true });
        html.addEventListener('pointerleave', onLeave);

        return () => {
            window.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerover', onOver);
            html.removeEventListener('pointerleave', onLeave);
            cancelAnimationFrame(frame);
            html.classList.remove('has-cursor');
            delete html.dataset.cursor;
        };
    }, []);

    return (
        <div ref={rootRef} className="cursor" aria-hidden="true">
            <span className="cursor-dot" />
            <span ref={labelRef} className="cursor-label" />
        </div>
    );
}