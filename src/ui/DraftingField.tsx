import { useEffect, useRef } from "react";

type RGB = [number, number, number];
type Palette = { line: RGB; ink: RGB; accent: RGB };

interface DraftingFieldProps {
    /** Optional extra-calm workspace mode (also auto-enabled when `[data-drafting-calm]` is in the DOM). */
    calm?: boolean;
}

const FALLBACK: Palette = {
    line: [44, 42, 38],
    ink: [244, 243, 239],
    accent: [242, 70, 30],
};

const VERT_SRC = `#version 300 es
in vec2 a_pos;
void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 u_res;
uniform float u_dpr;
uniform float u_time;
uniform float u_scroll;
uniform vec2 u_pointer;
uniform float u_pointerWeight;
uniform vec3 u_line;
uniform vec3 u_ink;
uniform vec3 u_accent;
uniform vec4 u_quiet;
uniform float u_calm;

out vec4 outColor;

/** Ultra-fine per-pixel matte grain for paper / anodized obsidian tooth. */
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

/** Optional focal quiet zone driven by [data-drafting-quiet]. */
float quietMask(vec2 p) {
    if (u_quiet.z <= 0.0 || u_quiet.w <= 0.0) return 1.0;
    vec2 d = (p - u_quiet.xy) / max(u_quiet.zw, vec2(1.0));
    float dist = length(d);
    return mix(0.10, 1.0, smoothstep(0.55, 1.35, dist));
}

/** Symmetric center-column margin mask so contours breathe in gutters, not behind data tables. */
float marginMask(vec2 p) {
    float halfContent = min(u_res.x * 0.44, 560.0 * u_dpr);
    float distFromCenter = abs(p.x - u_res.x * 0.5);
    float edge = smoothstep(halfContent * 0.52, halfContent * 1.15, distFromCenter);
    float centerFloor = mix(0.36, 0.14, u_calm);
    return mix(centerFloor, 1.0, edge);
}

float scalarField(vec2 p, vec2 pointer, float pWeight, float t, float scrollY) {
    vec2 uv = (p - 0.5 * u_res) / min(u_res.x, u_res.y);
    uv.y += scrollY * 0.00022;

    vec2 ptrUv = (pointer - 0.5 * u_res) / min(u_res.x, u_res.y);
    ptrUv.y += scrollY * 0.00022;
    vec2 dp = uv - ptrUv;
    float d2 = dot(dp, dp);
    float warp = exp(-d2 * 10.5) * pWeight * mix(1.0, 0.65, u_calm);
    uv -= dp * warp * 0.18;

    float wave =
        sin(uv.x * 3.1 + t * 0.18) * cos(uv.y * 2.6 - t * 0.14) +
        0.42 * sin((uv.x + uv.y) * 4.2 - t * 0.12) +
        0.35 * length(uv - vec2(0.18, -0.05));

    return wave;
}

void main() {
    vec2 cssPos = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);

    float f = scalarField(cssPos, u_pointer, u_pointerWeight, u_time, u_scroll);

    float bands = f * 4.2;
    float distToLine = abs(fract(bands - 0.5) - 0.5) / max(fwidth(bands), 0.0001);
    float fineContour = 1.0 - smoothstep(0.0, 1.25, distToLine);

    float majorBands = bands * 0.25;
    float distToMajor = abs(fract(majorBands - 0.5) - 0.5) / max(fwidth(majorBands), 0.0001);
    float majorContour = 1.0 - smoothstep(0.0, 1.45, distToMajor);

    float ptrRadius = 170.0 * u_dpr;
    float ptrDist = length(cssPos - u_pointer);
    float ptrGlow = exp(-(ptrDist * ptrDist) / (2.0 * ptrRadius * ptrRadius)) * u_pointerWeight;

    float mask = quietMask(cssPos) * marginMask(cssPos);

    vec3 contourCol = mix(u_line, u_accent, ptrGlow * mix(0.62, 0.42, u_calm));
    float baseAlpha = fineContour * mix(0.095, 0.075, u_calm) + majorContour * mix(0.125, 0.095, u_calm);
    float hoverBoost = (fineContour + majorContour) * ptrGlow * mix(0.12, 0.07, u_calm);
    float cA = clamp((baseAlpha + hoverBoost) * mask, 0.0, 1.0);

    // Subtle matte grain composited under contours (straight-alpha source-over).
    float gA = hash12(gl_FragCoord.xy) * 0.016;
    float outA = cA + gA * (1.0 - cA);
    vec3 outCol = (contourCol * cA + u_ink * gA * (1.0 - cA)) / max(outA, 0.0001);

    outColor = vec4(outCol, outA);
}`;

function readRGB(style: CSSStyleDeclaration, token: string, fallback: RGB): RGB {
    const v = style.getPropertyValue(token).trim().split(/\s+/).map(Number);
    if (v.length >= 3 && v.slice(0, 3).every(Number.isFinite)) {
        return [v[0], v[1], v[2]];
    }
    return fallback;
}

export default function DraftingField({ calm }: DraftingFieldProps = {}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const calmPropRef = useRef<boolean | undefined>(calm);
    calmPropRef.current = calm;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const gl = canvas.getContext("webgl2", {
            alpha: true,
            antialias: true,
            premultipliedAlpha: false,
        });
        if (!gl) return;

        const compile = (type: number, src: string) => {
            const s = gl.createShader(type);
            if (!s) return null;
            gl.shaderSource(s, src);
            gl.compileShader(s);
            return s;
        };

        const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
        const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) {
            if (vs) gl.deleteShader(vs);
            if (fs) gl.deleteShader(fs);
            return;
        }

        const prog = gl.createProgram();
        if (!prog) {
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            return;
        }
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.useProgram(prog);

        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
            gl.STATIC_DRAW
        );
        const locPos = gl.getAttribLocation(prog, "a_pos");
        gl.enableVertexAttribArray(locPos);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

        const uRes = gl.getUniformLocation(prog, "u_res");
        const uDpr = gl.getUniformLocation(prog, "u_dpr");
        const uTime = gl.getUniformLocation(prog, "u_time");
        const uScroll = gl.getUniformLocation(prog, "u_scroll");
        const uPointer = gl.getUniformLocation(prog, "u_pointer");
        const uPointerWeight = gl.getUniformLocation(prog, "u_pointerWeight");
        const uLine = gl.getUniformLocation(prog, "u_line");
        const uInk = gl.getUniformLocation(prog, "u_ink");
        const uAccent = gl.getUniformLocation(prog, "u_accent");
        const uQuiet = gl.getUniformLocation(prog, "u_quiet");
        const uCalm = gl.getUniformLocation(prog, "u_calm");

        const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        const finePointerQuery = window.matchMedia("(pointer: fine)");

        let width = 0;
        let height = 0;
        let dpr = 1;
        let raf = 0;
        let lastTime = 0;
        let phase = 0;
        let scrollY = window.scrollY;
        let targetPX = 0;
        let targetPY = 0;
        let px = 0;
        let py = 0;
        let pWeight = 0;
        let pActive = false;
        let calmTarget = 0;
        let calmValue = 0;
        let palette: Palette = { ...FALLBACK };
        let quiet: [number, number, number, number] = [0, 0, 0, 0];

        const refreshPalette = () => {
            const style = getComputedStyle(canvas);
            palette = {
                line: readRGB(style, "--line", FALLBACK.line),
                ink: readRGB(style, "--ink", FALLBACK.ink),
                accent: readRGB(style, "--accent", FALLBACK.accent),
            };
        };

        const updateQuietAndCalm = () => {
            const el = document.querySelector("[data-drafting-quiet]");
            if (el) {
                const r = el.getBoundingClientRect();
                quiet = [
                    r.left + r.width * 0.5,
                    r.top + r.height * 0.5,
                    r.width * 0.58 + 32,
                    r.height * 0.62 + 24,
                ];
            } else {
                quiet = [0, 0, 0, 0];
            }

            const isCalm =
                calmPropRef.current ??
                Boolean(document.querySelector("[data-drafting-calm]"));
            calmTarget = isCalm ? 1 : 0;
        };

        const resize = () => {
            width = window.innerWidth;
            height = window.innerHeight;
            dpr = Math.min(window.devicePixelRatio || 1, 2);

            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            gl.viewport(0, 0, canvas.width, canvas.height);

            refreshPalette();
            updateQuietAndCalm();
            calmValue = calmTarget;
            if (!raf) raf = requestAnimationFrame(frame);
        };

        const frame = (time: number) => {
            raf = 0;
            if (document.hidden) return;

            const delta = lastTime ? Math.min(time - lastTime, 32) : 16;
            lastTime = time;

            if (!motionQuery.matches) {
                phase += delta * 0.001;
                px += (targetPX - px) * 0.12;
                py += (targetPY - py) * 0.12;
                pWeight += ((pActive ? 1 : 0) - pWeight) * 0.09;
                calmValue += (calmTarget - calmValue) * 0.08;
            } else {
                calmValue = calmTarget;
            }

            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);

            gl.uniform2f(uRes, width * dpr, height * dpr);
            gl.uniform1f(uDpr, dpr);
            gl.uniform1f(uTime, phase);
            gl.uniform1f(uScroll, scrollY * dpr);
            gl.uniform2f(uPointer, px * dpr, py * dpr);
            gl.uniform1f(uPointerWeight, pWeight);
            gl.uniform3f(
                uLine,
                palette.line[0] / 255,
                palette.line[1] / 255,
                palette.line[2] / 255
            );
            gl.uniform3f(
                uInk,
                palette.ink[0] / 255,
                palette.ink[1] / 255,
                palette.ink[2] / 255
            );
            gl.uniform3f(
                uAccent,
                palette.accent[0] / 255,
                palette.accent[1] / 255,
                palette.accent[2] / 255
            );
            gl.uniform4f(
                uQuiet,
                quiet[0] * dpr,
                quiet[1] * dpr,
                quiet[2] * dpr,
                quiet[3] * dpr
            );
            gl.uniform1f(uCalm, calmValue);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            if (!motionQuery.matches) {
                raf = requestAnimationFrame(frame);
            }
        };

        const onPointerMove = (e: PointerEvent) => {
            if (!finePointerQuery.matches || e.pointerType === "touch") return;
            if (!pActive) {
                px = e.clientX;
                py = e.clientY;
            }
            targetPX = e.clientX;
            targetPY = e.clientY;
            pActive = true;
        };

        const onPointerOut = (e: PointerEvent) => {
            if (!e.relatedTarget) pActive = false;
        };

        const onScroll = () => {
            scrollY = window.scrollY;
            updateQuietAndCalm();
        };

        const onVisibilityChange = () => {
            if (document.hidden) {
                if (raf) cancelAnimationFrame(raf);
                raf = 0;
                lastTime = 0;
            } else if (!raf) {
                raf = requestAnimationFrame(frame);
            }
        };

        const themeObserver = new MutationObserver(() => {
            refreshPalette();
            if (motionQuery.matches && !raf) raf = requestAnimationFrame(frame);
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class", "data-theme"],
        });
        themeObserver.observe(document.body, {
            attributes: true,
            attributeFilter: ["class", "data-theme"],
        });

        window.addEventListener("resize", resize);
        window.addEventListener("pointermove", onPointerMove, { passive: true });
        window.addEventListener("pointerout", onPointerOut);
        window.addEventListener("scroll", onScroll, { passive: true });
        document.addEventListener("visibilitychange", onVisibilityChange);
        resize();

        return () => {
            if (raf) cancelAnimationFrame(raf);
            themeObserver.disconnect();
            window.removeEventListener("resize", resize);
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerout", onPointerOut);
            window.removeEventListener("scroll", onScroll);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            if (buf) gl.deleteBuffer(buf);
            gl.deleteProgram(prog);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
        };
    }, []);

    return (
        <div className="drafting-field" aria-hidden="true">
            <canvas ref={canvasRef} className="drafting-field__canvas" />
        </div>
    );
}