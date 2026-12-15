import React, { useEffect, useRef, useState } from 'react';

interface LivePlateCanvasProps {
  src: string;
  className?: string;
  /** Normalized focal point for object-cover crop (0..1). */
  focalX?: number;
  focalY?: number;
  /** Subtle optical pointer refraction strength (0..1). */
  refraction?: number;
  /** Optional parallax shift multiplier on scroll. */
  parallax?: number;
}

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_texRes;
uniform vec2 u_focal;
uniform vec2 u_pointer;
uniform float u_pointerActive;
uniform float u_time;
uniform float u_scroll;
uniform float u_refraction;
uniform float u_parallax;

out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec2 coverUv(vec2 uv, vec2 screenRes, vec2 texRes, vec2 focal) {
  float screenAspect = screenRes.x / max(screenRes.y, 1.0);
  float texAspect = texRes.x / max(texRes.y, 1.0);
  vec2 scale = vec2(1.0);
  if (screenAspect > texAspect) {
    scale.y = texAspect / screenAspect;
  } else {
    scale.x = screenAspect / texAspect;
  }
  return (uv - focal) * scale + focal;
}

void main() {
  // Flip Y for HTML image coordinates
  vec2 screenUv = vec2(v_uv.x, 1.0 - v_uv.y);

  // Subtle overscan so pointer parallax & scroll drift never expose edges
  float zoom = 1.055;
  vec2 centered = (screenUv - u_focal) / zoom + u_focal;

  // Pointer parallax & breathing motion
  vec2 ptrOffset = (u_pointer - 0.5) * 0.022 * u_pointerActive;
  float breathe = sin(u_time * 0.35) * 0.004;
  vec2 drift = vec2(breathe, (u_scroll - 0.5) * 0.04 * u_parallax);

  vec2 uv = coverUv(centered - ptrOffset + drift, u_res, u_texRes, u_focal);

  // Optical glass refraction & micro-dispersion around pointer
  vec2 aspectVec = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 d = (screenUv - u_pointer) * aspectVec;
  float dist = length(d);
  float lens = exp(-dist * dist * 16.0) * u_pointerActive * u_refraction;

  vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
  vec2 warp = dir * lens * 0.014;
  float chroma = lens * 0.0045;

  float r = texture(u_tex, clamp(uv - warp + dir * chroma, 0.001, 0.999)).r;
  float g = texture(u_tex, clamp(uv - warp, 0.001, 0.999)).g;
  float b = texture(u_tex, clamp(uv - warp - dir * chroma, 0.001, 0.999)).b;

  vec3 color = vec3(r, g, b);

  // Delicate warm vermilion caustic lift inside pointer halo
  float caustic = exp(-dist * dist * 10.0) * u_pointerActive * 0.035;
  color += vec3(0.95, 0.27, 0.12) * caustic;

  // Ultra-fine film grain to eliminate dark gradient banding
  float grain = (hash(gl_FragCoord.xy + fract(u_time) * 17.0) - 0.5) * 0.016;
  color = clamp(color + grain, 0.0, 1.0);

  outColor = vec4(color, 1.0);
}`;

/**
 * Projects a high-resolution key-art plate onto an edge-to-edge WebGL2 canvas
 * with optical glass refraction, smooth pointer parallax, scroll drift, and
 * anti-banding film grain. Falls back cleanly to a crisp <img> under SSR or
 * software rendering.
 */
export const LivePlateCanvas: React.FC<LivePlateCanvasProps> = ({
  src,
  className = '',
  focalX = 0.55,
  focalY = 0.5,
  refraction = 0.85,
  parallax = 1,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [glReady, setGlReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const compile = (type: number, code: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uTex = gl.getUniformLocation(prog, 'u_tex');
    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTexRes = gl.getUniformLocation(prog, 'u_texRes');
    const uFocal = gl.getUniformLocation(prog, 'u_focal');
    const uPointer = gl.getUniformLocation(prog, 'u_pointer');
    const uPointerActive = gl.getUniformLocation(prog, 'u_pointerActive');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uScroll = gl.getUniformLocation(prog, 'u_scroll');
    const uRefraction = gl.getUniformLocation(prog, 'u_refraction');
    const uParallax = gl.getUniformLocation(prog, 'u_parallax');

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(pointer: fine)').matches;

    let disposed = false;
    let texLoaded = false;
    let texW = 1920;
    let texH = 1080;
    let width = 1;
    let height = 1;
    let raf = 0;
    let inView = true;

    let ptrTargetX = 0.65;
    let ptrTargetY = 0.5;
    let ptrX = 0.65;
    let ptrY = 0.5;
    let ptrWeightTarget = 0;
    let ptrWeight = 0;
    let scrollNorm = 0.5;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
      width = Math.max(1, Math.round(rect.width * dpr));
      height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
    };

    const draw = (nowMs: number) => {
      if (disposed || !texLoaded) return;

      const rect = host.getBoundingClientRect();
      const total = window.innerHeight + rect.height;
      scrollNorm = total > 0 ? Math.min(1, Math.max(0, (window.innerHeight - rect.top) / total)) : 0.5;

      ptrX += (ptrTargetX - ptrX) * 0.08;
      ptrY += (ptrTargetY - ptrY) * 0.08;
      ptrWeight += (ptrWeightTarget - ptrWeight) * 0.08;

      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uRes, width, height);
      gl.uniform2f(uTexRes, texW, texH);
      gl.uniform2f(uFocal, focalX, focalY);
      gl.uniform2f(uPointer, ptrX, ptrY);
      gl.uniform1f(uPointerActive, ptrWeight);
      gl.uniform1f(uTime, reduced ? 0 : nowMs * 0.001);
      gl.uniform1f(uScroll, reduced ? 0.5 : scrollNorm);
      gl.uniform1f(uRefraction, reduced ? 0 : refraction);
      gl.uniform1f(uParallax, reduced ? 0 : parallax);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const startLoop = () => {
      if (reduced || raf || !texLoaded || !inView || document.hidden) return;
      const loop = (t: number) => {
        draw(t);
        if (!disposed && inView && !document.hidden && !reduced) {
          raf = requestAnimationFrame(loop);
        } else {
          raf = 0;
        }
      };
      raf = requestAnimationFrame(loop);
    };

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (disposed) return;
      texW = img.naturalWidth || 1920;
      texH = img.naturalHeight || 1080;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      texLoaded = true;
      resize();
      draw(performance.now());
      setGlReady(true);
      startLoop();
    };
    img.src = src;

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced && texLoaded) draw(0);
    });
    ro.observe(host);

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        if (inView) startLoop();
        else stopLoop();
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(host);

    const onVis = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    document.addEventListener('visibilitychange', onVis);

    const onMove = (e: PointerEvent) => {
      if (!finePointer || reduced) return;
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (inside) {
        ptrTargetX = (e.clientX - rect.left) / rect.width;
        ptrTargetY = (e.clientY - rect.top) / rect.height;
        ptrWeightTarget = 1;
      } else {
        ptrWeightTarget = 0;
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    return () => {
      disposed = true;
      stopLoop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointermove', onMove);
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [src, focalX, focalY, refraction, parallax]);

  return (
    <div ref={hostRef} className={`pointer-events-none absolute inset-0 overflow-hidden bg-canvas ${className}`} aria-hidden="true">
      <img
        src={src}
        alt=""
        decoding="async"
        loading="eager"
        style={{ objectPosition: `${focalX * 100}% ${focalY * 100}%` }}
        className={`h-full w-full object-cover transition-opacity duration-700 ${glReady ? 'opacity-0' : 'opacity-100'}`}
      />
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${glReady ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
};

export default LivePlateCanvas;
