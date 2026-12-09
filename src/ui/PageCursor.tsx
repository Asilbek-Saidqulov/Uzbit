import { useEffect, useRef } from "react";

const INTERACTIVE_SELECTOR =
    "a, button, input, select, textarea, [role='button'], .row-proof, [data-interactive]";

export function PageCursor() {
    const cursorRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        const el = cursorRef.current;
        const labelEl = labelRef.current;
        if (!el) return;

        const finePointer = window.matchMedia("(pointer: fine)");
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        if (!finePointer.matches || reducedMotion.matches) return;

        const root = document.documentElement;
        let targetX = -100;
        let targetY = -100;
        let x = -100;
        let y = -100;
        let raf = 0;
        let visible = false;

        const tick = () => {
            raf = 0;
            x += (targetX - x) * 0.24;
            y += (targetY - y) * 0.24;

            el.style.transform = `translate3d(${x}px, ${y}px, 0)`;

            if (Math.abs(targetX - x) > 0.1 || Math.abs(targetY - y) > 0.1) {
                raf = requestAnimationFrame(tick);
            }
        };

        const onMove = (e: PointerEvent) => {
            if (e.pointerType === "touch") return;
            targetX = e.clientX;
            targetY = e.clientY;

            if (!visible) {
                x = targetX;
                y = targetY;
                visible = true;
                root.classList.add("has-cursor");
            }

            const target = e.target as Element | null;
            const viewEl = target?.closest("[data-cursor-label]");
            if (viewEl) {
                root.setAttribute("data-cursor", "view");
                if (labelEl) {
                    labelEl.textContent =
                        viewEl.getAttribute("data-cursor-label") ?? "";
                }
            } else if (target?.closest(INTERACTIVE_SELECTOR)) {
                root.setAttribute("data-cursor", "link");
                if (labelEl) labelEl.textContent = "";
            } else {
                root.removeAttribute("data-cursor");
                if (labelEl) labelEl.textContent = "";
            }

            if (!raf) raf = requestAnimationFrame(tick);
        };

        const onLeave = (e: PointerEvent) => {
            if (!e.relatedTarget) {
                visible = false;
                root.classList.remove("has-cursor");
                root.removeAttribute("data-cursor");
            }
        };

        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("pointerout", onLeave);

        return () => {
            if (raf) cancelAnimationFrame(raf);
            root.classList.remove("has-cursor");
            root.removeAttribute("data-cursor");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerout", onLeave);
        };
    }, []);

    return (
        <div ref={cursorRef} className="cursor" aria-hidden="true">
            <span className="cursor-dot" />
            <span ref={labelRef} className="cursor-label" />
        </div>
    );
}

export default PageCursor;