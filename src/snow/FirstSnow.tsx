import React, { useEffect, useRef } from 'react';
import { prefersReducedMotion } from './snowPrefs';

interface FirstSnowProps {
  /** Use a quieter snowfall over editors, canvases and other precision workspaces. */
  calm?: boolean;
}

type Kind = 'powder' | 'crystal' | 'soft';

interface Flake {
  kind: Kind;
  x: number;
  y: number;
  previousY: number;
  depth: number;
  size: number;
  fall: number;
  phase: number;
  sway: number;
  spin: number;
  angle: number;
  alpha: number;
}

interface Surface {
  element: Element;
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  bins: Float32Array;
  isButton: boolean;
  catchiness: number;
}

interface Sprites {
  powder: HTMLCanvasElement;
  crystal: HTMLCanvasElement;
  soft: HTMLCanvasElement;
}

const DENSITY = 8.5;
const DENSITY_CALM = 3;
const MAX_FLAKES = 240;
const BUILD_UP = 7.5;
const SURFACE_SELECTOR = '.btn:not(.btn-ghost):not(:disabled), .snow-ledge, [data-snow-catch]';

const makeSprite = (size: number, dpr: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    draw(ctx, size);
  }
  return canvas;
};

const buildSprites = (night: boolean, dpr: number): Sprites => {
  const powder = makeSprite(12, dpr, (ctx, size) => {
    const g = ctx.createRadialGradient(size * 0.38, size * 0.32, 0, size / 2, size / 2, size * 0.48);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.42, night ? 'rgba(238,247,255,.98)' : 'rgba(250,253,255,.98)');
    // In light mode, a cool blue-grey rim separates white flakes from white surfaces.
    g.addColorStop(0.78, night ? 'rgba(214,231,249,.68)' : 'rgba(111,145,180,.62)');
    g.addColorStop(1, night ? 'rgba(194,216,240,.12)' : 'rgba(74,105,140,.22)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.43, 0, Math.PI * 2);
    ctx.fill();
  });

  const crystal = makeSprite(36, dpr, (ctx, size) => {
    const c = size / 2;
    const r = size * 0.45;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // A fine blue-grey underside gives the crystal a little depth on both themes.
    for (const pass of [
      { width: night ? 1.25 : 1.55, color: night ? 'rgba(166,197,229,.78)' : 'rgba(55,91,132,.9)' },
      { width: night ? 0.72 : 0.9, color: 'rgba(255,255,255,1)' },
    ]) {
      ctx.beginPath();
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = pass.width;
      for (let arm = 0; arm < 6; arm++) {
        const a = arm * Math.PI / 3;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        ctx.moveTo(c - ux * r * 0.08, c - uy * r * 0.08);
        ctx.lineTo(c + ux * r, c + uy * r);
        for (const [t, length] of [[0.42, 0.23], [0.66, 0.19], [0.86, 0.12]] as const) {
          const bx = c + ux * r * t;
          const by = c + uy * r * t;
          for (const side of [-1, 1]) {
            const branch = a + side * Math.PI / 3;
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(branch) * r * length, by + Math.sin(branch) * r * length);
          }
        }
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath();
    ctx.arc(c, c, 1.05, 0, Math.PI * 2);
    ctx.fill();
  });

  const soft = makeSprite(54, dpr, (ctx, size) => {
    const g = ctx.createRadialGradient(size * 0.42, size * 0.36, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, night ? 'rgba(239,247,255,.48)' : 'rgba(255,255,255,.64)');
    g.addColorStop(0.48, night ? 'rgba(220,236,252,.24)' : 'rgba(83,119,158,.27)');
    g.addColorStop(1, 'rgba(220,236,252,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });

  return { powder, crystal, soft };
};

/** A restrained, depth-layered snowfall with small, localized surface accumulation. */
export const FirstSnow: React.FC<FirstSnowProps> = ({ calm = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const calmRef = useRef(calm);
  calmRef.current = calm;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || prefersReducedMotion()) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes: Flake[] = [];
    let surfaces: Surface[] = [];
    let sprites: Sprites | null = null;
    let night = true;
    let raf = 0;
    let last = 0;
    let elapsed = 0;
    let surfaceClock = 0;
    let running = false;
    let settleTimer = 0;
    let pointerX = -1000;
    let pointerY = -1000;
    let pointerWind = 0;
    let scrollWind = 0;
    let lastScrollY = window.scrollY;

    const readTheme = () => {
      const root = document.documentElement;
      const nextNight = root.classList.contains('tone-night') || !root.classList.contains('tone-paper');
      if (!sprites || nextNight !== night) {
        night = nextNight;
        sprites = buildSprites(night, dpr);
      }
    };

    const makeFlake = (): Flake => {
      const roll = Math.random();
      const kind: Kind = roll < 0.69 ? 'powder' : roll < 0.94 ? 'crystal' : 'soft';
      const depth = kind === 'powder' ? Math.random() * 0.58 : kind === 'crystal' ? 0.34 + Math.random() * 0.58 : 0.82 + Math.random() * 0.18;
      const size = kind === 'powder' ? 1.5 + depth * 2.2 : kind === 'crystal' ? 5 + depth * 7 : 15 + Math.random() * 13;
      return {
        kind,
        x: Math.random() * Math.max(width, 1),
        y: -20 - Math.random() * Math.max(height, 1),
        previousY: -20,
        depth,
        size,
        fall: 17 + depth * 42 + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
        sway: 5 + Math.random() * 13,
        spin: (Math.random() - 0.5) * (kind === 'crystal' ? 1.05 : 0.12),
        angle: Math.random() * Math.PI,
        alpha: kind === 'soft' ? (night ? 0.34 : 0.48) + Math.random() * 0.16 : (night ? 0.68 : 0.78) + depth * (night ? 0.3 : 0.22),
      };
    };

    const targetCount = () => Math.min(MAX_FLAKES, Math.round(width * height / 100000 * (calmRef.current ? DENSITY_CALM : DENSITY)));
    const fillFlakes = () => {
      const target = targetCount();
      if (flakes.length > target) flakes.length = target;
      while (flakes.length < target) flakes.push(makeFlake());
    };

    const sampleSurfaces = () => {
      const previous = new Map(surfaces.map((surface) => [surface.element, surface]));
      const next: Surface[] = [];
      document.querySelectorAll(SURFACE_SELECTOR).forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 12 || rect.bottom < -12 || rect.top > height + 12) return;
        const style = window.getComputedStyle(element);
        const old = previous.get(element);
        const isButton = element.matches('.btn');
        const binsCount = Math.max(12, Math.min(72, Math.ceil(rect.width / 8)));
        const bins = old?.bins.length === binsCount ? old.bins : new Float32Array(binsCount);
        next.push({
          element,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          radius: Math.min(24, parseFloat(style.borderTopLeftRadius) || (isButton ? 8 : 2)),
          bins,
          isButton,
          // Buttons catch a little snow, but not every button is guaranteed to collect it.
          catchiness: isButton ? (element.matches(':hover') ? 0.2 : 0.38) : 0.24,
        });
      });
      surfaces = next;
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sprites = null;
      readTheme();
      fillFlakes();
      sampleSurfaces();
    };

    const settleOnSurface = (flake: Flake) => {
      if (flake.kind === 'soft' || Math.random() > 0.62) return false;
      for (const surface of surfaces) {
        if (flake.x < surface.left || flake.x > surface.left + surface.width) continue;
        if (flake.previousY > surface.top + 1 || flake.y < surface.top - 1 || flake.y > surface.top + 7) continue;
        if (Math.random() > surface.catchiness * (0.65 + flake.depth * 0.6)) continue;
        const ratio = (flake.x - surface.left) / Math.max(surface.width, 1);
        const index = Math.min(surface.bins.length - 1, Math.max(0, Math.floor(ratio * surface.bins.length)));
        surface.bins[index] = Math.min(surface.isButton ? 5.2 : 3.4, surface.bins[index] + (flake.kind === 'crystal' ? 0.75 : 0.38 + flake.depth * 0.3));
        // Powder drifts a little into neighbouring points instead of forming a perfect line.
        if (index > 0) surface.bins[index - 1] = Math.min(5.2, surface.bins[index - 1] + 0.12);
        if (index < surface.bins.length - 1) surface.bins[index + 1] = Math.min(5.2, surface.bins[index + 1] + 0.12);
        return true;
      }
      return false;
    };

    const drawSurfaceSnow = (surface: Surface) => {
      const { left, top, width: w, height: h, radius, bins, isButton } = surface;
      const max = Math.max(...bins);
      if (max < 0.45) return;

      ctx.save();
      // Clip to the real rounded shape, with a small allowance above the top edge for the drift.
      ctx.beginPath();
      const r = Math.min(radius + 2, 26, (w + 2) / 2, (h + 6) / 2);
      ctx.moveTo(left - 1 + r, top - 5);
      ctx.lineTo(left + w + 1 - r, top - 5);
      ctx.quadraticCurveTo(left + w + 1, top - 5, left + w + 1, top - 5 + r);
      ctx.lineTo(left + w + 1, top + h + 1 - r);
      ctx.quadraticCurveTo(left + w + 1, top + h + 1, left + w + 1 - r, top + h + 1);
      ctx.lineTo(left - 1 + r, top + h + 1);
      ctx.quadraticCurveTo(left - 1, top + h + 1, left - 1, top + h + 1 - r);
      ctx.lineTo(left - 1, top - 5 + r);
      ctx.quadraticCurveTo(left - 1, top - 5, left - 1 + r, top - 5);
      ctx.closePath();
      ctx.clip();

      const step = w / Math.max(1, bins.length - 1);
      const edge = (i: number) => {
        const local = bins[i];
        const leftNeighbour = bins[Math.max(0, i - 1)];
        const rightNeighbour = bins[Math.min(bins.length - 1, i + 1)];
        const smoothed = local * 0.58 + (leftNeighbour + rightNeighbour) * 0.21;
        const irregular = Math.sin(i * 1.73 + left * 0.07) * 0.35 + Math.sin(i * 0.61 + top) * 0.22;
        return Math.max(0, smoothed + irregular * Math.min(1, smoothed));
      };

      ctx.beginPath();
      ctx.moveTo(left - 2, top + 1);
      for (let i = 0; i < bins.length; i++) ctx.lineTo(left + i * step, top + 1 - Math.min(4.8, edge(i)));
      ctx.lineTo(left + w + 2, top + 1);
      ctx.closePath();

      const snow = ctx.createLinearGradient(0, top - 5, 0, top + 4);
      snow.addColorStop(0, 'rgba(255,255,255,1)');
      snow.addColorStop(0.52, night ? 'rgba(239,247,255,.98)' : 'rgba(250,253,255,1)');
      snow.addColorStop(1, night ? 'rgba(190,215,241,.78)' : 'rgba(112,145,180,.78)');
      ctx.shadowColor = night ? 'rgba(8,22,38,.2)' : 'rgba(47,76,111,.42)';
      ctx.shadowBlur = isButton ? (night ? 3 : 5) : (night ? 2 : 4);
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = snow;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // A cold, fine highlight catches light along the top of the drift.
      ctx.beginPath();
      for (let i = 0; i < bins.length; i++) {
        const y = top + 1 - Math.min(4.8, edge(i));
        if (i === 0) ctx.moveTo(left + i * step, y);
        else ctx.lineTo(left + i * step, y);
      }
      ctx.strokeStyle = night ? 'rgba(255,255,255,.96)' : 'rgba(255,255,255,1)';
      ctx.lineWidth = night ? 0.7 : 0.95;
      ctx.stroke();

      if (!night) {
        ctx.beginPath();
        for (let i = 0; i < bins.length; i++) {
          const y = top + 1 - Math.min(4.8, edge(i));
          if (i === 0) ctx.moveTo(left + i * step, y + 1.15);
          else ctx.lineTo(left + i * step, y + 1.15);
        }
        ctx.strokeStyle = 'rgba(65,101,143,.48)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      // Tiny crystalline grains are sparse; they should read as packed powder, not glitter.
      if (max > 2.1) {
        ctx.fillStyle = 'rgba(255,255,255,.76)';
        for (let i = 0; i < bins.length; i += 7) {
          if (bins[i] > 1.5 && Math.sin(i * 9.1 + left) > 0.1) {
            ctx.beginPath();
            ctx.arc(left + i * step, top - 1.5, 0.45, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    };

    const drawFlake = (flake: Flake, image: HTMLCanvasElement, alpha: number) => {
      ctx.globalAlpha = alpha;
      if (flake.kind === 'crystal') {
        ctx.save();
        ctx.translate(flake.x, flake.y);
        ctx.rotate(flake.angle);
        ctx.drawImage(image, -flake.size / 2, -flake.size / 2, flake.size, flake.size);
        ctx.restore();
      } else {
        ctx.drawImage(image, flake.x - flake.size / 2, flake.y - flake.size / 2, flake.size, flake.size);
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.04);
      last = now;
      elapsed += dt;
      if (!sprites) return;

      surfaceClock += dt;
      if (surfaceClock > 0.35) {
        surfaceClock = 0;
        sampleSurfaces();
      }
      if (Math.abs(flakes.length - targetCount()) > 3) fillFlakes();

      const build = Math.min(1, elapsed / BUILD_UP);
      const visible = 1 - Math.pow(1 - build, 2.1);
      const gust = Math.sin(elapsed * 0.21) * 9 + Math.sin(elapsed * 0.57 + 1.2) * 4;
      scrollWind *= Math.pow(0.025, dt);
      const wind = (gust + pointerWind * 5 + scrollWind) * (1 + 0.22 * Math.sin(elapsed * 0.16));
      const quiet = calmRef.current ? 0.62 : 1;

      ctx.clearRect(0, 0, width, height);
      for (const kind of ['soft', 'powder', 'crystal'] as const) {
        const image = sprites[kind];
        for (const flake of flakes) {
          if (flake.kind !== kind) continue;
          flake.previousY = flake.y;
          const flutter = Math.sin(elapsed * 0.55 + flake.phase) * flake.sway;
          const tremble = Math.sin(elapsed * 2.1 + flake.phase * 1.8) * (1.2 * flake.depth);
          flake.y += flake.fall * dt;
          flake.x += (wind * (0.3 + flake.depth * 0.7) + flutter + tremble) * dt;
          flake.angle += flake.spin * dt;

          if (flake.depth > 0.45 && kind !== 'soft') {
            const dx = flake.x - pointerX;
            const dy = flake.y - pointerY;
            const distanceSquared = dx * dx + dy * dy;
            if (distanceSquared < 8100 && distanceSquared > 0.01) {
              const distance = Math.sqrt(distanceSquared);
              const force = (1 - distance / 90) * 75 * dt;
              flake.x += dx / distance * force;
              flake.y += dy / distance * force;
            }
          }

          if (settleOnSurface(flake)) {
            flake.y = -flake.size - Math.random() * 50;
            flake.x = Math.random() * width;
            continue;
          }
          if (flake.y > height + flake.size) {
            flake.y = -flake.size - Math.random() * 70;
            flake.x = Math.random() * width;
          }
          if (flake.x > width + flake.size) flake.x = -flake.size;
          else if (flake.x < -flake.size) flake.x = width + flake.size;

          const stagger = Math.min(1, visible * (0.55 + flake.depth * 0.65));
          if (stagger > 0) drawFlake(flake, image, flake.alpha * stagger * quiet);
        }
      }

      // Deposits slowly relax and occasionally shed a little powder from exposed edges.
      ctx.globalAlpha = 1;
      for (const surface of surfaces) {
        for (let i = 0; i < surface.bins.length; i++) {
          if (surface.bins[i] > 0) {
            surface.bins[i] = Math.max(0, surface.bins[i] - dt * 0.008);
            if (surface.bins[i] > 4.2 && Math.random() < dt * 0.035) surface.bins[i] *= 0.78;
          }
        }
        drawSurfaceSnow(surface);
      }
      ctx.globalAlpha = 1;
    };

    const start = () => {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onPointer = (event: PointerEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerWind = event.clientX / Math.max(width, 1) * 2 - 1;
    };
    const onScroll = () => {
      const y = window.scrollY;
      scrollWind = Math.max(-42, Math.min(42, scrollWind + (y - lastScrollY) * 0.1));
      lastScrollY = y;
      sampleSurfaces();
    };

    const root = document.documentElement;
    root.classList.add('snowing');
    settleTimer = window.setTimeout(() => root.classList.add('snow-settled'), 7000);
    resize();
    start();
    const observer = new MutationObserver(() => {
      readTheme();
      sampleSurfaces();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stop();
      window.clearTimeout(settleTimer);
      root.classList.remove('snowing', 'snow-settled');
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" data-testid="first-snow" className="pointer-events-none fixed inset-0 z-[60]" />;
};
