import { useEffect, useRef } from 'react';
import { gsap } from './gsap';

const INTERACTIVE_SELECTOR =
  "a, button, input, select, textarea, [role='button'], .row-proof, [data-interactive]";

/**
 * Swiss drafting reticle cursor powered by GSAP quickTo.
 * Adapts to links, 3D/graph viewports (`data-cursor-label`), and the hero Execution X-Ray lens (`data-cursor-xray`).
 * Automatically hides over CodeMirror editors and under `prefers-reduced-motion: reduce`.
 */
export function PageCursor() {
  const cursorRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = cursorRef.current;
    const labelEl = labelRef.current;
    if (!el) return;

    const finePointer = window.matchMedia('(pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    const root = document.documentElement;
    gsap.set(el, { xPercent: -50, yPercent: -50, x: -100, y: -100 });

    const xTo = gsap.quickTo(el, 'x', { duration: 0.28, ease: 'power3.out' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.28, ease: 'power3.out' });
    let visible = false;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;

      if (!visible) {
        gsap.set(el, { x: e.clientX, y: e.clientY });
        visible = true;
        root.classList.add('has-cursor');
      } else {
        xTo(e.clientX);
        yTo(e.clientY);
      }

      const target = e.target as Element | null;

      if (target?.closest('.cm-editor, [data-cursor="hidden"]')) {
        root.setAttribute('data-cursor', 'hidden');
        if (labelEl) labelEl.textContent = '';
        return;
      }

      const xrayEl = target?.closest('[data-cursor-xray]');
      const viewEl = target?.closest('[data-cursor-label]');

      if (xrayEl) {
        root.setAttribute('data-cursor', 'xray');
        if (labelEl) {
          labelEl.textContent = xrayEl.getAttribute('data-cursor-xray') ?? 'X-RAY';
        }
      } else if (viewEl) {
        root.setAttribute('data-cursor', 'view');
        if (labelEl) {
          labelEl.textContent = viewEl.getAttribute('data-cursor-label') ?? '';
        }
      } else if (target?.closest(INTERACTIVE_SELECTOR)) {
        root.setAttribute('data-cursor', 'link');
        if (labelEl) labelEl.textContent = '';
      } else {
        root.removeAttribute('data-cursor');
        if (labelEl) labelEl.textContent = '';
      }
    };

    const onLeave = (e: PointerEvent) => {
      if (!e.relatedTarget) {
        visible = false;
        root.classList.remove('has-cursor');
        root.removeAttribute('data-cursor');
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerout', onLeave);

    return () => {
      root.classList.remove('has-cursor');
      root.removeAttribute('data-cursor');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerout', onLeave);
    };
  }, []);

  return (
    <div ref={cursorRef} className="cursor" aria-hidden="true">
      <span className="cursor-dot" />
      <span className="cursor-crosshair" />
      <span ref={labelRef} className="cursor-label" />
    </div>
  );
}

export default PageCursor;
