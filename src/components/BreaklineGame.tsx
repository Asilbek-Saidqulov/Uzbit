import React, { useEffect, useRef, useState } from 'react';

type Phase = 'idle' | 'playing' | 'over';
type CrashCode = 'RE' | 'WA';
type RGB = [number, number, number];

interface Palette {
  canvas: RGB;
  panel: RGB;
  line: RGB;
  ink: RGB;
  muted: RGB;
  accent: RGB;
}

interface Obstacle {
  kind: 'spike' | 'double' | 'gap' | 'platform';
  x: number;
  w: number;
  h: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
  accent: boolean;
}

interface BreaklineGameProps {
  className?: string;
}

const HIGH_SCORE_KEY = 'uzbit_breakline_best';

const FALLBACK_NIGHT: Palette = {
  canvas: [12, 11, 10],
  panel: [19, 18, 17],
  line: [44, 42, 38],
  ink: [244, 243, 239],
  muted: [154, 151, 143],
  accent: [242, 70, 30],
};

// Physics — mathematically verified so every obstacle stays comfortably clearable.
const CUBE_SIZE = 26;
const GRAVITY = 2350;
const JUMP_VY = -700;
const START_SPEED = 330;
const MAX_SPEED = 590;
const ROT_SPEED = Math.PI / 0.596; // clean 180° flip per flat jump
const JUMP_BUFFER_MS = 120;
const COYOTE_MS = 80;
const RESTART_LOCK_MS = 260;

function rgb(c: RGB, alpha = 1): string {
  return alpha >= 1
    ? `rgb(${c[0]}, ${c[1]}, ${c[2]})`
    : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

function readRGB(style: CSSStyleDeclaration, token: string, fallback: RGB): RGB {
  const parts = style.getPropertyValue(token).trim().split(/\s+/).map(Number);
  if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
    return [parts[0], parts[1], parts[2]];
  }
  return fallback;
}

function loadBest(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(HIGH_SCORE_KEY);
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function saveBest(score: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HIGH_SCORE_KEY, String(score));
  } catch {
    // ignore blocked storage
  }
}

function padScore(n: number): string {
  return String(Math.floor(n)).padStart(4, '0');
}

export const BreaklineGame: React.FC<BreaklineGameProps> = ({ className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scoreElRef = useRef<HTMLSpanElement>(null);
  const bestElRef = useRef<HTMLSpanElement>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [soundOn, setSoundOn] = useState(false);

  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const triggerInputRef = useRef<() => void>(() => {});
  const releaseInputRef = useRef<() => void>(() => {});

  const playTone = (freqStart: number, freqEnd: number, duration: number, type: OscillatorType, gainPeak: number) => {
    if (!soundRef.current || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AC();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume();

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // silently ignore audio failures
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let groundY = 0;
    let playerX = 0;
    let dpr = 1;
    let palette: Palette = { ...FALLBACK_NIGHT };

    // Mutable simulation state (no React re-renders per frame)
    let state: Phase = 'idle';
    let best = loadBest();
    let score = 0;
    let distance = 0;
    let lastMilestone = 0;
    let speed = START_SPEED;
    let idleClock = 0;
    let overTimestamp = 0;
    let crashCode: CrashCode = 'RE';
    let isNewBest = false;

    let py = 0; // player bottom Y
    let vy = 0;
    let rot = 0;
    let grounded = true;
    let lastGroundedAt = 0;
    let jumpQueuedAt = -999;
    let holding = false;
    let squashX = 1;
    let squashY = 1;
    let shakeTime = 0;
    let shakeAmp = 0;
    let crashedHidden = false;

    let obstacles: Obstacle[] = [];
    let particles: Particle[] = [];
    let trail: { x: number; y: number }[] = [];
    let nextSpawnX = 0;

    if (bestElRef.current) bestElRef.current.textContent = padScore(best);
    if (scoreElRef.current) scoreElRef.current.textContent = padScore(0);

    const refreshPalette = () => {
      const style = getComputedStyle(canvas);
      palette = {
        canvas: readRGB(style, '--canvas', FALLBACK_NIGHT.canvas),
        panel: readRGB(style, '--panel', FALLBACK_NIGHT.panel),
        line: readRGB(style, '--line', FALLBACK_NIGHT.line),
        ink: readRGB(style, '--ink', FALLBACK_NIGHT.ink),
        muted: readRGB(style, '--muted', FALLBACK_NIGHT.muted),
        accent: readRGB(style, '--accent', FALLBACK_NIGHT.accent),
      };
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(280, Math.round(rect.width));
      height = Math.max(210, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const prevGround = groundY;
      groundY = Math.round(height * 0.72);
      playerX = Math.round(Math.min(130, Math.max(64, width * 0.16)));

      if (state === 'idle' || prevGround === 0) {
        py = groundY;
      } else {
        py += groundY - prevGround;
      }
      refreshPalette();
    };

    const spawnBurst = (cx: number, cy: number, count: number, power: number, accentBias: number) => {
      const n = reduceMotion ? Math.ceil(count * 0.4) : count;
      for (let i = 0; i < n; i++) {
        const angle = -Math.PI * Math.random() - (power > 220 ? 0.15 : 0);
        const spd = power * (0.35 + Math.random() * 0.85);
        particles.push({
          x: cx + (Math.random() - 0.5) * 10,
          y: cy + (Math.random() - 0.5) * 6,
          vx: Math.cos(angle) * spd - speed * (power > 220 ? 0.15 : 0.3),
          vy: Math.sin(angle) * spd - (power > 220 ? 120 : 20),
          size: power > 220 ? 3 + Math.random() * 5 : 2 + Math.random() * 2.5,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 14,
          life: 0,
          maxLife: power > 220 ? 0.55 + Math.random() * 0.35 : 0.25 + Math.random() * 0.18,
          accent: Math.random() < accentBias,
        });
      }
    };

    const spawnObstacle = () => {
      const gapBase = Math.max(220, speed * 0.58);
      const jitter = Math.random() * Math.min(150, speed * 0.26);
      const spawnAt = Math.max(width + 40, nextSpawnX);

      const roll = Math.random();
      if (score >= 120 && roll < 0.24) {
        // Raised step platform with optional follow-up spike
        const pw = 118 + Math.round(Math.random() * 34);
        obstacles.push({ kind: 'platform', x: spawnAt, w: pw, h: 40 });
        if (Math.random() < 0.55) {
          obstacles.push({ kind: 'spike', x: spawnAt + pw + 74, w: 26, h: 30 });
          nextSpawnX = spawnAt + pw + 74 + 26 + gapBase + jitter;
        } else {
          nextSpawnX = spawnAt + pw + gapBase + jitter;
        }
      } else if (score >= 40 && roll < 0.48) {
        const gw = Math.round(Math.min(150, Math.max(88, speed * (0.24 + Math.random() * 0.05))));
        obstacles.push({ kind: 'gap', x: spawnAt, w: gw, h: 0 });
        nextSpawnX = spawnAt + gw + gapBase * 0.92 + jitter;
      } else if (score >= 60 && roll < 0.72) {
        obstacles.push({ kind: 'double', x: spawnAt, w: 52, h: 30 });
        nextSpawnX = spawnAt + 52 + gapBase + jitter;
      } else {
        obstacles.push({ kind: 'spike', x: spawnAt, w: 26, h: 30 });
        nextSpawnX = spawnAt + 26 + gapBase + jitter;
      }
    };

    const resetRun = () => {
      state = 'playing';
      setPhase('playing');
      score = 0;
      distance = 0;
      lastMilestone = 0;
      speed = START_SPEED;
      isNewBest = false;
      crashedHidden = false;
      py = groundY;
      vy = 0;
      rot = 0;
      grounded = true;
      lastGroundedAt = performance.now();
      jumpQueuedAt = -999;
      squashX = 1;
      squashY = 1;
      shakeTime = 0;
      obstacles = [];
      particles = [];
      trail = [];
      nextSpawnX = width + 180;
      if (scoreElRef.current) scoreElRef.current.textContent = padScore(0);
    };

    const executeJump = () => {
      vy = JUMP_VY;
      grounded = false;
      jumpQueuedAt = -999;
      squashX = 0.82;
      squashY = 1.22;
      spawnBurst(playerX + CUBE_SIZE * 0.5, py, 5, 110, 0.35);
      playTone(230, 460, 0.055, 'triangle', 0.055);
    };

    const crash = (code: CrashCode) => {
      if (state === 'over') return;
      state = 'over';
      setPhase('over');
      crashCode = code;
      overTimestamp = performance.now();
      shakeTime = 0.19;
      shakeAmp = 6;
      crashedHidden = code === 'RE';

      const finalScore = Math.floor(score);
      if (finalScore > best) {
        best = finalScore;
        isNewBest = true;
        saveBest(best);
        if (bestElRef.current) bestElRef.current.textContent = padScore(best);
      }
      if (scoreElRef.current) scoreElRef.current.textContent = padScore(finalScore);

      spawnBurst(
        playerX + CUBE_SIZE * 0.5,
        Math.min(py, groundY + 8) - CUBE_SIZE * 0.5,
        14,
        340,
        0.55
      );
      playTone(170, 52, 0.22, 'sawtooth', 0.06);
    };

    triggerInputRef.current = () => {
      const now = performance.now();
      if (state === 'idle') {
        resetRun();
        executeJump();
        holding = true;
        return;
      }
      if (state === 'over') {
        if (now - overTimestamp >= RESTART_LOCK_MS) {
          resetRun();
          holding = true;
        }
        return;
      }
      holding = true;
      jumpQueuedAt = now;
    };

    releaseInputRef.current = () => {
      holding = false;
    };

    const surfaceUnderPlayer = (prevBottom: number): number | null => {
      const left = playerX + 3;
      const right = playerX + CUBE_SIZE - 3;

      // Check raised platforms first (generous landing tolerance)
      for (const ob of obstacles) {
        if (ob.kind !== 'platform') continue;
        if (right > ob.x && left < ob.x + ob.w) {
          const top = groundY - ob.h;
          if (vy >= 0 && prevBottom <= top + 14 && py >= top) {
            return top;
          }
        }
      }

      // Check null gaps in the x-axis
      for (const ob of obstacles) {
        if (ob.kind !== 'gap') continue;
        if (left >= ob.x + 2 && right <= ob.x + ob.w - 2) {
          return null;
        }
      }

      if (prevBottom <= groundY + 12 && py >= groundY) {
        return groundY;
      }
      return null;
    };

    const update = (dt: number, now: number) => {
      if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

      // Particles update even during game-over
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.vy += 1200 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
      }

      // Ease landing squash back to square
      squashX += (1 - squashX) * Math.min(1, dt * 16);
      squashY += (1 - squashY) * Math.min(1, dt * 16);

      if (state === 'idle') {
        idleClock += dt;
        return;
      }

      if (state === 'over') {
        if (!crashedHidden && py < height + 60) {
          vy += GRAVITY * dt;
          py += vy * dt;
          rot += ROT_SPEED * 0.9 * dt;
        }
        return;
      }

      // Advance world
      speed = Math.min(MAX_SPEED, START_SPEED + score * 0.34);
      distance += speed * dt;
      score = distance * 0.045;

      const intScore = Math.floor(score);
      if (scoreElRef.current) scoreElRef.current.textContent = padScore(intScore);
      if (intScore > 0 && Math.floor(intScore / 100) > lastMilestone) {
        lastMilestone = Math.floor(intScore / 100);
        playTone(523.25, 783.99, 0.14, 'triangle', 0.04);
      }

      // Scroll & prune obstacles
      for (let i = obstacles.length - 1; i >= 0; i--) {
        obstacles[i].x -= speed * dt;
        if (obstacles[i].x + obstacles[i].w < -80) obstacles.splice(i, 1);
      }
      nextSpawnX -= speed * dt;
      if (nextSpawnX <= width + 100) {
        spawnObstacle();
      }

      // Input buffer + coyote time
      const canCoyote = !grounded && now - lastGroundedAt <= COYOTE_MS && vy >= 0;
      const queued = now - jumpQueuedAt <= JUMP_BUFFER_MS || (holding && grounded);
      if (queued && (grounded || canCoyote)) {
        executeJump();
      }

      // Vertical physics
      const prevBottom = py;
      vy += GRAVITY * dt;
      py += vy * dt;

      const supportY = surfaceUnderPlayer(prevBottom);
      if (supportY !== null && vy >= 0) {
        if (!grounded) {
          squashX = 1.24;
          squashY = 0.78;
          spawnBurst(playerX + CUBE_SIZE * 0.5, supportY, 4, 90, 0.15);
          playTone(125, 65, 0.035, 'triangle', 0.035);
          rot = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
        }
        py = supportY;
        vy = 0;
        grounded = true;
        lastGroundedAt = now;
      } else {
        grounded = false;
        rot += ROT_SPEED * dt;
      }

      // Record drafting trail
      if (!reduceMotion) {
        trail.push({ x: playerX + CUBE_SIZE * 0.5, y: py - CUBE_SIZE * 0.5 });
        for (let i = trail.length - 1; i >= 0; i--) {
          trail[i].x -= speed * dt;
          if (trail[i].x < -20 || trail.length > 26) trail.shift();
        }
      }

      // Fall into null gap
      if (py - CUBE_SIZE > height + 16) {
        crash('WA');
        return;
      }

      // Forgiving hitbox collision checks
      const pL = playerX + 4;
      const pR = playerX + CUBE_SIZE - 4;
      const pT = py - CUBE_SIZE + 4;
      const pB = py - 2;

      for (const ob of obstacles) {
        if (ob.kind === 'gap') continue;

        if (ob.kind === 'platform') {
          const top = groundY - ob.h;
          // Only crash on the leading vertical face (top landings handled above)
          if (pR > ob.x + 2 && pL < ob.x + ob.w - 2 && pB > top + 14 && pT < groundY) {
            crash('RE');
            return;
          }
          continue;
        }

        const count = ob.kind === 'double' ? 2 : 1;
        for (let s = 0; s < count; s++) {
          const sx = ob.x + s * 26;
          // Forgiving inner triangle box
          if (pR > sx + 7 && pL < sx + 19 && pB > groundY - ob.h + 10 && pT < groundY) {
            crash('RE');
            return;
          }
        }
      }
    };

    const drawSpike = (x: number, baseY: number, w: number, h: number) => {
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x + w * 0.5, baseY - h);
      ctx.lineTo(x + w, baseY);
      ctx.closePath();
      ctx.fillStyle = rgb(palette.canvas);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rgb(palette.accent);
      ctx.stroke();

      // Inner vertical asymptote tick
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, baseY - h + 7);
      ctx.lineTo(x + w * 0.5, baseY - 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgb(palette.accent, 0.55);
      ctx.stroke();
    };

    const draw = () => {
      ctx.save();
      ctx.clearRect(0, 0, width, height);

      if (shakeTime > 0) {
        const mag = shakeAmp * (shakeTime / 0.19);
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      // Faint drifting sine contour in far background
      if (!reduceMotion) {
        ctx.beginPath();
        const phase = distance * 0.004 + idleClock * 0.35;
        for (let x = 0; x <= width; x += 12) {
          const y = groundY - 56 + Math.sin(x * 0.011 + phase) * 20 + Math.cos(x * 0.005 - phase * 0.6) * 10;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgb(palette.line, 0.55);
        ctx.stroke();
      }

      // Subtle scrolling x-axis ruler ticks
      const tickStep = 40;
      const worldOffset = Math.floor(distance);
      const firstTick = -(worldOffset % tickStep);
      ctx.font = '10px "Martian Mono Variable", "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (let x = firstTick; x < width; x += tickStep) {
        const worldPx = x + worldOffset;
        const unit = Math.round(worldPx / tickStep);
        const insideGap = obstacles.some(
          (ob) => ob.kind === 'gap' && x > ob.x + 2 && x < ob.x + ob.w - 2
        );
        if (insideGap) continue;

        const major = unit % 5 === 0;
        ctx.beginPath();
        ctx.moveTo(x, groundY);
        ctx.lineTo(x, groundY + (major ? 9 : 4));
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgb(major ? palette.muted : palette.line, major ? 0.55 : 0.7);
        ctx.stroke();

        if (major && unit >= 0 && unit % 10 === 0 && x > 28 && x < width - 28) {
          ctx.fillStyle = rgb(palette.muted, 0.55);
          ctx.fillText(`x=${unit}`, x, groundY + 14);
        }
      }

      // Draw continuous x-axis ground line, broken at null gaps
      const gaps = obstacles
        .filter((o) => o.kind === 'gap')
        .sort((a, b) => a.x - b.x);

      ctx.beginPath();
      let cursor = 0;
      for (const g of gaps) {
        if (g.x > cursor) {
          ctx.moveTo(cursor, groundY + 0.5);
          ctx.lineTo(Math.min(width, g.x), groundY + 0.5);
        }
        cursor = Math.max(cursor, g.x + g.w);
      }
      if (cursor < width) {
        ctx.moveTo(cursor, groundY + 0.5);
        ctx.lineTo(width, groundY + 0.5);
      }
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = rgb(palette.ink, 0.65);
      ctx.stroke();

      // Draw obstacles
      for (const ob of obstacles) {
        if (ob.kind === 'gap') {
          // Hairline void brackets + subtle NULL marker
          ctx.beginPath();
          ctx.moveTo(ob.x, groundY - 4);
          ctx.lineTo(ob.x, groundY + 14);
          ctx.moveTo(ob.x + ob.w, groundY - 4);
          ctx.lineTo(ob.x + ob.w, groundY + 14);
          ctx.lineWidth = 1;
          ctx.strokeStyle = rgb(palette.accent, 0.6);
          ctx.stroke();

          ctx.fillStyle = rgb(palette.muted, 0.6);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText('NULL', ob.x + ob.w * 0.5, groundY + 12);
          continue;
        }

        if (ob.kind === 'platform') {
          const top = groundY - ob.h;
          ctx.fillStyle = rgb(palette.panel);
          ctx.fillRect(ob.x, top, ob.w, ob.h);
          ctx.strokeStyle = rgb(palette.ink, 0.45);
          ctx.lineWidth = 1;
          ctx.strokeRect(ob.x + 0.5, top + 0.5, ob.w - 1, ob.h - 1);

          // Crisp vermilion leading face signals collision edge
          ctx.fillStyle = rgb(palette.accent);
          ctx.fillRect(ob.x, top, 2.5, ob.h);
          ctx.fillStyle = rgb(palette.ink, 0.9);
          ctx.fillRect(ob.x, top, ob.w, 1.5);
          continue;
        }

        const count = ob.kind === 'double' ? 2 : 1;
        for (let s = 0; s < count; s++) {
          drawSpike(ob.x + s * 26, groundY, 26, ob.h);
        }
      }

      // Drafting pen trail behind cube
      if (trail.length > 1 && state === 'playing') {
        for (let i = 1; i < trail.length; i++) {
          const alpha = (i / trail.length) * 0.35;
          ctx.beginPath();
          ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
          ctx.lineTo(trail[i].x, trail[i].y);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = rgb(palette.accent, alpha);
          ctx.stroke();
        }
      }

      // Draw Uzbit cube hero
      if (!crashedHidden) {
        const idleBob = state === 'idle' ? Math.sin(idleClock * 2.6) * 2.2 : 0;
        const cx = playerX + CUBE_SIZE * 0.5;
        const cy = py - CUBE_SIZE * 0.5 + idleBob;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.scale(squashX, squashY);

        ctx.fillStyle = rgb(palette.accent);
        ctx.fillRect(-CUBE_SIZE * 0.5, -CUBE_SIZE * 0.5, CUBE_SIZE, CUBE_SIZE);

        // Minimal inner registration frame (echoes Uzbit's brand mark)
        ctx.fillStyle = rgb(palette.canvas);
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
      }

      // Shatter & landing dust particles
      for (const p of particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = rgb(p.accent ? palette.accent : palette.ink, alpha);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
        ctx.restore();
      }

      // Idle calm prompt
      if (state === 'idle') {
        ctx.fillStyle = rgb(palette.muted, 0.85);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '11px "Martian Mono Variable", "JetBrains Mono Variable", monospace';
        ctx.fillText('SPACE  ·  ↑  ·  CLICK TO RUN', width * 0.5, height * 0.38);
      }

      // Crash Press Proof verdict stamp
      if (state === 'over') {
        const stampText =
          crashCode === 'RE' ? 'RE  ·  RUNTIME ERROR' : 'WA  ·  WRONG ANSWER';
        ctx.font = '11px "Martian Mono Variable", "JetBrains Mono Variable", monospace';
        const tw = ctx.measureText(stampText).width;
        const bw = tw + 26;
        const bh = 28;
        const bx = width * 0.5 - bw * 0.5;
        const by = height * 0.24 - bh * 0.5;

        ctx.fillStyle = rgb(palette.canvas, 0.92);
        ctx.fillRect(bx, by, bw, bh);
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgb(palette.accent);
        ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

        ctx.fillStyle = rgb(palette.accent);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(stampText, width * 0.5, by + bh * 0.5 + 0.5);

        ctx.fillStyle = rgb(palette.ink, 0.9);
        ctx.font = '11px "Martian Mono Variable", "JetBrains Mono Variable", monospace';
        const sub = isNewBest
          ? `NEW BEST  ${padScore(score)}   ·   SPACE TO RETRY`
          : `x = ${Math.floor(score)}   ·   SPACE OR CLICK TO RETRY`;
        ctx.fillText(sub, width * 0.5, by + bh + 22);
      }

      ctx.restore();
    };

    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.04);
      last = now;
      if (!document.hidden) {
        update(dt, now);
        draw();
      }
      raf = requestAnimationFrame(loop);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'ArrowUp' && e.code !== 'KeyW') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      // Don't hijack typing or focused recovery buttons (Try again / Go to home).
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      if (!e.repeat) triggerInputRef.current();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        releaseInputRef.current();
      }
    };

    const onVisibility = () => {
      if (!document.hidden) {
        last = performance.now();
        holding = false;
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const themeObserver = new MutationObserver(refreshPalette);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('visibilitychange', onVisibility);

    resize();
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <section
      aria-label="Breakline mini-game"
      className={`flex w-full flex-col ${className}`}
    >
      {/* Quiet Press Proof instrument bar */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="label text-ink">Breakline</span>
          <span className="font-mono text-[0.625rem] uppercase tracking-[0.08em] text-muted">
            {phase === 'playing' ? 'Running' : phase === 'over' ? 'Crashed' : 'Idle'}
          </span>
        </div>

        <div className="flex items-center gap-4 font-mono text-[0.6875rem] tabular-nums">
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            className="cursor-pointer uppercase tracking-[0.08em] text-muted transition-colors hover:text-ink"
          >
            {soundOn ? 'Sound on' : 'Sound off'}
          </button>
          <span className="text-muted">
            HI <strong ref={bestElRef} className="font-medium text-ink">0000</strong>
          </span>
          <span ref={scoreElRef} className="min-w-[4ch] text-right font-medium text-ink">
            0000
          </span>
        </div>
      </div>

      {/* Open-canvas drafting runway — no box borders */}
      <div
        ref={containerRef}
        onPointerDown={(e) => {
          e.preventDefault();
          triggerInputRef.current();
        }}
        onPointerUp={() => releaseInputRef.current()}
        onPointerCancel={() => releaseInputRef.current()}
        onPointerLeave={() => releaseInputRef.current()}
        className="relative h-[240px] w-full cursor-pointer select-none touch-none [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)] sm:h-[280px]"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </section>
  );
};