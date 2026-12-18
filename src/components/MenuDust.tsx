import { useEffect, useRef } from 'react';

/** Specks per million square pixels of screen, and the most there can be. */
const DENSITY = 45;
const MAX_SPECKS = 110;
/** Share of specks that are big, soft and out of focus, close to the camera. */
const BOKEH_SHARE = 0.12;

interface Speck {
  x: number;
  y: number;
  /** 0.25 (far: small, faint, slow) to 1 (near) */
  depth: number;
  size: number;
  alpha: number;
  /** phase and rate of the sideways sway */
  phase: number;
  sway: number;
}

function newSpeck(w: number, h: number, anywhere: boolean): Speck {
  const bokeh = Math.random() < BOKEH_SHARE;
  const depth = bokeh ? 1 : 0.25 + Math.random() * 0.6;
  // Choose one entry edge so a recycled speck can't appear in the middle.
  const fromLeft = !anywhere && Math.random() < 0.7;
  return {
    // A new speck drifts in from the left edge or rises from the bottom
    x: fromLeft ? -20 : Math.random() * w,
    y: anywhere || fromLeft ? Math.random() * h : h + 20,
    depth,
    size: bokeh ? 7 + Math.random() * 9 : 0.7 + depth * 2.2,
    alpha: bokeh ? 0.05 + Math.random() * 0.06 : 0.12 + depth * 0.45,
    phase: Math.random() * Math.PI * 2,
    sway: 0.3 + Math.random() * 0.6,
  };
}

/** A soft round dot in warm light, drawn once and scaled for every speck. */
function speckSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 232, 170, 1)');
  grad.addColorStop(0.35, 'rgba(232, 195, 106, 0.55)');
  grad.addColorStop(1, 'rgba(232, 195, 106, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * Dust drifting slowly through the light behind the main menu. Draws one still frame instead
 * when the system asks for reduced motion.
 */
export function MenuDust() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const sprite = speckSprite();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let w = 0;
    let h = 0;
    let specks: Speck[] = [];
    let raf = 0;
    let last = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(MAX_SPECKS, Math.round((w * h * DENSITY) / 1e6));
      while (specks.length < count) specks.push(newSpeck(w, h, true));
      specks.length = count;
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      // None behind the open menu panel: it no longer blurs what's behind it (a frosted blur redone
      // every frame as the dust moves), and blurred to 18% they barely showed through it anyway
      const panel = document.querySelector('.menu-panel')?.getBoundingClientRect();
      if (panel) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.rect(panel.left, panel.top, panel.width, panel.height);
        ctx.clip('evenodd');
      }
      for (const s of specks) {
        // Twinkle a little, as the specks turn in the light
        const a = s.alpha * (0.75 + 0.25 * Math.sin(t * 0.0012 * s.sway + s.phase));
        ctx.globalAlpha = a;
        const d = s.size * 2;
        ctx.drawImage(sprite, s.x - d / 2, s.y - d / 2, d, d);
      }
      ctx.globalAlpha = 1;
      if (panel) ctx.restore();
    };

    const step = (t: number) => {
      const dt = Math.max(0, Math.min(0.1, (t - last) / 1000));
      last = t;
      for (let i = 0; i < specks.length; i++) {
        const s = specks[i];
        // A light breeze to the right and upwards; nearer specks move faster
        s.x += (9 + 16 * s.depth) * dt + Math.sin(t * 0.0004 * s.sway + s.phase) * 6 * s.depth * dt;
        s.y -= (3 + (7 + 4 * Math.cos(t * 0.0007 * s.sway + s.phase)) * s.depth) * dt;
        if (s.x > w + 30 || s.y < -30) specks[i] = newSpeck(w, h, false);
      }
      draw(t);
      raf = requestAnimationFrame(step);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (still.matches) draw(0);
      else {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };

    resize();
    start();
    const onResize = () => {
      resize();
      if (still.matches) draw(0);
    };
    window.addEventListener('resize', onResize);
    still.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      still.removeEventListener('change', start);
    };
  }, []);

  return <canvas ref={ref} className="menu-dust" aria-hidden="true" />;
}
